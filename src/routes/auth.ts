import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pool from "../config/database";
import {
  validate,
  registerSchema,
  loginSchema,
} from "../middleware/validation";
import {
  User,
  UserCreateInput,
  LoginRequest,
  AuthResponse,
  APIResponse,
} from "../types";

const router = Router();

/**
 * POST /auth/register - สมัครผู้ใช้ใหม่
 */
router.post("/register", validate(registerSchema), async (req, res) => {
  try {
    const { name, email, password, role }: UserCreateInput = req.body;

    // Check if user already exists
    const [existingUsers] = await pool.execute(
      "SELECT id FROM users WHERE email = ?",
      [email]
    );

    if ((existingUsers as any[]).length > 0) {
      return res.status(409).json({
        success: false,
        message: "User already exists",
        error: "Email is already registered",
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user
    const [result] = await pool.execute(
      "INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)",
      [name, email, hashedPassword, role]
    );

    const userId = (result as any).insertId;

    // Get created user
    const [users] = await pool.execute(
      "SELECT id, name, email, role, created_at, updated_at FROM users WHERE id = ?",
      [userId]
    );

    const user = (users as User[])[0];

    // Generate JWT token
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      process.env.JWT_SECRET!,
      { expiresIn: process.env.JWT_EXPIRES_IN || "24h" }
    );

    const response: APIResponse<AuthResponse> = {
      success: true,
      message: "User registered successfully",
      data: {
        token,
        user,
      },
    };

    res.status(201).json(response);
  } catch (error) {
    console.error("Register error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to register user",
      error: "Internal server error",
    });
  }
});

/**
 * POST /auth/login - เข้าสู่ระบบ
 */
router.post("/login", validate(loginSchema), async (req, res) => {
  try {
    const { email, password }: LoginRequest = req.body;

    // Find user
    const [users] = await pool.execute(
      "SELECT id, name, email, password, role, created_at, updated_at FROM users WHERE email = ?",
      [email]
    );

    if ((users as User[]).length === 0) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
        error: "Email or password is incorrect",
      });
    }

    const user = (users as User[])[0];

    // Verify password
    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
        error: "Email or password is incorrect",
      });
    }

    // Generate JWT token
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      process.env.JWT_SECRET!,
      { expiresIn: process.env.JWT_EXPIRES_IN || "24h" }
    );

    // Remove password before sending
    const { password: _, ...userWithoutPassword } = user;

    const response: APIResponse<AuthResponse> = {
      success: true,
      message: "Login successful",
      data: {
        token,
        user: userWithoutPassword,
      },
    };

    res.json(response);
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to login",
      error: "Internal server error",
    });
  }
});

/**
 * GET /auth/me - ข้อมูลผู้ใช้ปัจจุบัน
 */
router.get("/me", async (req, res) => {
  try {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];

    if (!token) {
      return res
        .status(401)
        .json({ success: false, message: "Access token required" });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as any;

    const [users] = await pool.execute(
      "SELECT id, name, email, role, created_at, updated_at FROM users WHERE id = ?",
      [decoded.id]
    );

    if ((users as User[]).length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    res.json({
      success: true,
      message: "User data retrieved successfully",
      data: (users as User[])[0],
    });
  } catch (error) {
    console.error("Get user error:", error);
    res
      .status(403)
      .json({ success: false, message: "Invalid or expired token" });
  }
});

/**
 * POST /auth/refresh - รีเฟรช JWT token
 */
router.post("/refresh", async (req, res) => {
  try {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];

    if (!token)
      return res
        .status(401)
        .json({ success: false, message: "Access token required" });

    let decoded: any;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET!);
    } catch (error: any) {
      if (error.name === "TokenExpiredError") {
        decoded = jwt.decode(token);
      } else {
        return res
          .status(403)
          .json({ success: false, message: "Invalid token" });
      }
    }

    const [users] = await pool.execute(
      "SELECT id, name, email, role FROM users WHERE id = ?",
      [decoded.id]
    );

    if ((users as User[]).length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    const user = (users as User[])[0];

    const newToken = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      process.env.JWT_SECRET!,
      { expiresIn: process.env.JWT_EXPIRES_IN || "24h" }
    );

    const response: APIResponse<AuthResponse> = {
      success: true,
      message: "Token refreshed successfully",
      data: { token: newToken, user },
    };

    res.json(response);
  } catch (error) {
    console.error("Refresh token error:", error);
    res
      .status(500)
      .json({
        success: false,
        message: "Failed to refresh token",
        error: "Internal server error",
      });
  }
});

/**
 * POST /auth/logout - ออกจากระบบ
 */
router.post("/logout", async (_req, res) => {
  res.json({ success: true, message: "Logged out successfully", data: null });
});

/**
 * POST /auth/change-password - เปลี่ยนรหัสผ่าน
 */
router.post("/change-password", async (req, res) => {
  try {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];
    if (!token)
      return res
        .status(401)
        .json({ success: false, message: "Access token required" });

    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as any;
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Current password and new password are required",
        });
    }
    if (newPassword.length < 6) {
      return res
        .status(400)
        .json({
          success: false,
          message: "New password must be at least 6 characters long",
        });
    }

    const [users] = await pool.execute(
      "SELECT id, password FROM users WHERE id = ?",
      [decoded.id]
    );
    if ((users as User[]).length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    const user = (users as any)[0];
    const isValidPassword = await bcrypt.compare(
      currentPassword,
      user.password
    );
    if (!isValidPassword) {
      return res
        .status(401)
        .json({ success: false, message: "Current password is incorrect" });
    }

    const hashedNewPassword = await bcrypt.hash(newPassword, 10);
    await pool.execute(
      "UPDATE users SET password = ?, updated_at = NOW() WHERE id = ?",
      [hashedNewPassword, decoded.id]
    );

    res.json({
      success: true,
      message: "Password changed successfully",
      data: null,
    });
  } catch (error) {
    console.error("Change password error:", error);
    res
      .status(500)
      .json({
        success: false,
        message: "Failed to change password",
        error: "Internal server error",
      });
  }
});

