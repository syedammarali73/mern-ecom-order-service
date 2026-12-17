import type { Order } from "./orderTypes.js";

export type NewOrder = Omit<Order, "idempotencyKey">;

export interface OrderRepository {
    findIdempotentResponse(key: string): Promise<unknown | null>;
    findOrderByIdempotencyKey(key: string): Promise<unknown | null>;
    createOrderWithIdempotency(key: string, order: NewOrder): Promise<unknown>;
}
