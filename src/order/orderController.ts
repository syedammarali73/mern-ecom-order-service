import type { Response as ExpressResponse, NextFunction } from "express";
import createHttpError from "http-errors";
import type { Logger } from "winston";
import { OrderEvents, OrderStatus, PaymentMode, PaymentStatus } from "./orderTypes.js";
import type { OrderService } from "./orderService.js";
import type { PaymentGateWay } from "../payment/paymentTypes.js";
import type { MessageBroker } from "../types/broker.js";
import config from 'config';
import type { OrderPagination } from "./orderRepository.js";
import type { AuthRequest } from "../types/index.js";
import type { CustomerService } from "../customer/customerService.js";
import { isValidObjectId } from "mongoose";
import { Roles } from "../constants.ts/index.js";
import orderModel from "./orderModel.js";

export class OrderController {
    constructor(
        private readonly logger: Logger,
        private readonly orderService: OrderService,
        private readonly paymentGW: PaymentGateWay,
        private readonly broker: MessageBroker,
        private readonly customerService: CustomerService
    ) { }

    create = async (req: AuthRequest, res: ExpressResponse, next: NextFunction) => {
        const { cart, couponCode, tenantId, paymentMode, comment, address } = req.body;
        const customer = await this.customerService.getCustomer(req.auth.sub);
        if (!customer) {
            return next(createHttpError(404, "Customer not found"));
        }
        const customerId = String(customer._id);
        this.logger.info("Calculating order total", { itemCount: cart.length });

        const subTotal = await this.orderService.calculateTotal(cart);
        const discountPercentage = await this.orderService.getDiscountPercentage(couponCode, tenantId);
        const {
            discount: discountAmount,
            deliveryCharges,
            taxes,
            total,
        } = this.orderService.calculateAmounts(subTotal, discountPercentage);

        this.logger.info("Order amount breakdown calculated", {
            itemCount: cart.length,
            subTotal,
            discountAmount,
            deliveryCharges,
            taxes,
            total,
        });

        const requestIdempotencyKey = req.headers["idempotency-key"];
        if (typeof requestIdempotencyKey !== "string" || !requestIdempotencyKey.trim()) {
            return next(createHttpError(400, "Idempotency-Key header is required"));
        }
        const idempotencyKey = requestIdempotencyKey.trim();

        const newOrder = await this.orderService.createIdempotentOrder(idempotencyKey, {
            cart,
            address,
            comment,
            customerId,
            tenantId,
            discount: discountAmount,
            deliveryCharges,
            taxes,
            total,
            paymentMode,
            orderStatus: OrderStatus.RECEIVED,
            paymentStatus: PaymentStatus.PENDING,
        });

        // Payment processing...
        if (paymentMode === PaymentMode.CARD) {
            const session = await this.paymentGW.createSession({
                amount: total,
                orderId: newOrder[0]._id,
                tenantId: String(tenantId),
                currency: 'inr',
                idempotencyKey: idempotencyKey
            });

            const updatedOrder = await this.orderService.setPaymentId(newOrder[0]._id, session.id);

            const brokerMessage = {
                event_type: OrderEvents.ORDER_CREATE,
                data: updatedOrder
            }

            await this.broker.sendMessage(config.get('kafka.topic2'), JSON.stringify(brokerMessage), updatedOrder._id.toString());

            return res.json({ paymentUrl: session.paymentUrl });
        }

        // CASH Payment
        const brokerMessage = {
            event_type: OrderEvents.ORDER_CREATE,
            data: newOrder[0]
        }

        await this.broker.sendMessage(config.get('kafka.topic2'), JSON.stringify(brokerMessage), newOrder[0]._id.toString());

        return res.json({ paymentUrl: null });
    };

    getMine = async (req: AuthRequest, res: ExpressResponse, next: NextFunction) => {
        const userId = req.auth.sub;

        if (!userId) {
            return next(createHttpError(400, 'No userId found'))
        }

        const pagination = res.locals.orderPagination as OrderPagination;
        const result = await this.orderService.getMyOrders(userId, pagination);

        return res.json(result);
    }

