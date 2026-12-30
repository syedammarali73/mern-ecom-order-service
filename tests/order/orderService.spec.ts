import { jest } from "@jest/globals";
import type { Logger } from "winston";
import couponModel from "../../src/coupon/couponModel.js";
import orderModel from "../../src/order/orderModel.js";
import productCacheModel from "../../src/productCache/productCacheModel.js";
import toppingCacheModel from "../../src/toppingCache/toppingCacheModel.js";
import { OrderService } from "../../src/order/orderService.js";
import type { OrderRepository } from "../../src/order/orderRepository.js";
import type { MessageBroker } from "../../src/types/broker.js";
import type { CustomerService } from "../../src/customer/customerService.js";

describe("OrderService", () => {
  const logger = {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  } as unknown as Logger;
  const broker = { sendMessage: jest.fn(async () => {}) };
  const customerService = {
    getCustomer: jest.fn(),
  } as unknown as CustomerService;
  let repository: jest.Mocked<OrderRepository>;
  let service: OrderService;

  beforeEach(() => {
    jest.clearAllMocks();
    repository = {
      findIdempotentResponse: jest.fn(),
      findOrderByIdempotencyKey: jest.fn(),
      createOrderWithIdempotency: jest.fn(),
      setPaymentId: jest.fn(),
      findByCustomerId: jest.fn(),
      findAll: jest.fn(),
    };
    service = new OrderService(
      logger,
      broker as unknown as Pick<MessageBroker, "sendMessage">,
      repository,
      customerService,
      "http://catalog.test",
    );
  });

  it("delegates order queries and status updates to the model", async () => {
    const populated = {
      populate: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      lean: jest.fn(async () => ({ _id: "o1" })),
    };
    jest.spyOn(orderModel, "findOne").mockReturnValue(populated as never);
    await expect(service.getOrderById("o1", { total: 1 })).resolves.toEqual({
      _id: "o1",
    });
    expect(orderModel.findOne).toHaveBeenCalledWith(
      { _id: "o1" },
      { total: 1 },
    );
    expect(populated.select).toHaveBeenCalledWith("-idempotencyKey");
    const order = { _id: "o1" };
    jest.spyOn(orderModel, "findOne").mockResolvedValue(order as never);
    await expect(service.getOrder("o1")).resolves.toBe(order);
    jest
      .spyOn(orderModel, "findOneAndUpdate")
      .mockResolvedValue(order as never);
    await expect(service.updateOrderStatus("o1", "ready")).resolves.toBe(order);
    expect(orderModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: "o1" },
      { orderStatus: "ready" },
      { returnDocument: "after" },
    );
  });

  it("enriches toppings from cache and catalog, skipping malformed entries", async () => {
    const order = {
      cart: [
        {
          chosenConfiguration: {
            selectedToppings: [{ _id: "t1" }, { _id: 7 }, {}],
          },
        },
        {},
      ],
    };
    jest
      .spyOn(toppingCacheModel, "find")
      .mockImplementation(() => Promise.resolve([]) as never);
    jest
      .spyOn(toppingCacheModel, "findOneAndUpdate")
      .mockResolvedValue({
        toppingId: "t1",
        price: 15,
        tenantId: "8",
        name: "Olive",
        image: "olive.png",
        categoryId: "c1",
      } as never);
    const fetchSpy = jest
      .spyOn(globalThis, "fetch")
      .mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          _id: "t1",
          price: 15,
          tenantId: "8",
          name: "Olive",
          image: "olive.png",
          categoryId: "c1",
        }),
      } as Response);
    await expect(service.enrichOrderToppings(order)).resolves.toBe(order);
    expect(fetchSpy).toHaveBeenCalledWith("http://catalog.test/toppings/t1");
    expect(order.cart[0].chosenConfiguration.selectedToppings[0]).toMatchObject(
      { price: 15, name: "Olive", tenantId: "8" },
    );
    const noCart = { cart: "nope" };
    await expect(service.enrichOrderToppings(noCart)).resolves.toBe(noCart);
    await expect(
      service.enrichOrderToppings({ cart: [{}] }),
    ).resolves.toMatchObject({ cart: [{}] });
  });

  it("handles customer lookup, tenant filtering and missing payment orders", async () => {
    (customerService.getCustomer as jest.Mock).mockResolvedValue(null);
    await expect(
      service.getMyOrders("u1", { page: 1, limit: 10 }),
    ).rejects.toMatchObject({ status: 404 });
    (customerService.getCustomer as jest.Mock).mockResolvedValue({ _id: "c1" });
    const page = { orders: [], pagination: {} };
    repository.findByCustomerId.mockResolvedValue(page as never);
    await expect(
      service.getMyOrders("u1", { page: 1, limit: 10 }),
    ).resolves.toBe(page);
    expect(repository.findByCustomerId).toHaveBeenCalledWith("c1", {
      page: 1,
      limit: 10,
    });
    repository.findAll.mockResolvedValue([]);
    await service.getAllOrders();
    await service.getAllOrders("tenant-1");
    expect(repository.findAll).toHaveBeenNthCalledWith(1, {});
    expect(repository.findAll).toHaveBeenNthCalledWith(2, {
      tenantId: "tenant-1",
    });
    repository.setPaymentId.mockResolvedValue(null);
    await expect(service.setPaymentId("o1", "p1")).rejects.toMatchObject({
      status: 404,
    });
  });

  it("returns valid coupon discount and zero for absent, blank or expired coupons", async () => {
    const find = jest
      .spyOn(couponModel, "findOne")
      .mockResolvedValue({
        discount: 12,
        validUpto: new Date(Date.now() + 60000),
      } as never);
    await expect(service.getDiscountPercentage(" SAVE ", 3)).resolves.toBe(12);
    expect(find).toHaveBeenCalledWith({ code: "SAVE", tenant: 3 });
    await expect(service.getDiscountPercentage("  ", 3)).resolves.toBe(0);
    find.mockResolvedValueOnce(null as never);
    await expect(service.getDiscountPercentage("NOPE", 3)).resolves.toBe(0);
    find.mockResolvedValueOnce({
      discount: 10,
      validUpto: new Date(0),
    } as never);
    await expect(service.getDiscountPercentage("OLD", 3)).resolves.toBe(0);
  });

  it("calculates discounts, taxes and delivery charge with rounding", () => {
    expect(service.calculateAmounts(1001, 10)).toEqual({
      discount: 100,
      deliveryCharges: 100,
      taxes: 162,
      total: 1163,
    });
  });

  it("returns idempotent records early and recovers unique key races", async () => {
    const response = { _id: "saved" };
    repository.findIdempotentResponse
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(response);
    repository.findOrderByIdempotencyKey
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    repository.createOrderWithIdempotency.mockRejectedValueOnce(
      new Error("duplicate"),
    );
    await expect(
      service.createIdempotentOrder("key", {} as never),
    ).resolves.toEqual([response]);
    repository.findIdempotentResponse
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    repository.findOrderByIdempotencyKey.mockResolvedValueOnce(response);
    await expect(
      service.createIdempotentOrder("key", {} as never),
    ).resolves.toEqual([response]);
  });

  it("prices cached products and toppings and rejects unavailable product options", async () => {
    const product = {
      productId: "p1",
      priceConfiguration: new Map([
        [
          "Size",
          { priceType: "base", availableOptions: new Map([["M", 500]]) },
        ],
      ]),
    };
    const topping = { toppingId: "t1", price: 25, tenantId: "8" };
    jest.spyOn(productCacheModel, "find").mockResolvedValue([product] as never);
    jest.spyOn(toppingCacheModel, "find").mockResolvedValue([topping] as never);
    const cart = [
      {
        _id: "p1",
        qty: 2,
        chosenConfiguration: {
          priceConfiguration: { Size: "M" },
          selectedToppings: [{ _id: "t1" }],
        },
      },
    ] as never;
    await expect(service.calculateTotal(cart)).resolves.toBe(1050);
    const invalid = [
      {
        _id: "p1",
        qty: 1,
        chosenConfiguration: {
          priceConfiguration: { Size: "XL" },
          selectedToppings: [],
        },
      },
    ] as never;
    await expect(service.calculateTotal(invalid)).rejects.toMatchObject({
      status: 400,
    });
    jest
      .spyOn(toppingCacheModel, "find")
      .mockImplementation(() => Promise.resolve([]) as never);
    const missingTopping = [
      {
        _id: "p1",
        qty: 1,
        chosenConfiguration: {
          priceConfiguration: { Size: "M" },
          selectedToppings: [{ _id: "t2" }],
        },
      },
    ] as never;
    await expect(service.calculateTotal(missingTopping)).rejects.toMatchObject({
      status: 503,
    });
  });

  it("rejects failed catalog requests, invalid payloads, wrong IDs and failed cache publication", async () => {
    jest.spyOn(productCacheModel, "find").mockResolvedValue([] as never);
    const cart = [
      {
        _id: "p1",
        qty: 1,
        chosenConfiguration: { priceConfiguration: {}, selectedToppings: [] },
      },
    ] as never;
    jest
      .spyOn(globalThis, "fetch")
      .mockReset()
      .mockRejectedValueOnce(new Error("offline"));
    await expect(service.calculateTotal(cart)).rejects.toMatchObject({
      status: 503,
    });
    jest
      .spyOn(globalThis, "fetch")
      .mockReset()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ nope: true }),
      } as Response);
    await expect(service.calculateTotal(cart)).rejects.toMatchObject({
      status: 503,
    });
    jest
      .spyOn(globalThis, "fetch")
      .mockReset()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: "other", priceConfiguration: {} }),
      } as Response);
    await expect(service.calculateTotal(cart)).rejects.toMatchObject({
      status: 503,
    });
    jest
      .spyOn(broker, "sendMessage")
      .mockRejectedValueOnce(new Error("broker down") as never);
    jest
      .spyOn(globalThis, "fetch")
      .mockReset()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          id: "p1",
          priceConfiguration: {
            Size: { priceType: "base", availableOptions: { M: 500 } },
          },
        }),
      } as Response);
    await expect(service.calculateTotal(cart)).rejects.toMatchObject({
      status: 503,
      message: "Unable to publish pricing update for p1",
    });
  });
});
