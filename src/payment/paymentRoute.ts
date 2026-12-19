import express from 'express';
import { asyncWrapper } from '../utils.js';
import { PaymentController } from './paymentController.js';
import { StripeGateWay } from './stripe.js';
import logger from '../config/logger.js';
import { createMessageBroker } from '../common/factories/brokerFactory.js';

const router = express.Router();

const paymentGateWay = new StripeGateWay();
const messageBroker = createMessageBroker();

const paymentController = new PaymentController(paymentGateWay, logger, messageBroker);

router.post('/webhook', asyncWrapper(paymentController.handleWebhook))

export default router;