    getSingle = async (req: AuthRequest, res: ExpressResponse, next: NextFunction) => {
        const { orderId } = req.params;
        const { sub: userId, role, tenant } = req.auth;

        this.logger.debug(`orderId: ${orderId}, userId: ${userId}, role: ${role}, tenant: ${tenant}`);

        if (!isValidObjectId(orderId)) {
            return next(createHttpError(400, "Invalid order id"));
        }

        // const fields = req.query.fields ? req.query.fields.toString().split(",") : []; // ["orderStatus", "paymentStatus"]

        const fields = req.query.fields
            ? req.query.fields.toString().split(",").map((f) => f.trim()).filter(Boolean)
            : [];


        const projection = fields.reduce<Record<string, 1>>((acc, field) => {
            acc[field] = 1;
            return acc;
        }, { customerId: 1 });

        const order = await this.orderService.getOrderById(orderId as string, projection);

        if (!order) {
            return next(createHttpError(400, "Order does not exists"));
        }


        // What roles can access this endpoint: admin, manager (for their own restaurant), customer (own order)
        if (role === 'admin') {
            return res.json(await this.orderService.enrichOrderToppings(order));
        }

        const myRestaurantOrder = String(order.tenantId) === String(tenant);

        if (role === 'manager' && myRestaurantOrder) {
            return res.json(await this.orderService.enrichOrderToppings(order));
        }

        if (role === 'customer') {
            const customer = await this.customerService.getCustomer(userId);

            if (!customer) {
                return next(createHttpError(400, "No customer found."));
            }

            if (order.customerId._id.toString() === customer._id.toString()) {
                return res.json(await this.orderService.enrichOrderToppings(order));
            }
        }

        return next(createHttpError(403, "Operation not permitted."));
    }

    getAll = async (req: AuthRequest, res: ExpressResponse, next: NextFunction) => {
        const { role, tenant: managerTenantId } = req.auth;
        const requestedTenantId = typeof req.query.tenantId === "string"
            ? req.query.tenantId
            : undefined;
        if (role === Roles.CUSTOMER) {
            return next(createHttpError(403, "Not allowed."));
        }

        if (role === Roles.ADMIN) {
            const orders = await this.orderService.getAllOrders(requestedTenantId);
            return res.json(orders);
        }

        if (role === Roles.MANAGER) {
            const orders = await this.orderService.getAllOrders(managerTenantId);
            return res.json(orders);
        }

        return next(createHttpError(403, "Operation not permitted."));
    }

    changeStatus = async (req: AuthRequest, res: ExpressResponse, next: NextFunction) => {
        const { role, tenant: tenantId } = req.auth;
        const orderId = req.params.orderId;
        const status = req.body.status as OrderStatus;

        if (role === Roles.ADMIN || role === Roles.MANAGER) {
            const order = await this.orderService.getOrder(`${orderId}`);

            if (!order) {
                return next(createHttpError(400, 'Order not found.'))
            }

            const orderTenantId = String(order.tenantId).trim();
            const managerTenantId = String(tenantId).trim();

            const isMyRestaurantOrder = orderTenantId === managerTenantId;

            this.logger.debug("Checking manager order tenant scope", {
                orderTenantId,
                orderTenantIdType: typeof order.tenantId,
                managerTenantId,
                managerTenantIdType: typeof tenantId,
                isMyRestaurantOrder,
            });

            if (role === Roles.MANAGER && !isMyRestaurantOrder) {
                return next(createHttpError(403, 'Not allowed.'))
            }

            const updatedOrder = await this.orderService.updateOrderStatus(`${orderId}`, status);

            const brokerMessage = {
                event_type: OrderEvents.ORDER_STATUS_UPDATE,
                data: updatedOrder
            }

            await this.broker.sendMessage(config.get('kafka.topic2'), JSON.stringify(brokerMessage), updatedOrder?._id.toString());

            return res.json({ _id: updatedOrder?._id })
        }

        return next(createHttpError(403, "Not allowed."));
    }
}
