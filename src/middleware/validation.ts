import Joi from "joi";
import { Request, Response, NextFunction } from "express";

// User validation schemas
export const registerSchema = Joi.object({
  name: Joi.string().min(2).max(100).required(),
  email: Joi.string().email().required(),
  password: Joi.string().min(6).required(),
  role: Joi.string().valid("nurse", "head_nurse").required(),
});

export const loginSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().required(),
});

// Shift validation schemas
export const createShiftSchema = Joi.object({
  date: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required(),
  start_time: Joi.string()
    .pattern(/^\d{2}:\d{2}:\d{2}$/)
    .required(),
  end_time: Joi.string()
    .pattern(/^\d{2}:\d{2}:\d{2}$/)
    .required(),
  shift_name: Joi.string().max(50).optional(),
});

export const createShiftAssignmentSchema = Joi.object({
  user_id: Joi.number().integer().positive().required(),
  shift_id: Joi.number().integer().positive().required(),
});

// Leave request validation schemas
export const createLeaveRequestSchema = Joi.object({
  shift_assignment_id: Joi.number().integer().positive().required(),
  reason: Joi.string().min(10).max(500).required(),
});

export const updateLeaveRequestSchema = Joi.object({
  status: Joi.string().valid("approved", "rejected").required(),
});

// Validation middleware factory
export const validate = (schema: Joi.ObjectSchema) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const { error } = schema.validate(req.body);

    if (error) {
      res.status(400).json({
        success: false,
        message: "Validation error",
        error: error.details.map((detail) => detail.message).join(", "),
      });
      return;
    }

    next();
  };
};
