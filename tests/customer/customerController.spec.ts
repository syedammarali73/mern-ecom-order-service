import type { NextFunction, Response } from 'express';
import type { AuthRequest } from '../../src/types/index.js';
import type { Logger } from 'winston';
import { jest } from '@jest/globals';
import { CustomerController } from '../../src/customer/customerController.js';
import type { CustomerService } from '../../src/customer/customerService.js';

describe('CustomerController address guards', () => {
    const logger = { info: jest.fn() } as unknown as Logger;
    const service = {
        addAddress: jest.fn(),
        updateAddress: jest.fn<(...args: [string, string, string, string]) => Promise<unknown>>(),
        deleteAddress: jest.fn(),
    };
    const controller = new CustomerController(logger, service as unknown as CustomerService);
    const makeRequest = (params: Record<string, string> = {}): AuthRequest => ({
        auth: { sub: 'user-1', role: 'CUSTOMER' },
        params,
        body: { address: 'Main Street', text: 'Main Street' },
    } as unknown as AuthRequest);
    const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),
    } as unknown as Response;
    const nextMock = jest.fn();
    const next = nextMock as unknown as NextFunction;

    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('returns 400 when adding an address without a customer ID', async () => {
        await controller.addresses(makeRequest(), res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ message: 'Customer ID is required.' });
        expect(service.addAddress).not.toHaveBeenCalled();
    });

    it.each([
        ['update', 'updateAddress'],
        ['delete', 'deleteAddress'],
    ] as const)('passes a 400 error to next when %s IDs are missing', async (_name, method) => {
        await controller[method](makeRequest(), res, next);

        expect(nextMock).toHaveBeenCalledTimes(1);
        expect(nextMock.mock.calls[0]?.[0]).toMatchObject({
            status: 400,
            message: 'Customer ID and address ID are required.',
        });
        expect(service[method]).not.toHaveBeenCalled();
    });

    it('returns 404 when the address update does not find a customer or address', async () => {
        const customerId = 'customer-1';
        const addressId = 'address-1';
        service.updateAddress.mockResolvedValueOnce(null);

        await controller.updateAddress(makeRequest({ customerId, addressId }), res, next);

        expect(service.updateAddress).toHaveBeenCalledWith(
            'user-1', customerId, addressId, 'Main Street',
        );
        expect(res.status).toHaveBeenCalledWith(404);
        expect(res.json).toHaveBeenCalledWith({
            message: 'Customer or address not found.',
        });
    });

    it('returns the updated customer and logs the address update', async () => {
        const customerId = 'customer-1';
        const addressId = 'address-1';
        const customer = { _id: customerId };
        service.updateAddress.mockResolvedValueOnce(customer);

        await controller.updateAddress(makeRequest({ customerId, addressId }), res, next);

        expect(service.updateAddress).toHaveBeenCalledWith(
            'user-1', customerId, addressId, 'Main Street',
        );
        expect(logger.info).toHaveBeenCalledWith(
            `Address ${addressId} updated for customer ${customerId}`,
        );
        expect(res.json).toHaveBeenCalledWith(customer);
    });
});
