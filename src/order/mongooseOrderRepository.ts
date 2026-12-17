import mongoose from "mongoose";
import orderModel from "./orderModel.js";
import idempotencyModel from "../idempotency/idempotencyModel.js";
import type { NewOrder, OrderRepository } from "./orderRepository.js";

export class MongooseOrderRepository implements OrderRepository {
    async findIdempotentResponse(key: string): Promise<unknown | null> {
        const record = await idempotencyModel.findOne({ key });
        return record?.response ?? null;
    }

    async findOrderByIdempotencyKey(key: string): Promise<unknown | null> {
        return orderModel.findOne({ idempotencyKey: key });
    }

    async createOrderWithIdempotency(key: string, order: NewOrder): Promise<unknown> {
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

            await idempotencyModel.create([{ key, response: createdOrder }], { session });
            await session.commitTransaction();
            return createdOrder;
        } catch (error) {
            await session.abortTransaction();
            throw error;
        } finally {
            await session.endSession();
        }
    }
}
