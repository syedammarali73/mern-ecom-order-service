import type { Request, Response } from "express";
import type { PaymentGateWay } from "./paymentTypes.js";
import type { Logger } from "winston";
import orderModel from "../order/orderModel.js";
import { PaymentStatus } from "../order/orderTypes.js";

export class PaymentController {
    constructor(private paymentGW: PaymentGateWay, private logger: Logger) { }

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
            console.log(verifiedSession);

            const isPaymentSuccess = verifiedSession.paymentStatus === 'paid';

            const updatedOrder = await orderModel.findOneAndUpdate({
                _id: verifiedSession.metadata.orderId
            },
                {
                    paymentStatus: isPaymentSuccess ? PaymentStatus.PAID : PaymentStatus.FAILED
                },
                { returnDocument: 'after' }
            )

            // todo: send update to kafka broker
        }

        return res.json({ success: true });
    }
}