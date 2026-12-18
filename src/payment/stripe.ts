import Stripe from "stripe";
import type { CustomMetadata, GatewayPaymentStatus, PaymentGateWay, PaymentOptions, VerifiedSession } from "./paymentTypes.js";
import config from "config";

const mapPaymentStatus = (status: Stripe.Checkout.Session.PaymentStatus): GatewayPaymentStatus => {
    switch (status) {
        case "no_payment_required": return "no_payment_required";
        case "paid": return "paid";
        case "unpaid": return "unpaid";
        default: throw new Error(`Unsupported Stripe payment status: ${status}`);
    }
};

export class StripeGateWay implements PaymentGateWay {
    private stripeClient?: Stripe;

    private getStripe(): Stripe {
        return this.stripeClient ??= new Stripe(config.get<string>('stripe.secretKey'));
    }

    async createSession(options: PaymentOptions) {

        const session = await this.getStripe().checkout.sessions.create({
            metadata: {
                orderId: options.orderId,
                restaurantId: options.tenantId
            },
            line_items: [
                {
                    price_data: {
                        unit_amount: options.amount * 100,
                        product_data: {
                            name: "Online Pizza Order",
                            description: "Total amount to be paid",
                            images: [
                                "https://placehold.jp/150x150.png",
                            ]
                        },
                        currency: options.currency || "inr"
                    },
                    quantity: 1
                }
            ],
            mode: "payment",
            success_url: `${config.get('frontend.clientUI')}/payment?success=true&orderId=${options.orderId}`,
            cancel_url: `${config.get('frontend.clientUI')}/payment?success=false&orderId=${options.orderId}`,

        },
            options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : undefined,
        )

        if (!session.url) {
            throw new Error("Stripe did not return a checkout URL");
        }

        return {
            id: session.id,
            paymentUrl: session.url,
            paymentStatus: mapPaymentStatus(session.payment_status)
        }
    }

    async getSession(id: string): Promise<VerifiedSession> {
        const session = await this.getStripe().checkout.sessions.retrieve(id);

        const verifiedSession: VerifiedSession = {
            id: session.id,
            paymentStatus: mapPaymentStatus(session.payment_status),
            metadata: session.metadata as unknown as CustomMetadata
        }

        return verifiedSession;
    }
}
