import mongoose from 'mongoose';
import config from 'config';
import productCacheModel from '../../src/productCache/productCacheModel.js';
import { handleProductUpdate } from '../../src/productCache/productUpdateHandler.js';
import { validateProductMessage } from '../../src/productCache/productMessageValidation.js';

describe('Product update message validation', () => {
    const validMessage = {
        id: 'product-123',
        priceConfiguration: {
            priceType: 'base',
            availableOptions: {
                Small: 10,
                Large: 20,
            },
        },
    };

    beforeAll(async () => {
        await mongoose.connect(config.get<string>('database.MONGO_TEST_URI'));
    });

    afterEach(async () => {
        await productCacheModel.deleteMany({});
    });

    afterAll(async () => {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    });

    it('accepts a valid product update message', () => {
        expect(validateProductMessage(validMessage)).toEqual(validMessage);
    });

    it('rejects a payload without a product id', () => {
        expect(() => validateProductMessage({
            priceConfiguration: validMessage.priceConfiguration,
        })).toThrow('id must be a non-empty string');
    });

    it('rejects an unsupported price type', () => {
        expect(() => validateProductMessage({
            ...validMessage,
            priceConfiguration: {
                ...validMessage.priceConfiguration,
                priceType: 'discount',
            },
        })).toThrow("priceType must be 'base' or 'additional'");
    });

    it('rejects non-numeric option prices', () => {
        expect(() => validateProductMessage({
            ...validMessage,
            priceConfiguration: {
                ...validMessage.priceConfiguration,
                availableOptions: { Large: '20' },
            },
        })).toThrow('availableOptions must contain numeric prices');
    });

    it('rejects invalid JSON', async () => {
        await expect(handleProductUpdate('{invalid-json')).rejects.toThrow('failed to parse JSON');
    });

    it('persists valid product updates in the cache', async () => {
        await handleProductUpdate(JSON.stringify(validMessage));

        const cachedProduct = await productCacheModel.findOne({ productId: validMessage.id });
        expect(cachedProduct).not.toBeNull();
        expect(JSON.parse(JSON.stringify(cachedProduct?.priceConfiguration))).toEqual(validMessage.priceConfiguration);
    });
});
