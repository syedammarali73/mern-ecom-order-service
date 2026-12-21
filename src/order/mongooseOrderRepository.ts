import mongoose from "mongoose";
import orderModel from "./orderModel.js";
import idempotencyModel from "../idempotency/idempotencyModel.js";
import type { NewOrder, OrderPage, OrderPagination, OrderRepository, OrderResult } from "./orderRepository.js";

const toOrderResult = (value: unknown): OrderResult => {
    if (typeof value !== "object" || value === null || !("_id" in value) || value._id == null) {
        throw new Error("Stored order is missing its ID");
    }

    const data = "toJSON" in value && typeof value.toJSON === "function"
        ? value.toJSON() as Record<string, unknown>
        : value as Record<string, unknown>;

    return { ...data, _id: String(value._id) };
};

export class MongooseOrderRepository implements OrderRepository {

    async findAll(filter: { tenantId?: string }): Promise<OrderResult[]> {
        const orders = await orderModel.find(filter)
            .sort({ createdAt: -1 })
            .populate("customerId")
            .exec();
        return orders.map(toOrderResult);
    }

    async findByCustomerId(customerId: string, { page, limit }: OrderPagination): Promise<OrderPage> {
        const [orders, totalItems] = await Promise.all([
            orderModel.find({ customerId }, { cart: 0, idempotencyKey: 0 })
                .sort({ createdAt: -1, _id: -1 })
                .skip((page - 1) * limit)
                .limit(limit),
            orderModel.countDocuments({ customerId }),
        ]);

        return {
            orders: orders.map(toOrderResult),
            pagination: { page, limit, totalItems, totalPages: Math.ceil(totalItems / limit) },
        };
    }

    async setPaymentId(orderId: string, paymentId: string): Promise<OrderResult | null> {
        const order = await orderModel.findByIdAndUpdate(
            orderId,
            { $set: { paymentId } },
            { returnDocument: "after", runValidators: true },
        );
        return order ? toOrderResult(order) : null;
    }

    async findIdempotentResponse(key: string): Promise<OrderResult | null> {
        const record = await idempotencyModel.findOne({ key });
        return record?.response == null ? null : toOrderResult(record.response);
    }

    async findOrderByIdempotencyKey(key: string): Promise<OrderResult | null> {
        const order = await orderModel.findOne({ idempotencyKey: key });
        return order ? toOrderResult(order) : null;
    }

    async createOrderWithIdempotency(key: string, order: NewOrder): Promise<OrderResult> {
        const session = await mongoose.startSession();

        try {
            await session.startTransaction();
            const [createdOrder] = await orderModel.create(
                [{ ...order, idempotencyKey: key }],
                { session },
            );

            if (!createdOrder) {
                throw new Error("Order creation returned no document");
            }

            const result = toOrderResult(createdOrder);
            await idempotencyModel.create([{ key, response: createdOrder }], { session });
            await session.commitTransaction();
            return result;
        } catch (error) {
            await session.abortTransaction();
            throw error;
        } finally {
            await session.endSession();
        }
    }
}
