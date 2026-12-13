import type { Request, Response } from 'express';
import type { Logger } from 'winston';
import { jest } from '@jest/globals';
import productCacheModel from '../../src/productCache/productCacheModel.js';
import { OrderController } from '../../src/order/orderController.js';

describe('OrderController', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('logs a warning and returns 503 when product pricing is missing from cache', async () => {
        const productId = 'product-without-cached-pricing';
        const logger = {
            info: jest.fn(),
            debug: jest.fn(),
            warn: jest.fn(),
        } as unknown as Logger;
        const controller = new OrderController(logger);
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
        const res = { json: jest.fn() } as unknown as Response;

        jest.spyOn(productCacheModel, 'find').mockImplementation(() => [] as never);

        await expect(controller.create(req, res)).rejects.toMatchObject({
            status: 503,
            message: `Pricing is unavailable for product ${productId}`,
        });
        expect(logger.warn).toHaveBeenCalledWith('Product pricing is missing from cache', {
            productId,
        });
        expect(res.json).not.toHaveBeenCalled();
    });
});
