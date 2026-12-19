import express from 'express';
import authenticate from '../common/middleware/authenticate.js';
import { asyncWrapper } from '../utils.js';
import { OrderController } from './orderController.js';
import orderValidation from './orderValidation.js';
import logger from '../config/logger.js';
import { createMessageBroker } from '../common/factories/brokerFactory.js';
import { OrderService } from './orderService.js';
import { MongooseOrderRepository } from './mongooseOrderRepository.js';
import { StripeGateWay } from '../payment/stripe.js';

const router = express.Router();
const messageBroker = createMessageBroker();

const orderRepository = new MongooseOrderRepository();
const orderService = new OrderService(logger, messageBroker, orderRepository);
const paymentGW = new StripeGateWay();

const orderController = new OrderController(logger, orderService, paymentGW, messageBroker);

router.post('/', authenticate, orderValidation, asyncWrapper(orderController.create));

export default router;
