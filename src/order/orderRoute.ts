import express from 'express';
import authenticate from '../common/middleware/authenticate.js';
import { asyncWrapper } from '../utils.js';
import { OrderController } from './orderController.js';
import orderValidation from './orderValidation.js';
import logger from '../config/logger.js';

const router = express.Router();

const orderController = new OrderController(logger);

router.post('/', authenticate, orderValidation, asyncWrapper(orderController.create))

export default router;
