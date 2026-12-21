import type { Request, Response } from "express";
import express from "express";
import { globalErrorHandler } from "./common/middleware/globalErrorHandler.js";
import cookieParser from "cookie-parser";
import customerRouter from './customer/customerRoute.js';
import couponRouter from './coupon/couponRoute.js';
import orderRouter from './order/orderRoute.js';
import paymentRouter from './payment/paymentRoute.js';
import cors from 'cors';
import config from 'config'

const app = express();

app.disable('x-powered-by');
const allowedOrigins = config.get<string[]>('server.url_origin');

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  }),
);

app.use(cookieParser());
app.use(express.json());

app.get("/health", (req: Request, res: Response) => {
  res.status(200).json({ message: "Hello from order service service!" });
});

app.use('/customers', customerRouter);
app.use("/coupons", couponRouter);
app.use("/orders", orderRouter);
app.use("/payments", paymentRouter);

app.use(globalErrorHandler);

export default app;
