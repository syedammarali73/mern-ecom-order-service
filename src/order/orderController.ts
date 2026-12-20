import type { Response as ExpressResponse, NextFunction } from "express";
import createHttpError from "http-errors";
import type { Logger } from "winston";
import { OrderStatus, PaymentMode, PaymentStatus } from "./orderTypes.js";
import type { OrderService } from "./orderService.js";
import type { PaymentGateWay } from "../payment/paymentTypes.js";
import type { MessageBroker } from "../types/broker.js";
import config from 'config';
import type { OrderPagination } from "./orderRepository.js";
import type { AuthRequest } from "../types/index.js";
import type { CustomerService } from "../customer/customerService.js";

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
            orderStatus: OrderStatus.PREPARING,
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
            await this.broker.sendMessage(config.get('kafka.topic2'), JSON.stringify([updatedOrder]));
            return res.json({ paymentUrl: session.paymentUrl });
        }

        // CASH Payment
        await this.broker.sendMessage(config.get('kafka.topic2'), JSON.stringify(newOrder));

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
}
