import type { Types } from "mongoose";

export interface Address {
    _id: Types.ObjectId;
    text: string;
    isDefault: boolean;
}

export interface Customer {
    userId: string;
    firstName: string;
    lastName: string;
    email: string;
    addresses: Address[];
    createdAt: Date;
    updatedAt: Date;
}

export interface NewCustomer {
    userId: string,
    firstName: string,
    lastName: string,
    email: string,
    addresses: []
}