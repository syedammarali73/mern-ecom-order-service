import { jest } from "@jest/globals";
import { StripeGateWay } from "../../src/payment/stripe.js";

describe("StripeGateWay", () => {
  const gatewayWith = (sessions: {
    create: jest.Mock;
    retrieve: jest.Mock;
  }) => {
    const gateway = new StripeGateWay();
    (gateway as unknown as { stripeClient: unknown }).stripeClient = {
      checkout: { sessions },
    };
    return gateway;
  };

  it.each([
    ["paid", "paid"],
    ["unpaid", "unpaid"],
    ["no_payment_required", "no_payment_required"],
  ] as const)(
    "creates a checkout session and maps %s status",
    async (status, expected) => {
      const create = jest.fn(async () => ({
        id: "cs_1",
        url: "https://checkout.test/cs_1",
        payment_status: status,
      }));
      const gateway = gatewayWith({ create, retrieve: jest.fn() });
      await expect(
        gateway.createSession({
          amount: 12.5,
          orderId: "o1",
          tenantId: "7",
          idempotencyKey: "idem-1",
        }),
      ).resolves.toEqual({
        id: "cs_1",
        paymentUrl: "https://checkout.test/cs_1",
        paymentStatus: expected,
      });
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: { orderId: "o1", restaurantId: "7" },
          line_items: [
            expect.objectContaining({
              price_data: expect.objectContaining({
                unit_amount: 1250,
                currency: "inr",
              }),
            }),
          ],
          mode: "payment",
        }),
        { idempotencyKey: "idem-1" },
      );
    },
  );

  it("uses the default currency and omits idempotency options when absent", async () => {
    const create = jest.fn(async () => ({
      id: "cs_2",
      url: "https://checkout.test/cs_2",
      payment_status: "paid" as const,
    }));
    const gateway = gatewayWith({ create, retrieve: jest.fn() });
    await gateway.createSession({ amount: 20, orderId: "o2", tenantId: "8" });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        line_items: [
          expect.objectContaining({
            price_data: expect.objectContaining({ currency: "inr" }),
          }),
        ],
      }),
      undefined,
    );
  });

  it("throws when Stripe omits a URL or returns an unsupported payment status", async () => {
    const missingUrl = gatewayWith({
      create: jest.fn(async () => ({
        id: "cs_3",
        url: null,
        payment_status: "paid" as const,
      })),
      retrieve: jest.fn(),
    });
    await expect(
      missingUrl.createSession({ amount: 1, orderId: "o3", tenantId: "9" }),
    ).rejects.toThrow("Stripe did not return a checkout URL");
    const unsupported = gatewayWith({
      create: jest.fn(async () => ({
        id: "cs_4",
        url: "https://checkout.test/cs_4",
        payment_status: "processing" as never,
      })),
      retrieve: jest.fn(),
    });
    await expect(
      unsupported.createSession({ amount: 1, orderId: "o4", tenantId: "9" }),
    ).rejects.toThrow("Unsupported Stripe payment status: processing");
  });

  it("retrieves a session and maps its verified metadata and status", async () => {
    const retrieve = jest.fn(async () => ({
      id: "cs_5",
      payment_status: "no_payment_required" as const,
      metadata: { orderId: "o5" },
    }));
    const gateway = gatewayWith({ create: jest.fn(), retrieve });
    await expect(gateway.getSession("cs_5")).resolves.toEqual({
      id: "cs_5",
      paymentStatus: "no_payment_required",
      metadata: { orderId: "o5" },
    });
    expect(retrieve).toHaveBeenCalledWith("cs_5");
  });
});
