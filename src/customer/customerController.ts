import type { Response } from "express";
import customerModel from "./customerModel.js";
import type { AuthRequest } from "../types/index.js";
import type { Logger } from "winston";

export class CustomerController {
    constructor(private readonly logger: Logger) { }

    getCustomer = async (req: AuthRequest, res: Response) => {
        const { sub, firstName, lastName, email } = req.auth;

        const customer = await customerModel.findOne({ userId: sub });

        if (customer) {
            this.logger.info(`Customer already exists, customerId: ${sub}`)
            return res.json(customer);
        }

        const newCustomer = await customerModel.create({
            userId: sub,
            firstName,
            lastName,
            email,
            addresses: []
        });
        this.logger.info('New customer created successfully.')
        return res.json(newCustomer)
    }

    addresses = async (req: AuthRequest, res: Response) => {
        const { sub: userId } = req.auth;

        const customer = await customerModel.findOneAndUpdate(
            {
                _id: req.params.id,
                userId
            },
            {
                $push: {
                    addresses: {
                        text: req.body.addresses,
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