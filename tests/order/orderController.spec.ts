import type { Request, Response as ExpressResponse } from 'express';
import type { Logger } from 'winston';
import { jest } from '@jest/globals';
import productCacheModel from '../../src/productCache/productCacheModel.js';
import toppingCacheModel from '../../src/toppingCache/toppingCacheModel.js';
import { OrderController } from '../../src/order/orderController.js';
import type { ProductPricingCache, ToppingPricingCache } from '../../src/types/index.js';
import type { MessageBroker } from '../../src/types/broker.js';

describe('OrderController', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('fetches and caches product pricing when it is missing from cache', async () => {
        const productId = 'product-not-cached-yet';
        const logger = {
            info: jest.fn(),
            debug: jest.fn(),
            warn: jest.fn(),
            error: jest.fn(),
        } as unknown as Logger;
        const broker = { sendMessage: jest.fn(async () => {}) };
        const controller = new OrderController(logger, broker as unknown as Pick<MessageBroker, 'sendMessage'>, 'http://catalog.test');
        const req = {
            body: {
                cart: [{
                    _id: productId,
                    qty: 2,
                    chosenConfiguration: {
                        priceConfiguration: { Size: 'Medium' },
                        selectedToppings: [],
                    },
                }],
            },
        } as Request;
        const res = { json: jest.fn() } as unknown as ExpressResponse;
        const cachedProduct = {
            productId,
            priceConfiguration: new Map([
                ['Size', {
                    priceType: 'base',
                    availableOptions: new Map([['Medium', 500]]),
                }],
            ]),
        } as ProductPricingCache;

        jest.spyOn(productCacheModel, 'find').mockImplementation(() => [] as never);
        const cacheUpsert = jest.spyOn(productCacheModel, 'findOneAndUpdate')
            .mockImplementation(() => Promise.resolve(cachedProduct) as never);
        const catalogFetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                id: productId,
                priceConfiguration: {
                    Size: {
                        priceType: 'base',
                        availableOptions: { Medium: 500 },
                    },
                },
            }),
        } as unknown as Response);

        await controller.create(req, res);

        expect(catalogFetch).toHaveBeenCalledWith(
            `http://catalog.test/products/${productId}/pricing`,
        );
        expect(cacheUpsert).toHaveBeenCalledWith(
            { productId },
            { $set: { priceConfiguration: { Size: { priceType: 'base', availableOptions: { Medium: 500 } } } } },
            { upsert: true, new: true, runValidators: true },
        );
        expect(broker.sendMessage).toHaveBeenCalledWith('product', JSON.stringify({
            id: productId,
            priceConfiguration: {
                Size: { priceType: 'base', availableOptions: { Medium: 500 } },
            },
        }));
        expect(res.json).toHaveBeenCalledWith({ totalPrice: 1000 });
        expect(logger.info).toHaveBeenCalledWith('Cached product pricing from catalog', { productId });
    });

    it('returns 503 and logs a warning when the product is missing from cache and catalog', async () => {
        const productId = 'product-without-cached-pricing';
        const logger = {
            info: jest.fn(),
            debug: jest.fn(),
            warn: jest.fn(),
            error: jest.fn(),
        } as unknown as Logger;
        const broker = { sendMessage: jest.fn(async () => {}) };
        const controller = new OrderController(logger, broker as unknown as Pick<MessageBroker, 'sendMessage'>, 'http://catalog.test');
        const req = {
            body: {
                cart: [{
                    _id: productId,
                    qty: 2,
                    chosenConfiguration: {
                        priceConfiguration: { Size: 'Medium' },
                        selectedToppings: [],
                    },
                }],
            },
        } as Request;
        const res = { json: jest.fn() } as unknown as ExpressResponse;

        jest.spyOn(productCacheModel, 'find').mockImplementation(() => [] as never);
        jest.spyOn(globalThis, 'fetch').mockResolvedValue({
            ok: false,
            status: 404,
        } as unknown as Response);

        await expect(controller.create(req, res)).rejects.toMatchObject({
            status: 503,
            message: `Pricing is unavailable for product ${productId}`,
        });
        expect(logger.warn).toHaveBeenCalledWith('Product was not found in catalog', {
            productId,
        });
        expect(broker.sendMessage).not.toHaveBeenCalled();
        expect(res.json).not.toHaveBeenCalled();
    });

    it('fetches and caches topping pricing when it is missing from cache', async () => {
        const productId = 'product-with-cached-pricing';
        const toppingId = 'topping-not-cached-yet';
        const logger = {
            info: jest.fn(),
            debug: jest.fn(),
            warn: jest.fn(),
            error: jest.fn(),
        } as unknown as Logger;
        const broker = { sendMessage: jest.fn(async () => {}) };
        const controller = new OrderController(logger, broker as unknown as Pick<MessageBroker, 'sendMessage'>, 'http://catalog.test');
        const req = {
            body: {
                cart: [{
                    _id: productId,
                    qty: 1,
                    chosenConfiguration: {
                        priceConfiguration: { Size: 'Medium' },
                        selectedToppings: [{ _id: toppingId }],
                    },
                }],
            },
        } as Request;
        const res = { json: jest.fn() } as unknown as ExpressResponse;
        const cachedProduct = {
            productId,
            priceConfiguration: new Map([
                ['Size', {
                    priceType: 'base',
                    availableOptions: new Map([['Medium', 500]]),
                }],
            ]),
        } as ProductPricingCache;
        const cachedTopping = {
            toppingId,
            price: 50,
            tenantId: '1986',
        } as ToppingPricingCache;

        jest.spyOn(productCacheModel, 'find').mockImplementation(() => [cachedProduct] as never);
        jest.spyOn(toppingCacheModel, 'find').mockImplementation(() => [] as never);
        const cacheUpsert = jest.spyOn(toppingCacheModel, 'findOneAndUpdate')
            .mockImplementation(() => Promise.resolve(cachedTopping) as never);
        const catalogFetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                _id: toppingId,
                price: 50,
                tenantId: '1986',
            }),
        } as unknown as Response);

        await controller.create(req, res);

        expect(catalogFetch).toHaveBeenCalledWith(
            `http://catalog.test/toppings/${toppingId}`,
        );
        expect(cacheUpsert).toHaveBeenCalledWith(
            { toppingId },
            { $set: { price: 50, tenantId: '1986' } },
            { upsert: true, new: true, runValidators: true },
        );
        expect(broker.sendMessage).toHaveBeenCalledWith('topping', JSON.stringify({
            id: toppingId,
            price: 50,
            tenantId: '1986',
        }));
        expect(res.json).toHaveBeenCalledWith({ totalPrice: 550 });
        expect(logger.info).toHaveBeenCalledWith('Cached topping pricing from catalog', { toppingId });
    });
});
