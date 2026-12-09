import mongoose from 'mongoose';
import config from 'config';
import toppingCacheModel from '../../src/toppingCache/toppingCacheModel.js';
import { handleToppingUpdate } from '../../src/toppingCache/toppingUpdateHandler.js';
import { validateToppingMessage } from '../../src/toppingCache/toppingMessageValidation.js';

describe('Topping update message handling', () => {
    const validMessage = {
        id: 'topping-123',
        price: 25,
        tenantId: '42',
    };

    beforeAll(async () => {
        await mongoose.connect(config.get<string>('database.MONGO_TEST_URI'));
    });

    afterEach(async () => {
        await toppingCacheModel.deleteMany({});
    });

    afterAll(async () => {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    });

    it('accepts a valid topping message', () => {
        expect(validateToppingMessage(validMessage)).toEqual(validMessage);
    });

    it('rejects a message without a topping id', () => {
        expect(() => validateToppingMessage({ price: 25 })).toThrow('id must be a non-empty string');
    });

    it('rejects a non-numeric topping price', () => {
        expect(() => validateToppingMessage({ id: validMessage.id, price: '25' })).toThrow('price must be a finite number');
    });

    it('rejects a message without a tenant id', () => {
        expect(() => validateToppingMessage({
            id: validMessage.id,
            price: validMessage.price,
        })).toThrow('tenantId must be a non-empty string');
    });

    it('rejects invalid JSON', async () => {
        await expect(handleToppingUpdate('{invalid-json')).rejects.toThrow('failed to parse JSON');
    });

    it('creates or updates a topping cache record from a message', async () => {
        await handleToppingUpdate(JSON.stringify(validMessage));
        await handleToppingUpdate(JSON.stringify({ ...validMessage, price: 30 }));

        const cachedToppings = await toppingCacheModel.find({ toppingId: validMessage.id });
        expect(cachedToppings).toHaveLength(1);
        expect(cachedToppings[0]?.price).toBe(30);
        expect(cachedToppings[0]?.tenantId).toBe(validMessage.tenantId);
    });
});
