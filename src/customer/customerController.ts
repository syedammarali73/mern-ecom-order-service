import type { Response } from "express";
import customerModel from "./customerModel.js";
import mongoose from "mongoose";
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
}
