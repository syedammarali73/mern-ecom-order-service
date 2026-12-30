import type { Request, Response } from "express";
import type { Logger } from "winston";
import { jest } from "@jest/globals";
import orderModel from "../../src/order/orderModel.js";
import { PaymentStatus } from "../../src/order/orderTypes.js";
import { PaymentController } from "../../src/payment/paymentController.js";
import type { PaymentGateWay } from "../../src/payment/paymentTypes.js";
import type { MessageBroker } from "../../src/types/broker.js";

describe("PaymentController", () => {
  afterEach(() => jest.restoreAllMocks());

  it("persists the session ID and payment status on completion", async () => {
    const updatedOrder = {
      _id: "64b000000000000000000003",
      paymentId: "cs_test_123",
      paymentStatus: PaymentStatus.PAID,
    };
    const update = jest
      .spyOn(orderModel, "findOneAndUpdate")
      .mockImplementation(() => Promise.resolve(updatedOrder) as never);
    const paymentGW = {
      getSession: jest.fn(async () => ({
        id: "cs_test_123",
        metadata: { orderId: updatedOrder._id },
        paymentStatus: "paid" as const,
      })),
    } as unknown as PaymentGateWay;
    const broker = { sendMessage: jest.fn(async () => {}) };
    const logger = { debug: jest.fn() } as unknown as Logger;
    const controller = new PaymentController(
      paymentGW,
      logger,
      broker as unknown as MessageBroker,
    );
    const req = {
      body: {
        type: "checkout.session.completed",
        data: { object: { id: "cs_test_123" } },
      },
      get: jest.fn(),
    } as unknown as Request;
    const res = { json: jest.fn() } as unknown as Response;

    await controller.handleWebhook(req, res);

    expect(update).toHaveBeenCalledWith(
      { _id: updatedOrder._id },
      { paymentId: "cs_test_123", paymentStatus: PaymentStatus.PAID },
      { returnDocument: "after" },
    );
    expect(res.json).toHaveBeenCalledWith({ success: true });
    expect(broker.sendMessage).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("PAYMENT_STATUS_UPDATE"),
      updatedOrder._id,
    );
  });

  it("marks a completed but unpaid session failed and skips persistence for other events", async () => {
    const update = jest
      .spyOn(orderModel, "findOneAndUpdate")
      .mockImplementation(() => Promise.resolve(null) as never);
    const paymentGW = {
      getSession: jest.fn(async () => ({
        id: "cs_unpaid",
        metadata: { orderId: "order-2" },
        paymentStatus: "unpaid" as const,
      })),
    } as unknown as PaymentGateWay;
    const broker = { sendMessage: jest.fn(async () => {}) };
    const logger = { debug: jest.fn() } as unknown as Logger;
    const controller = new PaymentController(
      paymentGW,
      logger,
      broker as unknown as MessageBroker,
    );
    const res = { json: jest.fn() } as unknown as Response;
    const completed = {
      body: {
        type: "checkout.session.completed",
        data: { object: { id: "cs_unpaid" } },
      },
      get: jest.fn(),
    } as unknown as Request;
    await controller.handleWebhook(completed, res);
    expect(update).toHaveBeenCalledWith(
      { _id: "order-2" },
      { paymentId: "cs_unpaid", paymentStatus: PaymentStatus.FAILED },
      { returnDocument: "after" },
    );
    expect(broker.sendMessage).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining("PAYMENT_STATUS_UPDATE"),
      undefined,
    );
    const ignored = {
      body: { type: "checkout.session.expired" },
      get: jest.fn(),
    } as unknown as Request;
    await controller.handleWebhook(ignored, res);
    expect(paymentGW.getSession).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledTimes(2);
  });
});
