import { jest } from "@jest/globals";
import type { Logger } from "winston";
import { OrderController } from "../../src/order/orderController.js";
import { OrderStatus } from "../../src/order/orderTypes.js";

describe("OrderController", () => {
  const logger = { info: jest.fn(), debug: jest.fn() } as unknown as Logger;
  let service: Record<string, jest.Mock>;
  let customerService: { getCustomer: jest.Mock };
  let paymentGW: { createSession: jest.Mock };
  let broker: { sendMessage: jest.Mock };
  let controller: OrderController;
  const req = (auth: Record<string, unknown> = {}) =>
    ({
      auth: { sub: "u1", role: "admin", tenant: "7", ...auth },
      params: {},
      query: {},
      headers: {},
      body: {},
    }) as never;
  const res = () => ({
    json: jest.fn((value) => value),
    locals: { orderPagination: { page: 1, limit: 10 } },
  });

  beforeEach(() => {
    jest.clearAllMocks();
    service = {
      calculateTotal: jest.fn(async () => 100),
      getDiscountPercentage: jest.fn(async () => 10),
      calculateAmounts: jest.fn(() => ({
        discount: 10,
        deliveryCharges: 100,
        taxes: 16,
        total: 106,
      })),
      createIdempotentOrder: jest.fn(async () => [{ _id: "o1" }]),
      setPaymentId: jest.fn(async () => ({ _id: "o1" })),
      getMyOrders: jest.fn(async () => ({ orders: [] })),
      getOrderById: jest.fn(async () => ({
        _id: "o1",
        tenantId: 7,
        customerId: { _id: "c1" },
      })),
      enrichOrderToppings: jest.fn(async (order) => order),
      getAllOrders: jest.fn(async () => []),
      getOrder: jest.fn(async () => ({ _id: "o1", tenantId: 7 })),
      updateOrderStatus: jest.fn(async () => ({ _id: "o1" })),
    };
    customerService = { getCustomer: jest.fn(async () => ({ _id: "c1" })) };
    paymentGW = {
      createSession: jest.fn(async () => ({
        id: "pay1",
        paymentUrl: "https://pay.test",
      })),
    };
    broker = { sendMessage: jest.fn(async () => {}) };
    controller = new OrderController(
      logger,
      service as never,
      paymentGW as never,
      broker as never,
      customerService as never,
    );
  });

  it("creates cash orders and publishes them", async () => {
    const request = req();
    (request as { body: object; headers: object }).body = {
      cart: [{}],
      tenantId: 7,
      paymentMode: "cash",
      address: "A",
    };
    (request as { headers: object }).headers = { "idempotency-key": " key " };
    const response = res();
    await controller.create(request, response as never, jest.fn());
    expect(service.createIdempotentOrder).toHaveBeenCalledWith(
      "key",
      expect.objectContaining({
        customerId: "c1",
        orderStatus: OrderStatus.RECEIVED,
        total: 106,
      }),
    );
    expect(paymentGW.createSession).not.toHaveBeenCalled();
    expect(broker.sendMessage).toHaveBeenCalled();
    expect(response.json).toHaveBeenCalledWith({ paymentUrl: null });
  });

  it("creates card payment session and publishes updated order", async () => {
    const request = req();
    (request as { body: object; headers: object }).body = {
      cart: [{}],
      tenantId: 7,
      paymentMode: "card",
      address: "A",
    };
    (request as { headers: object }).headers = { "idempotency-key": "key" };
    const response = res();
    await controller.create(request, response as never, jest.fn());
    expect(paymentGW.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 106,
        orderId: "o1",
        idempotencyKey: "key",
      }),
    );
    expect(service.setPaymentId).toHaveBeenCalledWith("o1", "pay1");
    expect(response.json).toHaveBeenCalledWith({
      paymentUrl: "https://pay.test",
    });
  });

  it("passes missing customer and idempotency key errors to next", async () => {
    const next = jest.fn();
    customerService.getCustomer.mockResolvedValueOnce(null as never);
    const request = req();
    (request as { body: object }).body = { cart: [] };
    await controller.create(request, res() as never, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 404 }));
    customerService.getCustomer.mockResolvedValueOnce({ _id: "c1" } as never);
    (request as { headers: object }).headers = {};
    await controller.create(request, res() as never, next);
    expect(next).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 400 }),
    );
  });

  it("handles mine and single order ownership, filtering, and not-found paths", async () => {
    const response = res();
    await controller.getMine(req(), response as never, jest.fn());
    expect(service.getMyOrders).toHaveBeenCalledWith("u1", {
      page: 1,
      limit: 10,
    });
    const adminRequest = req();
    (adminRequest as { params: object; query: object }).params = {
      orderId: "64b000000000000000000001",
    };
    (adminRequest as { query: object }).query = {
      fields: " orderStatus, ,paymentStatus ",
    };
    await controller.getSingle(adminRequest, response as never, jest.fn());
    expect(service.getOrderById).toHaveBeenCalledWith(
      "64b000000000000000000001",
      { customerId: 1, orderStatus: 1, paymentStatus: 1 },
    );
    expect(service.enrichOrderToppings).toHaveBeenCalled();
    const invalid = req();
    (invalid as { params: object }).params = { orderId: "bad" };
    const next = jest.fn();
    await controller.getSingle(invalid, response as never, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 400 }));
    service.getOrderById!.mockResolvedValueOnce(null as never);
    const missing = req();
    (missing as { params: object }).params = {
      orderId: "64b000000000000000000001",
    };
    await controller.getSingle(missing, response as never, next);
    expect(next).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: "Order does not exists" }),
    );
  });

  it("enforces customer and manager single-order access and lists orders by role", async () => {
    const response = res();
    const customerReq = req({ role: "customer" });
    (customerReq as { params: object }).params = {
      orderId: "64b000000000000000000001",
    };
    await controller.getSingle(customerReq, response as never, jest.fn());
    expect(customerService.getCustomer).toHaveBeenCalledWith("u1");
    const managerReq = req({ role: "manager", tenant: "9" });
    (managerReq as { params: object }).params = {
      orderId: "64b000000000000000000001",
    };
    const next = jest.fn();
    await controller.getSingle(managerReq, response as never, next);
    expect(next).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 403 }),
    );
    await controller.getAll(req({ role: "admin" }), response as never, next);
    expect(service.getAllOrders).toHaveBeenCalledWith(undefined);
    await controller.getAll(
      req({ role: "manager", tenant: "7" }),
      response as never,
      next,
    );
    expect(service.getAllOrders).toHaveBeenLastCalledWith("7");
    await controller.getAll(req({ role: "customer" }), response as never, next);
    expect(next).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 403 }),
    );
  });

  it("updates status for authorized tenant and rejects missing, cross-tenant, or unauthorized updates", async () => {
    const response = res();
    const manager = req({ role: "manager" });
    (manager as { params: object; body: object }).params = { orderId: "o1" };
    (manager as { body: object }).body = { status: OrderStatus.PREPARED };
    await controller.changeStatus(manager, response as never, jest.fn());
    expect(service.updateOrderStatus).toHaveBeenCalledWith(
      "o1",
      OrderStatus.PREPARED,
    );
    const next = jest.fn();
    service.getOrder!.mockResolvedValueOnce(null as never);
    await controller.changeStatus(manager, response as never, next);
    expect(next).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: "Order not found." }),
    );
    const other = req({ role: "manager", tenant: "9" });
    (other as { params: object; body: object }).params = { orderId: "o1" };
    (other as { body: object }).body = { status: OrderStatus.PREPARED };
    await controller.changeStatus(other, response as never, next);
    expect(next).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 403 }),
    );
    await controller.changeStatus(
      req({ role: "customer" }),
      response as never,
      next,
    );
    expect(next).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 403 }),
    );
  });
});
