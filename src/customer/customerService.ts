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

    updateAddress = async (userId: string, customerId: string, addressId: string, text: string) => {
        return customerModel.findOneAndUpdate(
            { _id: customerId, userId, "addresses._id": addressId },
            { $set: { "addresses.$.text": text } },
            { new: true, runValidators: true }
        );
    }

    deleteAddress = async (userId: string, customerId: string, addressId: string) => {
        return customerModel.findOneAndUpdate(
            { _id: customerId, userId, "addresses._id": addressId },
            { $pull: { addresses: { _id: addressId } } },
            { new: true }
        );
    }
}
