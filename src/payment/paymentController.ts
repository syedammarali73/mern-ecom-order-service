import type { Request, Response } from "express";
import type { PaymentGateWay } from "./paymentTypes.js";
import type { Logger } from "winston";
import orderModel from "../order/orderModel.js";
import { OrderEvents, PaymentStatus } from "../order/orderTypes.js";
import type { MessageBroker } from "../types/broker.js";
import config from 'config';

export class PaymentController {
    constructor(private paymentGW: PaymentGateWay, private logger: Logger, private broker: MessageBroker) { }

    handleWebhook = async (req: Request, res: Response) => {
        const webhookBody = req.body;

        this.logger.debug("Webhook received", {
            contentType: req.get("content-type"),
            bodyKeys: Object.keys(req.body ?? {}),
            eventType: req.body?.type ?? null,
            sessionId: req.body?.data?.object?.id ?? null,
        });

        if (webhookBody.type === 'checkout.session.completed') {
            const verifiedSession = await this.paymentGW.getSession(webhookBody.data.object.id)

            const isPaymentSuccess = verifiedSession.paymentStatus === 'paid';

            const updatedOrder = await orderModel.findOneAndUpdate({
                _id: verifiedSession.metadata.orderId
            },
                {
                    paymentId: verifiedSession.id,
                    paymentStatus: isPaymentSuccess ? PaymentStatus.PAID : PaymentStatus.FAILED
                },
                { returnDocument: 'after' }
            )

            // todo: prevention for broker message fail
            const brokerMessage = {
                event_type: OrderEvents.PAYMENT_STATUS_UPDATE,
                data: updatedOrder
            }

            await this.broker.sendMessage(config.get('kafka.topic2'), JSON.stringify(brokerMessage), updatedOrder?._id.toString());
        }

        return res.json({ success: true });
    }
}
