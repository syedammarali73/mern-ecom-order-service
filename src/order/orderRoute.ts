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
import type { AuthRequest } from '../types/index.js';
import { CustomerService } from '../customer/customerService.js';
import { orderPaginationValidation } from './orderPaginationValidation.js';
import orderStatusValidation from './orderStatusValidation.js';

const router = express.Router();
const messageBroker = createMessageBroker();

const orderRepository = new MongooseOrderRepository();
const customerService = new CustomerService();
const orderService = new OrderService(logger, messageBroker, orderRepository, customerService);
const paymentGW = new StripeGateWay();

const orderController = new OrderController(logger, orderService, paymentGW, messageBroker, customerService);

router.post('/', authenticate, orderValidation, asyncWrapper((req, res, next) => orderController.create(req as AuthRequest, res, next)));
router.get('/', authenticate, asyncWrapper((req, res, next) => orderController.getAll(req as AuthRequest, res, next)));
router.get('/mine', authenticate, orderPaginationValidation, asyncWrapper((req, res, next) => orderController.getMine(req as AuthRequest, res, next)));
router.get('/:orderId', authenticate, asyncWrapper((req, res, next) => orderController.getSingle(req as AuthRequest, res, next)));
router.patch('/change-status/:orderId', authenticate, orderStatusValidation, asyncWrapper((req, res, next) => orderController.changeStatus(req as AuthRequest, res, next)));


export default router;
