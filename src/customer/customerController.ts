import type { Response } from "express";
import customerModel from "./customerModel.js";
import type { AuthRequest } from "../types/index.js";

export class CustomerController {
    getCustomer = async (req: AuthRequest, res: Response) => {
        const { sub, firstName, lastName, email } = req.auth;

        // res.json({ data: req.auth })
        const customer = await customerModel.findOne({ userId: sub });

        if (customer) {
            return res.json(customer);
        }

        const newCustomer = await customerModel.create({
            userId: sub,
            firstName,
            lastName,
            email,
            addresses: []
        });
        // todo: add logging
        return res.json(newCustomer)
    }
}