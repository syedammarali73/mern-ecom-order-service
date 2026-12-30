import express from "express";
import request from "supertest";
import paymentRoute from "../../src/payment/paymentRoute.js";

describe("payment webhook route", () => {
  it("returns success for event types that do not require payment verification", async () => {
    const app = express();
    app.use(express.json());
    app.use("/payment", paymentRoute);
    const response = await request(app)
      .post("/payment/webhook")
      .send({ type: "checkout.session.expired" });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true });
  });
});
