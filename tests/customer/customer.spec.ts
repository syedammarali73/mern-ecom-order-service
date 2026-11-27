import app from '../../src/app.js';
import request from 'supertest';
import createJWKSMock from 'mock-jwks';
import customerModel from '../../src/customer/customerModel.js';
import mongoose from 'mongoose';
import config from 'config';

describe('GET /customers', () => {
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
    })

    describe('When authenticated', () => {
        it('should return 200 status code', async () => {
            const response = await request(app)
                .get('/customers')
                .set('Cookie', [`accessToken=${customerToken}`]);

            expect(response.status).toBe(200);
        });

        it('should create a customer if customer does not exist', async () => {
            const response = await request(app)
                .get('/customers')
                .set('Cookie', [`accessToken=${customerToken}`]);

            expect(response.status).toBe(200);

            expect(response.body).toEqual(
                expect.objectContaining({
                    userId: authPayload.sub,
                    firstName: authPayload.firstName,
                    lastName: authPayload.lastName,
                    email: authPayload.email,
                    addresses: [],
                }),
            );

            const customer = await customerModel.findOne({
                userId: authPayload.sub,
            });

            expect(customer).not.toBeNull();

            expect(customer?.userId).toBe(authPayload.sub);
            expect(customer?.firstName).toBe(authPayload.firstName);
            expect(customer?.lastName).toBe(authPayload.lastName);
            expect(customer?.email).toBe(authPayload.email);
            expect(customer?.addresses).toHaveLength(0);
        });

        it('should return an existing customer', async () => {
            const existingCustomer = await customerModel.create({
                userId: authPayload.sub,
                firstName: 'Syed Ammar',
                lastName: 'Ali',
                email: 'syed@example.com',
                addresses: [],
            });

            const response = await request(app)
                .get('/customers')
                .set('Cookie', [`accessToken=${customerToken}`]);

            expect(response.status).toBe(200);

            expect(response.body._id).toBe(
                existingCustomer._id.toString(),
            );

            expect(response.body).toEqual(
                expect.objectContaining({
                    userId: authPayload.sub,
                    firstName: authPayload.firstName,
                    lastName: authPayload.lastName,
                    email: authPayload.email,
                    addresses: [],
                }),
            );
        });

        it('should not create a duplicate customer when customer already exists', async () => {
            await customerModel.create({
                userId: authPayload.sub,
                firstName: authPayload.firstName,
                lastName: authPayload.lastName,
                email: authPayload.email,
                addresses: [],
            });

            await request(app)
                .get('/customers')
                .set('Cookie', [`accessToken=${customerToken}`]);

            const customers = await customerModel.find({
                userId: authPayload.sub,
            });

            expect(customers).toHaveLength(1);
        });

        it('should not overwrite existing customer details with JWT details', async () => {
            await customerModel.create({
                userId: authPayload.sub,
                firstName: 'Existing',
                lastName: 'User',
                email: 'existing@example.com',
                addresses: [],
            });

            const response = await request(app)
                .get('/customers')
                .set('Cookie', [`accessToken=${customerToken}`]);

            expect(response.status).toBe(200);

            expect(response.body).toEqual(
                expect.objectContaining({
                    userId: authPayload.sub,
                    firstName: 'Existing',
                    lastName: 'User',
                    email: 'existing@example.com',
                }),
            );
        });
    });

    describe('When unauthenticated', () => {
        it('should return 401 if access token is missing', async () => {
            const response = await request(app).get('/customers');

            expect(response.status).toBe(401);
        });

        it('should return 401 if access token is invalid', async () => {
            const response = await request(app)
                .get('/customers')
                .set('Cookie', ['accessToken=invalid-token']);

            expect(response.status).toBe(401);
        });
    });
});