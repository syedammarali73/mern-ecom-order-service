import express from 'express';
import authenticate from '../common/middleware/authenticate.js';
import { asyncWrapper } from '../utils.js';
import { OrderController } from './orderController.js';
import orderValidation from './orderValidation.js';
import logger from '../config/logger.js';
import { createMessageBroker } from '../common/factories/brokerFactory.js';
import { OrderService } from './orderService.js';

const router = express.Router();

const messageBroker = createMessageBroker();

const orderService = new OrderService(logger, messageBroker);
const orderController = new OrderController(logger, orderService);

router.post('/', authenticate, orderValidation, asyncWrapper(orderController.create))

export default router;
