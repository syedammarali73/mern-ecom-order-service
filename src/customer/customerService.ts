import customerModel from "./customerModel.js";
import type { NewCustomer } from "./customerTypes.js";

export class CustomerService {
    createCustomer = async (customer: NewCustomer) => {
        const newCustomer = await customerModel.create(customer);
        return newCustomer;
    }

    getCustomer = async (userId: string) => {
        const customer = await customerModel.findOne({ userId });
        return customer;
    }

    addAddress = async (userId: string, customerId: string, text: string) => {
        return customerModel.findOneAndUpdate(
            { _id: customerId, userId },
            {
                $push: {
                    addresses: {
                        text,
                        // todo: implement it later
                        isDefault: false,
                    },
                },
            },
            { returnDocument: "after", runValidators: true },
        );
    }

    updateAddress = async (userId: string, customerId: string, addressId: string, text: string) => {
        return customerModel.findOneAndUpdate(
            { _id: customerId, userId, "addresses._id": addressId },
            { $set: { "addresses.$.text": text } },
            { returnDocument: "after", runValidators: true }
        );
    }

    deleteAddress = async (userId: string, customerId: string, addressId: string) => {
        return customerModel.findOneAndUpdate(
            { _id: customerId, userId, "addresses._id": addressId },
            { $pull: { addresses: { _id: addressId } } },
            { returnDocument: "after" }
        );
    }
}
