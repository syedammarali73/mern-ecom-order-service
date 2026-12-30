import app from "../../src/app.js";
import request from "supertest";
import createJWKSMock from "mock-jwks";
import customerModel from "../../src/customer/customerModel.js";
import mongoose from "mongoose";
import config from "config";

describe("PATCH /customers/addresses/:id", () => {
  let jwks: ReturnType<typeof createJWKSMock>;
  let customerToken: string;

  const authPayload = {
    sub: "101",
    id: "101",
    role: "CUSTOMER",
    tenantId: "1",
    firstName: "Syed Ammar",
    lastName: "Ali",
    email: "syed@example.com",
  };

  beforeAll(async () => {
    jwks = createJWKSMock("http://localhost:5501");
    await mongoose.connect(config.get<string>("database.url"));
  });

  beforeEach(() => {
    jwks.start();
    customerToken = jwks.token(authPayload);
  });

  afterEach(async () => {
    jwks.stop();
    await customerModel.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe("When authenticated", () => {
    it("should add an address to the customer and return the updated customer", async () => {
      const customer = await customerModel.create({
        userId: authPayload.sub,
        firstName: authPayload.firstName,
        lastName: authPayload.lastName,
        email: authPayload.email,
        addresses: [],
      });

      const response = await request(app)
        .patch(`/customers/addresses/${customer._id}`)
        .set("Cookie", [`accessToken=${customerToken}`])
        .send({ address: "123 Main Street, Springfield" });

      expect(response.status).toBe(200);
      expect(response.body._id).toBe(customer._id.toString());
      expect(response.body.addresses).toHaveLength(1);
      expect(response.body.addresses[0]).toMatchObject({
        text: "123 Main Street, Springfield",
        isDefault: false,
      });
      expect(response.body.addresses[0]._id).toEqual(expect.any(String));

      const updatedCustomer = await customerModel.findById(customer._id);
      expect(updatedCustomer?.addresses).toHaveLength(1);
      expect(updatedCustomer?.addresses[0]).toMatchObject({
        text: "123 Main Street, Springfield",
        isDefault: false,
      });
    });

    it("should append an address without replacing existing addresses", async () => {
      const customer = await customerModel.create({
        userId: authPayload.sub,
        firstName: authPayload.firstName,
        lastName: authPayload.lastName,
        email: authPayload.email,
        addresses: [{ text: "456 Oak Avenue", isDefault: true }],
      });

      const response = await request(app)
        .patch(`/customers/addresses/${customer._id}`)
        .set("Cookie", [`accessToken=${customerToken}`])
        .send({ address: "123 Main Street, Springfield" });

      expect(response.status).toBe(200);
      expect(response.body.addresses).toHaveLength(2);
      expect(response.body.addresses).toMatchObject([
        { text: "456 Oak Avenue", isDefault: true },
        { text: "123 Main Street, Springfield", isDefault: false },
      ]);
      expect(
        response.body.addresses.map((address: { _id: string }) => address._id),
      ).toEqual([expect.any(String), expect.any(String)]);
      expect(
        new Set(
          response.body.addresses.map(
            (address: { _id: string }) => address._id,
          ),
        ).size,
      ).toBe(2);
    });

    it("should not update a customer belonging to another user", async () => {
      const otherCustomer = await customerModel.create({
        userId: "202",
        firstName: "Another",
        lastName: "Customer",
        email: "another@example.com",
        addresses: [],
      });

      const response = await request(app)
        .patch(`/customers/addresses/${otherCustomer._id}`)
        .set("Cookie", [`accessToken=${customerToken}`])
        .send({ address: "123 Main Street, Springfield" });

      expect(response.status).toBe(200);
      expect(response.body).toBeNull();

      const unchangedCustomer = await customerModel.findById(otherCustomer._id);
      expect(unchangedCustomer?.addresses).toHaveLength(0);
    });
  });

  describe("DELETE /customers/:customerId/addresses/:addressId", () => {
    it("should delete only the requested address and preserve the customer and other addresses", async () => {
      const customer = await customerModel.create({
        userId: authPayload.sub,
        firstName: authPayload.firstName,
        lastName: authPayload.lastName,
        email: authPayload.email,
        addresses: [
          { text: "123 Main Street, Springfield", isDefault: false },
          { text: "456 Oak Avenue", isDefault: true },
        ],
      });
      const [addressToDelete, addressToKeep] = customer.addresses;

      const response = await request(app)
        .delete(`/customers/${customer._id}/addresses/${addressToDelete!._id}`)
        .set("Cookie", [`accessToken=${customerToken}`]);

      expect(response.status).toBe(200);
      expect(response.body._id).toBe(customer._id.toString());
      expect(response.body.addresses).toHaveLength(1);
      expect(response.body.addresses[0]).toMatchObject({
        _id: addressToKeep!._id.toString(),
        text: "456 Oak Avenue",
        isDefault: true,
      });

      const customerAfterDelete = await customerModel.findById(customer._id);
      expect(customerAfterDelete).not.toBeNull();
      expect(customerAfterDelete?.addresses).toHaveLength(1);
      expect(customerAfterDelete?.addresses[0]?._id.toString()).toBe(
        addressToKeep!._id.toString(),
      );
    });

    it("should preserve the customer when deleting its final address", async () => {
      const customer = await customerModel.create({
        userId: authPayload.sub,
        firstName: authPayload.firstName,
        lastName: authPayload.lastName,
        email: authPayload.email,
        addresses: [{ text: "123 Main Street, Springfield", isDefault: true }],
      });
      const addressId = customer!.addresses[0]!._id;

      const response = await request(app)
        .delete(`/customers/${customer._id}/addresses/${addressId}`)
        .set("Cookie", [`accessToken=${customerToken}`]);

      expect(response.status).toBe(200);
      expect(response.body._id).toBe(customer._id.toString());
      expect(response.body.addresses).toEqual([]);

      const customerAfterDelete = await customerModel.findById(customer._id);
      expect(customerAfterDelete).not.toBeNull();
      expect(customerAfterDelete?.addresses).toHaveLength(0);
    });

    it("should not delete an address belonging to another user", async () => {
      const otherCustomer = await customerModel.create({
        userId: "202",
        firstName: "Another",
        lastName: "Customer",
        email: "another@example.com",
        addresses: [{ text: "456 Oak Avenue", isDefault: true }],
      });
      const addressId = otherCustomer!.addresses[0]!._id;

      const response = await request(app)
        .delete(`/customers/${otherCustomer._id}/addresses/${addressId}`)
        .set("Cookie", [`accessToken=${customerToken}`]);

      expect(response.status).toBe(404);
      const unchangedCustomer = await customerModel.findById(otherCustomer._id);
      expect(unchangedCustomer).not.toBeNull();
      expect(unchangedCustomer?.addresses).toHaveLength(1);
      expect(unchangedCustomer?.addresses[0]?.text).toBe("456 Oak Avenue");
    });

    it("should reject invalid customer and address IDs", async () => {
      const response = await request(app)
        .delete("/customers/not-a-customer-id/addresses/not-an-address-id")
        .set("Cookie", [`accessToken=${customerToken}`]);

      expect(response.status).toBe(400);
    });

    it("should reject unauthenticated delete requests", async () => {
      const response = await request(app).delete(
        `/customers/${new mongoose.Types.ObjectId()}/addresses/${new mongoose.Types.ObjectId()}`,
      );

      expect(response.status).toBe(401);
    });
  });
  describe("When unauthenticated", () => {
    it("should return 401 if access token is missing", async () => {
      const customer = await customerModel.create({
        userId: authPayload.sub,
        firstName: authPayload.firstName,
        lastName: authPayload.lastName,
        email: authPayload.email,
        addresses: [],
      });

      const response = await request(app)
        .patch(`/customers/addresses/${customer._id}`)
        .send({ address: "123 Main Street, Springfield" });

      expect(response.status).toBe(401);
    });

    it("should return 401 if access token is invalid", async () => {
      const customer = await customerModel.create({
        userId: authPayload.sub,
        firstName: authPayload.firstName,
        lastName: authPayload.lastName,
        email: authPayload.email,
        addresses: [],
      });

      const response = await request(app)
        .patch(`/customers/addresses/${customer._id}`)
        .set("Cookie", ["accessToken=invalid-token"])
        .send({ address: "123 Main Street, Springfield" });

      expect(response.status).toBe(401);
    });
  });
});

describe("PATCH /customers/:customerId/addresses/:addressId", () => {
  let jwks: ReturnType<typeof createJWKSMock>;
  let token: string;
  const payload = {
    sub: "address-owner",
    role: "CUSTOMER",
    tenantId: "1",
    firstName: "Address",
    lastName: "Owner",
    email: "owner@example.com",
  };

  beforeAll(async () => {
    jwks = createJWKSMock("http://localhost:5501");
    await mongoose.connect(config.get<string>("database.url"));
  });
  beforeEach(() => {
    jwks.start();
    token = jwks.token(payload);
  });
  afterEach(async () => {
    jwks.stop();
    await customerModel.deleteMany({});
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("updates only the selected address for its owner", async () => {
    const customer = await customerModel.create({
      userId: payload.sub,
      firstName: payload.firstName,
      lastName: payload.lastName,
      email: payload.email,
      addresses: [
        { text: "Old address", isDefault: true },
        { text: "Keep this", isDefault: false },
      ],
    });
    const addressId = customer.addresses[0]!._id;
    const response = await request(app)
      .patch(`/customers/${customer._id}/addresses/${addressId}`)
      .set("Cookie", [`accessToken=${token}`])
      .send({ text: "New address" });
    expect(response.status).toBe(200);
    expect(
      response.body.addresses.map((address: { text: string }) => address.text),
    ).toEqual(["New address", "Keep this"]);
  });

  it("returns 404 for missing address and 400 for invalid body or identifiers", async () => {
    const customer = await customerModel.create({
      userId: payload.sub,
      firstName: payload.firstName,
      lastName: payload.lastName,
      email: payload.email,
      addresses: [],
    });
    const missing = await request(app)
      .patch(
        `/customers/${customer._id}/addresses/${new mongoose.Types.ObjectId()}`,
      )
      .set("Cookie", [`accessToken=${token}`])
      .send({ text: "New address" });
    expect(missing.status).toBe(404);
    const invalidBody = await request(app)
      .patch(
        `/customers/${customer._id}/addresses/${new mongoose.Types.ObjectId()}`,
      )
      .set("Cookie", [`accessToken=${token}`])
      .send({ text: "" });
    expect(invalidBody.status).toBe(400);
    const invalidIds = await request(app)
      .patch("/customers/bad/addresses/bad")
      .set("Cookie", [`accessToken=${token}`])
      .send({ text: "New address" });
    expect(invalidIds.status).toBe(400);
  });
});
