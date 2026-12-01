import app from '../../src/app.js';
import request from 'supertest';
import createJWKSMock from 'mock-jwks';
import couponModel from '../../src/coupon/couponModel.js';
import mongoose from 'mongoose';
import config from 'config';
import { Roles } from '../../src/constants.ts/index.js';

describe('Coupon endpoints', () => {
    let jwks: ReturnType<typeof createJWKSMock>;

    const adminPayload = {
        sub: 'admin-1',
        role: Roles.ADMIN,
        tenant: 0,
    };
    const managerPayload = {
        sub: 'manager-1',
        role: Roles.MANAGER,
        tenant: 42,
    };
    const customerPayload = {
        sub: 'customer-1',
        role: Roles.CUSTOMER,
        tenant: 42,
    };
    const couponInput = {
        title: 'Enjoy ten percent off',
        code: 'ENJOY_10',
        discount: 10,
        validUpto: '2030-12-31T23:59:59.000Z',
        tenant: 42,
    };

    const tokenFor = (payload: typeof adminPayload | typeof managerPayload | typeof customerPayload) =>
        jwks.token(payload);

    const authorize = (payload: typeof adminPayload | typeof managerPayload | typeof customerPayload) =>
        ({ Cookie: [`accessToken=${tokenFor(payload)}`] });

    beforeAll(async () => {
        jwks = createJWKSMock('http://localhost:5501');
        await mongoose.connect(config.get<string>('database.MONGO_TEST_URI'));
    });

    beforeEach(() => jwks.start());

    afterEach(async () => {
        jwks.stop();
        await couponModel.deleteMany({});
    });

    afterAll(async () => {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    });

    describe('GET /coupons', () => {
        it('allows an admin to list coupons across tenants', async () => {
            await couponModel.create([
                couponInput,
                { ...couponInput, code: 'ANOTHER_10', tenant: 99 },
            ]);

            const response = await request(app)
                .get('/coupons')
                .set(authorize(adminPayload));

            expect(response.status).toBe(200);
            expect(response.body).toHaveLength(2);
        });

        it('returns only coupons belonging to the manager tenant', async () => {
            await couponModel.create([
                couponInput,
                { ...couponInput, code: 'ANOTHER_10', tenant: 99 },
            ]);

            const response = await request(app)
                .get('/coupons')
                .set(authorize(managerPayload));

            expect(response.status).toBe(200);
            expect(response.body).toHaveLength(1);
            expect(response.body[0].tenant).toBe(managerPayload.tenant);
        });

        it('does not allow customers to list coupons', async () => {
            const response = await request(app)
                .get('/coupons')
                .set(authorize(customerPayload));

            expect(response.status).toBe(403);
        });
    });

    describe('POST /coupons', () => {
        it('allows an admin to create a coupon for a tenant', async () => {
            const response = await request(app)
                .post('/coupons')
                .set(authorize(adminPayload))
                .send(couponInput);

            expect(response.status).toBe(201);
            expect(response.body).toEqual(expect.objectContaining({
                title: couponInput.title,
                code: couponInput.code,
                discount: couponInput.discount,
                tenant: couponInput.tenant,
            }));
            expect(new Date(response.body.validUpto).toISOString()).toBe(couponInput.validUpto);
            expect(await couponModel.countDocuments({ tenant: 42, code: 'ENJOY_10' })).toBe(1);
        });

        it('allows a manager to create a coupon for their tenant', async () => {
            const response = await request(app)
                .post('/coupons')
                .set(authorize(managerPayload))
                .send(couponInput);

            expect(response.status).toBe(201);
            expect(response.body.tenant).toBe(42);
        });

        it('does not allow a manager to create a coupon for another tenant', async () => {
            const response = await request(app)
                .post('/coupons')
                .set(authorize(managerPayload))
                .send({ ...couponInput, tenant: 99 });

            expect(response.status).toBe(403);
            expect(await couponModel.countDocuments()).toBe(0);
        });

        it('does not allow other roles to create coupons', async () => {
            const response = await request(app)
                .post('/coupons')
                .set(authorize(customerPayload))
                .send(couponInput);

            expect(response.status).toBe(403);
        });

        it('validates required coupon fields', async () => {
            const response = await request(app)
                .post('/coupons')
                .set(authorize(adminPayload))
                .send({ title: couponInput.title });

            expect(response.status).toBe(400);
        });
    });

    describe('PUT /coupons/:id', () => {
        it('allows an admin to update a coupon', async () => {
            const coupon = await couponModel.create(couponInput);
            const updatedCoupon = { ...couponInput, title: 'Updated coupon', discount: 15 };

            const response = await request(app)
                .put(`/coupons/${coupon._id}`)
                .set(authorize(adminPayload))
                .send(updatedCoupon);

            expect(response.status).toBe(200);
            expect(response.body).toEqual(expect.objectContaining({
                _id: coupon._id.toString(),
                title: 'Updated coupon',
                discount: 15,
                tenant: couponInput.tenant,
            }));
            expect((await couponModel.findById(coupon._id))?.discount).toBe(15);
        });

        it('allows a manager to update a coupon in their tenant', async () => {
            const coupon = await couponModel.create(couponInput);
            const response = await request(app)
                .put(`/coupons/${coupon._id}`)
                .set(authorize(managerPayload))
                .send({ ...couponInput, title: 'Manager update' });

            expect(response.status).toBe(200);
            expect(response.body.title).toBe('Manager update');
        });

        it('does not allow a manager to update a coupon from another tenant', async () => {
            const coupon = await couponModel.create({ ...couponInput, tenant: 99 });
            const response = await request(app)
                .put(`/coupons/${coupon._id}`)
                .set(authorize(managerPayload))
                .send({ ...couponInput, tenant: 42, discount: 20 });

            expect(response.status).toBe(404);
            expect((await couponModel.findById(coupon._id))?.discount).toBe(couponInput.discount);
        });

        it('does not allow customers to update coupons', async () => {
            const coupon = await couponModel.create(couponInput);
            const response = await request(app)
                .put(`/coupons/${coupon._id}`)
                .set(authorize(customerPayload))
                .send(couponInput);

            expect(response.status).toBe(403);
        });

        it('validates the fields required to update a coupon', async () => {
            const coupon = await couponModel.create(couponInput);
            const response = await request(app)
                .put(`/coupons/${coupon._id}`)
                .set(authorize(adminPayload))
                .send({ title: 'Updated only' });

            expect(response.status).toBe(400);
        });
    });

    describe('DELETE /coupons/:id', () => {
        it('allows an admin to delete a coupon', async () => {
            const coupon = await couponModel.create(couponInput);
            const response = await request(app)
                .delete(`/coupons/${coupon._id}`)
                .set(authorize(adminPayload));

            expect(response.status).toBe(204);
            expect(await couponModel.findById(coupon._id)).toBeNull();
        });

        it('allows a manager to delete a coupon in their tenant', async () => {
            const coupon = await couponModel.create(couponInput);
            const response = await request(app)
                .delete(`/coupons/${coupon._id}`)
                .set(authorize(managerPayload));

            expect(response.status).toBe(204);
            expect(await couponModel.findById(coupon._id)).toBeNull();
        });

        it('does not allow a manager to delete a coupon from another tenant', async () => {
            const coupon = await couponModel.create({ ...couponInput, tenant: 99 });
            const response = await request(app)
                .delete(`/coupons/${coupon._id}`)
                .set(authorize(managerPayload));

            expect(response.status).toBe(404);
            expect(await couponModel.findById(coupon._id)).not.toBeNull();
        });

        it('does not allow customers to delete coupons', async () => {
            const coupon = await couponModel.create(couponInput);
            const response = await request(app)
                .delete(`/coupons/${coupon._id}`)
                .set(authorize(customerPayload));

            expect(response.status).toBe(403);
            expect(await couponModel.findById(coupon._id)).not.toBeNull();
        });

        it('returns 404 when the coupon does not exist', async () => {
            const response = await request(app)
                .delete(`/coupons/${new mongoose.Types.ObjectId()}`)
                .set(authorize(adminPayload));

            expect(response.status).toBe(404);
        });

        it('returns 400 for an invalid coupon id', async () => {
            const response = await request(app)
                .delete('/coupons/not-an-object-id')
                .set(authorize(adminPayload));

            expect(response.status).toBe(400);
        });
    });

    describe('POST /coupons/verify', () => {
        it('validates the coupon code and tenant fields', async () => {
            const response = await request(app)
                .post('/coupons/verify')
                .set(authorize(customerPayload))
                .send({ code: 'ENJOY_10' });

            expect(response.status).toBe(400);
        });

        it('rejects a malformed coupon code', async () => {
            const response = await request(app)
                .post('/coupons/verify')
                .set(authorize(customerPayload))
                .send({ code: 'INVALID CODE', tenant: 42 });

            expect(response.status).toBe(400);
        });

        it('looks up a coupon using a numeric tenant id', async () => {
            await couponModel.create(couponInput);

            const response = await request(app)
                .post('/coupons/verify')
                .set(authorize(customerPayload))
                .send({ code: 'ENJOY_10', tenant: '42' });

            expect(response.status).toBe(200);
            expect(response.body).toEqual({ valid: true, discount: couponInput.discount });
        });
    });
});