/**
 * GET /auth/users - ดูรายชื่อผู้ใช้ทั้งหมด (head_nurse เท่านั้น)
 */
router.get("/users", async (req, res) => {
  try {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];
    if (!token)
      return res
        .status(401)
        .json({ success: false, message: "Access token required" });

    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as any;
    if (decoded.role !== "head_nurse") {
      return res
        .status(403)
        .json({ success: false, message: "Head nurse privileges required" });
    }

    const { role, page = "1", limit = "10" } = req.query;
    let query =
      "SELECT id, name, email, role, created_at, updated_at FROM users";
    const params: any[] = [];

    if (role && ["nurse", "head_nurse"].includes(role as string)) {
      query += " WHERE role = ?";
      params.push(role as string);
    }

    query += " ORDER BY created_at DESC";

    const pageNum = parseInt(page as string);
    const limitNum = parseInt(limit as string);
    const offset = (pageNum - 1) * limitNum;

    query += " LIMIT ? OFFSET ?";
    params.push(limitNum, offset);

    const [users] = await pool.execute(query, params);

    let countQuery = "SELECT COUNT(*) as total FROM users";
    const countParams: any[] = [];
    if (role && ["nurse", "head_nurse"].includes(role as string)) {
      countQuery += " WHERE role = ?";
      countParams.push(role as string);
    }

    const [countResult] = await pool.execute(countQuery, countParams);
    const total = (countResult as any[])[0].total;

    res.json({
      success: true,
      message: "Users retrieved successfully",
      data: users,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (error) {
    console.error("Get users error:", error);
    res
      .status(500)
      .json({
        success: false,
        message: "Failed to retrieve users",
        error: "Internal server error",
      });
  }
});

/**
 * PUT /auth/users/:id - อัปเดตข้อมูลผู้ใช้ (head_nurse เท่านั้น)
 */
router.put("/users/:id", async (req, res) => {
  try {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];
    if (!token)
      return res
        .status(401)
        .json({ success: false, message: "Access token required" });

    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as any;
    if (decoded.role !== "head_nurse") {
      return res
        .status(403)
        .json({ success: false, message: "Head nurse privileges required" });
    }

    const userId = parseInt(req.params.id);
    const { name, email, role } = req.body;

    if (!name || !email || !role) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Name, email, and role are required",
        });
    }
    if (!["nurse", "head_nurse"].includes(role)) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Invalid role. Must be nurse or head_nurse",
        });
    }

    const [existingUsers] = await pool.execute(
      "SELECT id FROM users WHERE id = ?",
      [userId]
    );
    if ((existingUsers as any[]).length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    const [emailCheck] = await pool.execute(
      "SELECT id FROM users WHERE email = ? AND id != ?",
      [email, userId]
    );
    if ((emailCheck as any[]).length > 0) {
      return res
        .status(409)
        .json({
          success: false,
          message: "Email is already taken by another user",
        });
    }

    await pool.execute(
      "UPDATE users SET name = ?, email = ?, role = ?, updated_at = NOW() WHERE id = ?",
      [name, email, role, userId]
    );

    const [updatedUsers] = await pool.execute(
      "SELECT id, name, email, role, created_at, updated_at FROM users WHERE id = ?",
      [userId]
    );

    res.json({
      success: true,
      message: "User updated successfully",
      data: (updatedUsers as User[])[0],
    });
  } catch (error) {
    console.error("Update user error:", error);
    res
      .status(500)
      .json({
        success: false,
        message: "Failed to update user",
        error: "Internal server error",
      });
  }
});

/**
 * DELETE /auth/users/:id - ลบผู้ใช้ (head_nurse เท่านั้น)
 */
router.delete("/users/:id", async (req, res) => {
  try {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];
    if (!token)
      return res
        .status(401)
        .json({ success: false, message: "Access token required" });

    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as any;
    if (decoded.role !== "head_nurse") {
      return res
        .status(403)
        .json({ success: false, message: "Head nurse privileges required" });
    }

    const userId = parseInt(req.params.id);

    if (userId === decoded.id) {
      return res
        .status(400)
        .json({ success: false, message: "Cannot delete your own account" });
    }

    const [existingUsers] = await pool.execute(
      "SELECT id FROM users WHERE id = ?",
      [userId]
    );
    if ((existingUsers as any[]).length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    const [activeAssignments] = await pool.execute(
      `
      SELECT COUNT(*) as count 
      FROM shift_assignments sa
      JOIN shifts s ON sa.shift_id = s.id
      WHERE sa.user_id = ? AND s.date >= CURDATE()
    `,
      [userId]
    );

    const activeCount = (activeAssignments as any[])[0].count;
    if (activeCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete user. They have ${activeCount} active shift assignment(s). Please reassign or remove their shifts first.`,
      });
    }

    await pool.execute("DELETE FROM users WHERE id = ?", [userId]);

    res.json({
      success: true,
      message: "User deleted successfully",
      data: null,
    });
  } catch (error) {
    console.error("Delete user error:", error);
    res
      .status(500)
      .json({
        success: false,
        message: "Failed to delete user",
        error: "Internal server error",
      });
  }
});

export default router;
