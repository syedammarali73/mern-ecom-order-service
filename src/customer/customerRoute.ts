import express from 'express';
import { asyncWrapper } from '../utils.js';
import { CustomerController } from './customerController.js';
import authenticate from '../common/middleware/authenticate.js';
import type { AuthRequest } from '../types/index.js';
import logger from '../config/logger.js';
import { CustomerService } from './customerService.js';

const router = express.Router();

// DI wiring
const customerService = new CustomerService();

const customer = new CustomerController(logger, customerService);

router.get('/', authenticate, asyncWrapper((req, res) => customer.getCustomer(req as AuthRequest, res)));

router.patch('/addresses/:customerId', authenticate, asyncWrapper((req, res) => customer.addresses(req as AuthRequest, res)));

export default router;