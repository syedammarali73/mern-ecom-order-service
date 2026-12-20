import type { NextFunction, Request, Response } from 'express';
import { jest } from '@jest/globals';
import orderModel from '../../src/order/orderModel.js';
import { MongooseOrderRepository } from '../../src/order/mongooseOrderRepository.js';
import { orderPaginationValidation } from '../../src/order/orderPaginationValidation.js';

describe('order pagination', () => {
    afterEach(() => jest.restoreAllMocks());

    it('paginates customer orders and returns the total', async () => {
        const orders = [{ _id: 'order-1' }];
        const query = {
            sort: jest.fn().mockReturnThis(),
            skip: jest.fn().mockReturnThis(),
            limit: jest.fn(async () => orders),
        };
        const find = jest.spyOn(orderModel, 'find').mockImplementation(() => query as never);
        const count = jest.spyOn(orderModel, 'countDocuments').mockImplementation(() => Promise.resolve(25) as never);

        const result = await new MongooseOrderRepository().findByCustomerId('customer-1', { page: 2, limit: 10 });

        expect(find).toHaveBeenCalledWith({ customerId: 'customer-1' }, { cart: 0, idempotencyKey: 0 });
        expect(query.sort).toHaveBeenCalledWith({ createdAt: -1, _id: -1 });
        expect(query.skip).toHaveBeenCalledWith(10);
        expect(query.limit).toHaveBeenCalledWith(10);
        expect(count).toHaveBeenCalledWith({ customerId: 'customer-1' });
        expect(result).toEqual({ orders, pagination: { page: 2, limit: 10, totalItems: 25, totalPages: 3 } });
    });

    it('uses defaults when query parameters are absent', () => {
        const res = { locals: {} } as Response;
        const next = jest.fn() as NextFunction;
        orderPaginationValidation({ query: {} } as Request, res, next);
        expect(res.locals.orderPagination).toEqual({ page: 1, limit: 10 });
        expect(next).toHaveBeenCalledWith();
    });

    it.each([{ page: '0' }, { limit: '101' }, { page: ['1', '2'] }, { limit: 'abc' }])(
        'rejects invalid pagination %j', (query) => {
            const res = { locals: {} } as Response;
            const next = jest.fn() as NextFunction;
            orderPaginationValidation({ query } as unknown as Request, res, next);
            expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 400 }));
        },
    );
});
