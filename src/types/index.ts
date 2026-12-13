import type { Request } from "express";

export type AuthCookie = {
  accessToken: string;
};

export interface AuthRequest extends Request {
  auth: {
    sub: string;
    role: string;
    id?: string;
    tenant: string;
    firstName: string;
    lastName: string;
    email: string;
  };
}


export interface PriceConfiguration {
  priceType: "base" | "additional";
  availableOptions: {
    [key: string]: number;
  };
}

export interface CachedPriceConfiguration {
  priceType: "base" | "additional";
  availableOptions: Map<string, number>;
}

export interface ProductPricingCache {
  productId: string;
  priceConfiguration: Map<string, CachedPriceConfiguration>;
}

export interface ProductMessage {
  id: string;
  priceConfiguration: ProductPriceConfiguration;
}

export interface ToppingPricingCache {
  toppingId: string;
  price: number;
  tenantId: string;
}

export interface ToppingMessage {
  id: string;
  price: number;
  tenantId: string;
}

export interface ProductPriceConfiguration {
  [key: string]: {
    priceType: "base" | "additional";
    availableOptions: {
      [key: string]: number;
    };
  };
}

export interface CartItem {
  _id: string;
  qty: number;
  chosenConfiguration: {
    priceConfiguration: Record<string, string>;
    selectedToppings: Array<{ _id: string }>;
  };
}

