import type { Response as ExpressResponse } from 'express';
import type { AuthRequest } from '../../src/types/index.js';
import type { Logger } from 'winston';
import { jest } from '@jest/globals';
import productCacheModel from '../../src/productCache/productCacheModel.js';
import toppingCacheModel from '../../src/toppingCache/toppingCacheModel.js';
import orderModel from '../../src/order/orderModel.js';
import idempotencyModel from '../../src/idempotency/idempotencyModel.js';
import mongoose from 'mongoose';
import { OrderController } from '../../src/order/orderController.js';
import { OrderService } from '../../src/order/orderService.js';
import { MongooseOrderRepository } from '../../src/order/mongooseOrderRepository.js';
import { CustomerService } from '../../src/customer/customerService.js';
import type { ProductPricingCache, ToppingPricingCache } from '../../src/types/index.js';
import type { MessageBroker } from '../../src/types/broker.js';

describe('OrderController', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    const paymentSession = { id: 'session-1', paymentUrl: 'https://checkout.test/session-1', paymentStatus: 'unpaid' as const };
    const mockPaymentGateway = () => ({
        createSession: jest.fn(async () => paymentSession),
        getSession: jest.fn(async () => ({ id: 'session-1', metadata: { orderId: 'order-1' }, paymentStatus: 'unpaid' as const })),
    });

    const mockCustomerService = (customerId: string) => {
        const service = new CustomerService();
        jest.spyOn(service, 'getCustomer').mockResolvedValue({ _id: customerId } as never);
        return service;
    };

    const mockOrderPersistence = (savedOrder: unknown) => {
        jest.spyOn(idempotencyModel, 'findOne').mockImplementation(() => Promise.resolve(null) as never);
        jest.spyOn(orderModel, 'findOne').mockImplementation(() => Promise.resolve(null) as never);
        jest.spyOn(orderModel, 'findByIdAndUpdate').mockImplementation((_id, update) =>
            Promise.resolve({ ...savedOrder as object, paymentId: (update as { $set: { paymentId: string } }).$set.paymentId }) as never,
        );
        jest.spyOn(orderModel, 'create').mockResolvedValue([savedOrder] as never);
        jest.spyOn(idempotencyModel, 'create').mockResolvedValue([{}] as never);
        jest.spyOn(mongoose, 'startSession').mockResolvedValue({
            startTransaction: jest.fn(async () => {}),
            commitTransaction: jest.fn(async () => {}),
            abortTransaction: jest.fn(async () => {}),
            endSession: jest.fn(async () => {}),
        } as never);
    };

    it('returns 404 when the authenticated user has no customer', async () => {
        const customerService = new CustomerService();
        jest.spyOn(customerService, 'getCustomer').mockResolvedValue(null);
        const orderService = { calculateTotal: jest.fn() };
        const controller = new OrderController(
            {} as Logger, orderService as never, {} as never, {} as MessageBroker, customerService,
        );
        const req = { auth: { sub: 'user-1' }, body: { cart: [] } } as unknown as AuthRequest;
        const next = jest.fn();

        await controller.create(req, {} as ExpressResponse, next);

        expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 404 }));
        expect(orderService.calculateTotal).not.toHaveBeenCalled();
    });

    it('fetches and caches product pricing when it is missing from cache', async () => {
        const productId = '64b000000000000000000001';
        const logger = {
            info: jest.fn(),
            debug: jest.fn(),
            warn: jest.fn(),
            error: jest.fn(),
        } as unknown as Logger;
        const broker = { sendMessage: jest.fn(async () => { }) };
        const customerService = mockCustomerService('64b000000000000000000002');
        const orderService = new OrderService(logger, broker as unknown as Pick<MessageBroker, 'sendMessage'>, new MongooseOrderRepository(), customerService, 'http://catalog.test');
        const paymentGW = mockPaymentGateway();
        const controller = new OrderController(logger, orderService, paymentGW, broker as unknown as MessageBroker, customerService);
        const req = {
            body: {
                cart: [{
                    _id: productId,
                    name: 'Pizza',
                    image: 'pizza.png',
                    tenantId: '1986',
                    priceConfiguration: {
                        Size: { priceType: 'base', availableOptions: { Medium: 500 } },
                    },
                    qty: 2,
                    chosenConfiguration: {
                        priceConfiguration: { Size: 'Medium' },
                        selectedToppings: [],
                    },
                }],
                tenantId: 1986,
                address: 'Mumbai',
                paymentMode: 'card',
            },
            auth: { sub: 'user-1' },
            headers: { "idempotency-key": "test-key" },
        } as unknown as AuthRequest;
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
        const savedOrder = { _id: '64b000000000000000000003' };

        jest.spyOn(productCacheModel, 'find').mockImplementation(() => [] as never);
        mockOrderPersistence(savedOrder);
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

        await controller.create(req, res, jest.fn());
        expect(customerService.getCustomer).toHaveBeenCalledWith('user-1');

        expect(catalogFetch).toHaveBeenCalledWith(
            `http://catalog.test/products/${productId}/pricing`,
        );
        expect(cacheUpsert).toHaveBeenCalledWith(
            { productId },
            { $set: { priceConfiguration: { Size: { priceType: 'base', availableOptions: { Medium: 500 } } } } },
            { upsert: true, returnDocument: "after", runValidators: true },
        );
        expect(broker.sendMessage).toHaveBeenCalledWith('product', JSON.stringify({
            id: productId,
            priceConfiguration: {
                Size: { priceType: 'base', availableOptions: { Medium: 500 } },
            },
        }));
        expect(orderModel.create).toHaveBeenCalledWith([expect.objectContaining({
            customerId: '64b000000000000000000002',
            tenantId: 1986,
            total: 1280,
            discount: 0,
            taxes: 180,
            deliveryCharges: 100,
        })], { session: expect.anything() });
        expect(paymentGW.createSession).toHaveBeenCalledWith({
            amount: 1280, orderId: savedOrder._id, tenantId: '1986', currency: 'inr', idempotencyKey: 'test-key',
        });
        expect(orderModel.findByIdAndUpdate).toHaveBeenCalledWith(
            savedOrder._id,
            { $set: { paymentId: paymentSession.id } },
            { returnDocument: 'after', runValidators: true },
        );
        expect(res.json).toHaveBeenCalledWith({ paymentUrl: paymentSession.paymentUrl });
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
        const broker = { sendMessage: jest.fn(async () => { }) };
        const customerService = mockCustomerService('64b000000000000000000002');
        const orderService = new OrderService(logger, broker as unknown as Pick<MessageBroker, 'sendMessage'>, new MongooseOrderRepository(), customerService, 'http://catalog.test');
        const controller = new OrderController(logger, orderService, mockPaymentGateway(), broker as unknown as MessageBroker, customerService);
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
            auth: { sub: 'user-1' },
            headers: { 'idempotency-key': 'test-key' },
        } as unknown as AuthRequest;
        const res = { json: jest.fn() } as unknown as ExpressResponse;

        jest.spyOn(productCacheModel, 'find').mockImplementation(() => [] as never);
        jest.spyOn(globalThis, 'fetch').mockResolvedValue({
            ok: false,
            status: 404,
        } as unknown as Response);

        await expect(controller.create(req, res, jest.fn())).rejects.toMatchObject({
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
        const productId = '64b000000000000000000004';
        const toppingId = '64b000000000000000000005';
        const logger = {
            info: jest.fn(),
            debug: jest.fn(),
            warn: jest.fn(),
            error: jest.fn(),
        } as unknown as Logger;
        const broker = { sendMessage: jest.fn(async () => { }) };
        const customerService = mockCustomerService('64b000000000000000000006');
        const orderService = new OrderService(logger, broker as unknown as Pick<MessageBroker, 'sendMessage'>, new MongooseOrderRepository(), customerService, 'http://catalog.test');
        const paymentGW = mockPaymentGateway();
        const controller = new OrderController(logger, orderService, paymentGW, broker as unknown as MessageBroker, customerService);
        const req = {
            body: {
                cart: [{
                    _id: productId,
                    name: 'Pizza',
                    image: 'pizza.png',
                    tenantId: '1986',
                    priceConfiguration: {
                        Size: { priceType: 'base', availableOptions: { Medium: 500 } },
                    },
                    qty: 1,
                    chosenConfiguration: {
                        priceConfiguration: { Size: 'Medium' },
                        selectedToppings: [{ _id: toppingId }],
                    },
                }],
                tenantId: 1986,
                address: 'Mumbai',
                paymentMode: 'card',
            },
            auth: { sub: 'user-1' },
            headers: { 'idempotency-key': 'test-key' },
        } as unknown as AuthRequest;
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
        const savedOrder = { _id: '64b000000000000000000007' };

        jest.spyOn(productCacheModel, 'find').mockImplementation(() => [cachedProduct] as never);
        jest.spyOn(toppingCacheModel, 'find').mockImplementation(() => [] as never);
        mockOrderPersistence(savedOrder);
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

        await controller.create(req, res, jest.fn());

        expect(catalogFetch).toHaveBeenCalledWith(
            `http://catalog.test/toppings/${toppingId}`,
        );
        expect(cacheUpsert).toHaveBeenCalledWith(
            { toppingId },
            { $set: { price: 50, tenantId: '1986' } },
            { upsert: true, returnDocument: "after", runValidators: true },
        );
        expect(broker.sendMessage).toHaveBeenCalledWith('topping', JSON.stringify({
            id: toppingId,
            price: 50,
            tenantId: '1986',
        }));
        expect(orderModel.create).toHaveBeenCalledWith([expect.objectContaining({
            customerId: '64b000000000000000000006',
            tenantId: 1986,
            total: 749,
            discount: 0,
            taxes: 99,
            deliveryCharges: 100,
        })], { session: expect.anything() });
        expect(paymentGW.createSession).toHaveBeenCalledWith({
            amount: 749, orderId: savedOrder._id, tenantId: '1986', currency: 'inr', idempotencyKey: 'test-key',
        });
        expect(res.json).toHaveBeenCalledWith({ paymentUrl: paymentSession.paymentUrl });
        expect(logger.info).toHaveBeenCalledWith('Cached topping pricing from catalog', { toppingId });
    });
});
