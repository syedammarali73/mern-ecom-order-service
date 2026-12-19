import express from 'express';
import { asyncWrapper } from '../utils.js';
import { PaymentController } from './paymentController.js';
import { StripeGateWay } from './stripe.js';
import logger from '../config/logger.js';

const router = express.Router();

const paymentGateWay = new StripeGateWay();
const paymentController = new PaymentController(paymentGateWay, logger);

router.post('/webhook', asyncWrapper(paymentController.handleWebhook))

export default router;