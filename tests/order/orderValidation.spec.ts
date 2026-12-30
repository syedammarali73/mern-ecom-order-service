import { jest } from "@jest/globals";
import orderValidation from "../../src/order/orderValidation.js";

const goodItem = {
  _id: "64b000000000000000000001",
  name: " Pizza ",
  image: " pizza.png ",
  tenantId: " 42 ",
  qty: 2,
  priceConfiguration: {
    Size: { priceType: "base", availableOptions: { Medium: 500 } },
  },
  chosenConfiguration: {
    priceConfiguration: { Size: " Medium " },
    selectedToppings: [{ _id: "64b000000000000000000002" }],
  },
};
const goodBody = {
  cart: [goodItem],
  tenantId: "42",
  address: " Mumbai ",
  comment: " note ",
  paymentMode: "CARD",
  couponCode: " SAVE ",
};

describe("orderValidation", () => {
  const validate = (body: unknown) => {
    const req = { body } as never;
    const next = jest.fn();
    orderValidation(req, {} as never, next);
    return { req, next };
  };

  it("normalizes valid order fields and cart data", () => {
    const { req, next } = validate(structuredClone(goodBody));
    expect(next).toHaveBeenCalledWith();
    expect((req as { body: typeof goodBody }).body).toMatchObject({
      tenantId: 42,
      address: "Mumbai",
      comment: "note",
      paymentMode: "card",
      couponCode: "SAVE",
    });
    expect((req as { body: typeof goodBody }).body.cart[0]).toMatchObject({
      name: "Pizza",
      image: "pizza.png",
      tenantId: "42",
      chosenConfiguration: { priceConfiguration: { Size: " Medium " } },
    });
    const optionalFields = structuredClone(goodBody);
    delete (optionalFields as Partial<typeof goodBody>).comment;
    delete (optionalFields as Partial<typeof goodBody>).couponCode;
    const omitted = validate(optionalFields);
    expect(
      (omitted.req as { body: { comment: string; couponCode?: string } }).body,
    ).toMatchObject({ comment: "", couponCode: undefined });
  });

  it.each([
    [null, "Request body must be an object"],
    [{ ...goodBody, tenantId: 0 }, "tenantId must be a positive integer"],
    [{ ...goodBody, tenantId: "1.5" }, "tenantId must be a positive integer"],
    [
      { ...goodBody, tenantId: "9007199254740992" },
      "tenantId must be a positive integer",
    ],
    [{ ...goodBody, address: " " }, "Address is required"],
    [
      { ...goodBody, comment: 3 },
      "Comment must be a string of at most 500 characters",
    ],
    [
      { ...goodBody, comment: "x".repeat(501) },
      "Comment must be a string of at most 500 characters",
    ],
    [
      { ...goodBody, paymentMode: "crypto" },
      "Payment mode must be card or cash",
    ],
    [
      { ...goodBody, couponCode: " " },
      "Coupon code must be a non-empty string of at most 100 characters",
    ],
    [
      { ...goodBody, couponCode: "x".repeat(101) },
      "Coupon code must be a non-empty string of at most 100 characters",
    ],
    [{ ...goodBody, cart: [] }, "Cart must contain at least one item"],
    [{ ...goodBody, cart: [null] }, "Cart item 0 must include a product id"],
    [
      { ...goodBody, cart: [{ ...goodItem, _id: "invalid" }] },
      "Cart item 0 must include a product id",
    ],
    [
      { ...goodBody, cart: [{ ...goodItem, name: " " }] },
      "Cart item 0 must include a product name",
    ],
    [
      { ...goodBody, cart: [{ ...goodItem, image: " " }] },
      "Cart item 0 must include a product image",
    ],
    [
      { ...goodBody, cart: [{ ...goodItem, tenantId: " " }] },
      "Cart item 0 must include a tenant id",
    ],
    [
      { ...goodBody, cart: [{ ...goodItem, priceConfiguration: {} }] },
      "Cart item 0 must include product price configuration",
    ],
    [
      {
        ...goodBody,
        cart: [
          {
            ...goodItem,
            priceConfiguration: {
              Size: { priceType: "other", availableOptions: {} },
            },
          },
        ],
      },
      "Cart item 0 has invalid product price configuration",
    ],
    [
      {
        ...goodBody,
        cart: [
          {
            ...goodItem,
            priceConfiguration: {
              Size: { priceType: "base", availableOptions: { M: Infinity } },
            },
          },
        ],
      },
      "Cart item 0 has invalid product price configuration",
    ],
    [
      { ...goodBody, cart: [{ ...goodItem, qty: 0 }] },
      "Cart item 0 quantity must be a positive integer",
    ],
    [
      { ...goodBody, cart: [{ ...goodItem, qty: 1.2 }] },
      "Cart item 0 quantity must be a positive integer",
    ],
    [
      { ...goodBody, cart: [{ ...goodItem, chosenConfiguration: null }] },
      "Cart item 0 has an invalid configuration",
    ],
    [
      {
        ...goodBody,
        cart: [
          {
            ...goodItem,
            chosenConfiguration: {
              priceConfiguration: { Size: " " },
              selectedToppings: [],
            },
          },
        ],
      },
      "Cart item 0 has an invalid price selection",
    ],
    [
      {
        ...goodBody,
        cart: [
          {
            ...goodItem,
            chosenConfiguration: {
              priceConfiguration: { Size: "M" },
              selectedToppings: [{}],
            },
          },
        ],
      },
      "Cart item 0 topping 0 must include a topping id",
    ],
  ])("rejects invalid input with a useful error", (body, message) => {
    const { next } = validate(body);
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ status: 400, message }),
    );
  });
});
