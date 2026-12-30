import { jest } from "@jest/globals";
import mongoose from "mongoose";
import config from "config";
import { KafkaBroker } from "../../src/config/kafka.js";
import connectDB from "../../src/config/db.js";
import logger from "../../src/config/logger.js";
import productCacheModel from "../../src/productCache/productCacheModel.js";
import toppingCacheModel from "../../src/toppingCache/toppingCacheModel.js";

describe("configuration integrations", () => {
  afterEach(() => jest.restoreAllMocks());

  it("connects to Mongo and logs connection and error events", async () => {
    jest.spyOn(mongoose, "connect").mockResolvedValue(mongoose as never);
    const info = jest.spyOn(logger, "info").mockImplementation(() => logger);
    const error = jest.spyOn(logger, "error").mockImplementation(() => logger);
    await connectDB();
    mongoose.connection.emit("connected");
    mongoose.connection.emit("error", new Error("connection issue"));
    expect(info).toHaveBeenCalledWith("Connected to database successfully");
    expect(error).toHaveBeenCalledWith(
      "Error in connecting to database.",
      expect.any(Error),
    );
  });

  it("logs and exits when the database connection fails", async () => {
    jest.spyOn(mongoose, "connect").mockRejectedValue(new Error("offline"));
    const error = jest.spyOn(logger, "error").mockImplementation(() => logger);
    const exit = jest.spyOn(process, "exit").mockImplementation((() => {
      throw new Error("process exit");
    }) as never);
    await expect(connectDB()).rejects.toThrow("process exit");
    expect(error).toHaveBeenCalledWith(
      "Error in connecting to database.",
      expect.any(Error),
    );
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("connects, disconnects, publishes keyed or unkeyed messages, and consumes topics", async () => {
    const broker = new KafkaBroker("test-service", ["localhost:9092"]);
    const connectConsumer = jest.fn(async () => {});
    const disconnectConsumer = jest.fn(async () => {});
    const connectProducer = jest.fn(async () => {});
    const disconnectProducer = jest.fn(async () => {});
    const send = jest.fn(async () => {});
    let messageHandler:
      | ((payload: {
          topic: string;
          partition: number;
          message: { value: { toString(): string } | null };
        }) => Promise<void>)
      | undefined;
    const subscribe = jest.fn(async () => {});
    const run = jest.fn(
      async (options: { eachMessage: typeof messageHandler }) => {
        messageHandler = options.eachMessage;
      },
    );
    (broker as unknown as { consumer: unknown }).consumer = {
      connect: connectConsumer,
      disconnect: disconnectConsumer,
      subscribe,
      run,
    };
    (broker as unknown as { producer: unknown }).producer = {
      connect: connectProducer,
      disconnect: disconnectProducer,
      send,
    };

    await broker.connectConsumer();
    await broker.disconnectConsumer();
    await broker.connectProducer();
    await broker.disconnectProducer();
    await broker.sendMessage("orders", "body");
    await broker.sendMessage("orders", "body", "key-1");
    expect(send).toHaveBeenNthCalledWith(1, {
      topic: "orders",
      messages: [{ value: "body" }],
    });
    expect(send).toHaveBeenNthCalledWith(2, {
      topic: "orders",
      messages: [{ value: "body", key: "key-1" }],
    });

    const productUpdate = jest
      .spyOn(productCacheModel, "updateOne")
      .mockResolvedValue({} as never);
    const toppingUpdate = jest
      .spyOn(toppingCacheModel, "updateOne")
      .mockResolvedValue({} as never);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    await broker.consumeMessage(["product", "topping"]);
    expect(subscribe).toHaveBeenCalledWith({
      topics: ["product", "topping"],
      fromBeginning: false,
    });
    await messageHandler!({
      topic: "product",
      partition: 0,
      message: { value: null },
    });
    await messageHandler!({
      topic: "topping",
      partition: 0,
      message: { value: null },
    });
    await messageHandler!({
      topic: "product",
      partition: 1,
      message: {
        value: {
          toString: () =>
            JSON.stringify({
              id: "p1",
              priceConfiguration: {
                Size: { priceType: "base", availableOptions: { M: 500 } },
              },
            }),
        },
      },
    });
    await messageHandler!({
      topic: "topping",
      partition: 1,
      message: {
        value: {
          toString: () =>
            JSON.stringify({
              id: "t1",
              price: 20,
              tenantId: "7",
              name: "Olive",
            }),
        },
      },
    });
    await messageHandler!({
      topic: "other",
      partition: 2,
      message: { value: null },
    });
    await messageHandler!({
      topic: "other",
      partition: 3,
      message: { value: { toString: () => "ignored" } },
    });
    expect(productUpdate).toHaveBeenCalled();
    expect(toppingUpdate).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith("Doing nothing...");
    expect(log).toHaveBeenCalledWith({
      value: "ignored",
      topic: "other",
      partition: 3,
    });
  });

  it("uses production Kafka security configuration when NODE_ENV is production", () => {
    const original = process.env.NODE_ENV;
    jest.spyOn(config, "get").mockReturnValue("test-secret" as never);
    process.env.NODE_ENV = "production";
    try {
      expect(
        () => new KafkaBroker("prod-service", ["localhost:9092"]),
      ).not.toThrow();
    } finally {
      if (original === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = original;
    }
  });
});
