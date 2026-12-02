import type { NextFunction, Response } from "express";
import customerModel from "./customerModel.js";
import { validationResult } from "express-validator";
import createHttpError from "http-errors";
import type { AuthRequest } from "../types/index.js";
import type { Logger } from "winston";
import type { CustomerService } from "./customerService.js";
import type { NewCustomer } from "./customerTypes.js";

export class CustomerController {
    constructor(private readonly logger: Logger, private customerService: CustomerService) { }

    getCustomer = async (req: AuthRequest, res: Response) => {
        const { sub, firstName, lastName, email } = req.auth;

        const customer = await this.customerService.getCustomer(sub);

        if (customer) {
            this.logger.info(`Customer already exists, customerId: ${sub}`)
            return res.json(customer);
        }

        const newCustomer = {
            userId: sub,
            firstName,
            lastName,
            email,
            addresses: []
        }

        const createdCustomer = await this.customerService.createCustomer(newCustomer as NewCustomer);

        this.logger.info('New customer created successfully.')
        return res.json(createdCustomer)
    }

    addresses = async (req: AuthRequest, res: Response) => {
        const { sub: userId } = req.auth;

        const customer = await customerModel.findOneAndUpdate(
            {
                _id: req.params.customerId,
                userId
            },
            {
                $push: {
                    addresses: {
                        text: req.body.address,
                        // todo: implement it later
                        isDefault: false
                    }
                }
            },
            { new: true }
        )

        this.logger.info(`Address update successfully for the customer ${customer?._id}`)
        return res.json(customer);
    }


    updateAddress = async (req: AuthRequest, res: Response, next: NextFunction) => {
        const result = validationResult(req);
        if (!result.isEmpty()) {
            return next(createHttpError(400, result.array()));
        }

        const { sub: userId } = req.auth;
        const { customerId, addressId } = req.params;
        const text = req.body.text as string;

        if (!customerId || !addressId) {
            return next(createHttpError(400, 'Customer ID and address ID are required.'));
        }

        const customer = await this.customerService.updateAddress(
            userId,
            customerId,
            addressId,
            text
        );

        if (!customer) {
            return res.status(404).json({ message: "Customer or address not found." });
        }

        this.logger.info(`Address ${addressId} updated for customer ${customerId}`);
        return res.json(customer);
    }

    deleteAddress = async (req: AuthRequest, res: Response, next: NextFunction) => {
        const result = validationResult(req);
        if (!result.isEmpty()) {
            return next(createHttpError(400, result.array()));
        }

        const { sub: userId } = req.auth;
        const { customerId, addressId } = req.params;

        if (!customerId || !addressId) {
            return next(createHttpError(400, "Customer ID and address ID are required."));
        }

        const customer = await this.customerService.deleteAddress(userId, customerId, addressId);

        if (!customer) {
            return res.status(404).json({ message: "Customer or address not found." });
        }

        this.logger.info(`Address ${addressId} deleted for customer ${customerId}`);
        return res.json(customer);
    }
}
