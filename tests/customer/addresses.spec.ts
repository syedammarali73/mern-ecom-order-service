import app from '../../src/app.js';
import request from 'supertest';
import createJWKSMock from 'mock-jwks';
import customerModel from '../../src/customer/customerModel.js';
import mongoose from 'mongoose';
import config from 'config';

describe('PATCH /customers/addresses/:id', () => {
    let jwks: ReturnType<typeof createJWKSMock>;
    let customerToken: string;

    const authPayload = {
        sub: '101',
        id: '101',
        role: 'CUSTOMER',
        tenantId: '1',
        firstName: 'Syed Ammar',
        lastName: 'Ali',
        email: 'syed@example.com',
    };

    beforeAll(async () => {
        jwks = createJWKSMock('http://localhost:5501');
        await mongoose.connect(config.get<string>('database.MONGO_TEST_URI'));
    });

    beforeEach(() => {
        jwks.start();
        customerToken = jwks.token(authPayload);
    });

    afterEach(async () => {
        jwks.stop();
        await customerModel.deleteMany({});
    });

    afterAll(async () => {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    });

    describe('When authenticated', () => {
        it('should add an address to the customer and return the updated customer', async () => {
            const customer = await customerModel.create({
                userId: authPayload.sub,
                firstName: authPayload.firstName,
                lastName: authPayload.lastName,
                email: authPayload.email,
                addresses: [],
            });

            const response = await request(app)
                .patch(`/customers/addresses/${customer._id}`)
                .set('Cookie', [`accessToken=${customerToken}`])
                .send({ address: '123 Main Street, Springfield' });

            expect(response.status).toBe(200);
            expect(response.body._id).toBe(customer._id.toString());
            expect(response.body.addresses).toHaveLength(1);
            expect(response.body.addresses[0]).toMatchObject({
                text: '123 Main Street, Springfield',
                isDefault: false,
            });
            expect(response.body.addresses[0]._id).toEqual(expect.any(String));

            const updatedCustomer = await customerModel.findById(customer._id);
            expect(updatedCustomer?.addresses).toHaveLength(1);
            expect(updatedCustomer?.addresses[0]).toMatchObject({
                text: '123 Main Street, Springfield',
                isDefault: false,
            });
        });

        it('should append an address without replacing existing addresses', async () => {
            const customer = await customerModel.create({
                userId: authPayload.sub,
                firstName: authPayload.firstName,
                lastName: authPayload.lastName,
                email: authPayload.email,
                addresses: [{ text: '456 Oak Avenue', isDefault: true }],
            });

            const response = await request(app)
                .patch(`/customers/addresses/${customer._id}`)
                .set('Cookie', [`accessToken=${customerToken}`])
                .send({ address: '123 Main Street, Springfield' });

            expect(response.status).toBe(200);
            expect(response.body.addresses).toHaveLength(2);
            expect(response.body.addresses).toMatchObject([
                { text: '456 Oak Avenue', isDefault: true },
                { text: '123 Main Street, Springfield', isDefault: false },
            ]);
            expect(response.body.addresses.map((address: { _id: string }) => address._id)).toEqual([
                expect.any(String),
                expect.any(String),
            ]);
            expect(new Set(response.body.addresses.map((address: { _id: string }) => address._id)).size).toBe(2);
        });

        it('should not update a customer belonging to another user', async () => {
            const otherCustomer = await customerModel.create({
                userId: '202',
                firstName: 'Another',
                lastName: 'Customer',
                email: 'another@example.com',
                addresses: [],
            });

            const response = await request(app)
                .patch(`/customers/addresses/${otherCustomer._id}`)
                .set('Cookie', [`accessToken=${customerToken}`])
                .send({ address: '123 Main Street, Springfield' });

            expect(response.status).toBe(200);
            expect(response.body).toBeNull();

            const unchangedCustomer = await customerModel.findById(otherCustomer._id);
            expect(unchangedCustomer?.addresses).toHaveLength(0);
        });
    });

    describe('When unauthenticated', () => {
        it('should return 401 if access token is missing', async () => {
            const customer = await customerModel.create({
                userId: authPayload.sub,
                firstName: authPayload.firstName,
                lastName: authPayload.lastName,
                email: authPayload.email,
                addresses: [],
            });

            const response = await request(app)
                .patch(`/customers/addresses/${customer._id}`)
                .send({ address: '123 Main Street, Springfield' });

            expect(response.status).toBe(401);
        });

        it('should return 401 if access token is invalid', async () => {
            const customer = await customerModel.create({
                userId: authPayload.sub,
                firstName: authPayload.firstName,
                lastName: authPayload.lastName,
                email: authPayload.email,
                addresses: [],
            });

            const response = await request(app)
                .patch(`/customers/addresses/${customer._id}`)
                .set('Cookie', ['accessToken=invalid-token'])
                .send({ address: '123 Main Street, Springfield' });

            expect(response.status).toBe(401);
        });
    });
});

