import type { Request, Response } from "express";
import express from "express";
import { globalErrorHandler } from "./common/middleware/globalErrorHandler.js";
import cookieParser from "cookie-parser";

const app = express();
app.use(cookieParser());
app.use(express.json());

app.get("/health", (req: Request, res: Response) => {
  res.status(200).json({ message: "Hello from order service service!" });
});

app.use(globalErrorHandler);

export default app;
