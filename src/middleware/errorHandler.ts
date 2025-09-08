import { Request, Response, NextFunction } from "express";

export const errorHandler = (
  error: any,
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  console.error("Error:", error);

  // MySQL errors
  if (error.code === "ER_DUP_ENTRY") {
    res.status(409).json({
      success: false,
      message: "Duplicate entry detected",
      error: "Resource already exists",
    });
    return;
  }

  if (error.code === "ER_NO_REFERENCED_ROW_2") {
    res.status(400).json({
      success: false,
      message: "Referenced resource not found",
      error: "Invalid reference",
    });
    return;
  }

  // JWT errors
  if (error.name === "JsonWebTokenError") {
    res.status(403).json({
      success: false,
      message: "Invalid token",
      error: "Authentication failed",
    });
    return;
  }

  if (error.name === "TokenExpiredError") {
    res.status(403).json({
      success: false,
      message: "Token expired",
      error: "Please login again",
    });
    return;
  }

  // Validation errors
  if (error.isJoi) {
    res.status(400).json({
      success: false,
      message: "Validation error",
      error: error.details.map((detail: any) => detail.message).join(", "),
    });
    return;
  }

  // Default error
  res.status(error.status || 500).json({
    success: false,
    message: error.message || "Internal server error",
    error:
      process.env.NODE_ENV === "development"
        ? error.stack
        : "Something went wrong",
  });
};

export const notFoundHandler = (req: Request, res: Response): void => {
  res.status(404).json({
    success: false,
    message: "Endpoint not found",
    error: `Cannot ${req.method} ${req.path}`,
  });
};
