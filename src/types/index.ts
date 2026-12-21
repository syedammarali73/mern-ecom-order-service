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
  name?: string;
  image?: string;
  categoryId?: string;
}

export interface ToppingMessage {
  id: string;
  price: number;
  tenantId: string;
  name?: string;
  image?: string;
  categoryId?: string;
}

export interface ProductPriceConfiguration {
  [key: string]: {
    priceType: "base" | "additional";
    availableOptions: {
      [key: string]: number;
    };
  };
}

export type Product = {
  _id: string;
  name: string;
  image: string;
  description: string;
  priceConfiguration: ProductPriceConfiguration;
};

export interface CartChosenConfiguration {
  priceConfiguration: Record<string, string>;
  selectedToppings: Array<{
    _id: string;
    name?: string;
    image?: string;
    price?: number;
    tenantId?: string;
    categoryId?: string;
  }>;
}

export interface CartItem extends Pick<Product, "_id" | "name" | "image" | "priceConfiguration"> {
  _id: string;
  tenantId: string;
  qty: number;
  chosenConfiguration: CartChosenConfiguration;
}

