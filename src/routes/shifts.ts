import { Router } from "express";
import pool from "../config/database";
import {
  authenticateToken,
  requireHeadNurse,
  requireNurse,
} from "../middleware/auth";
import {
  validate,
  createShiftSchema,
  createShiftAssignmentSchema,
} from "../middleware/validation";
import {
  Shift,
  ShiftCreateInput,
  ShiftAssignment,
  ShiftAssignmentCreateInput,
  ShiftAssignmentWithDetails,
  APIResponse,
} from "../types";

const router = Router();

// POST /shifts - สร้างเวรใหม่ (หัวหน้าพยาบาลเท่านั้น)
router.post(
  "/shifts",
  authenticateToken,
  requireHeadNurse,
  validate(createShiftSchema),
  async (req, res) => {
    try {
      const { date, start_time, end_time, shift_name }: ShiftCreateInput =
        req.body;

      // Check if shift already exists for the same date and time
      const [existingShifts] = await pool.execute(
        "SELECT id FROM shifts WHERE date = ? AND start_time = ? AND end_time = ?",
        [date, start_time, end_time]
      );

      if ((existingShifts as any[]).length > 0) {
        return res.status(409).json({
          success: false,
          message: "Shift already exists",
          error: "A shift with the same date and time already exists",
        });
      }

      // Create shift
      const [result] = await pool.execute(
        "INSERT INTO shifts (date, start_time, end_time, shift_name) VALUES (?, ?, ?, ?)",
        [date, start_time, end_time, shift_name]
      );

      const shiftId = (result as any).insertId;

      // Get created shift
      const [shifts] = await pool.execute("SELECT * FROM shifts WHERE id = ?", [
        shiftId,
      ]);

      const shift = (shifts as Shift[])[0];

      const response: APIResponse<Shift> = {
        success: true,
        message: "Shift created successfully",
        data: shift,
      };

      res.status(201).json(response);
    } catch (error) {
      console.error("Create shift error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to create shift",
        error: "Internal server error",
      });
    }
  }
);

// GET /shifts - ดูรายการเวรทั้งหมด (หัวหน้าพยาบาลเท่านั้น)
router.get("/shifts", authenticateToken, requireHeadNurse, async (req, res) => {
  try {
    const { date, page = "1", limit = "10" } = req.query;

    let query = "SELECT * FROM shifts";
    const params: any[] = [];

    if (date) {
      query += " WHERE date = ?";
      params.push(date as string);
    }

    query += " ORDER BY date DESC, start_time ASC";

    // Add pagination
    const pageNum = Math.max(parseInt(page as string) || 1, 1);
    const limitNum = Math.max(parseInt(limit as string) || 10, 1);
    const offset = (pageNum - 1) * limitNum;

    query += ` LIMIT ${limitNum} OFFSET ${offset}`;

    const [shifts] = await pool.execute(query, params);

    // Get total count for pagination
    let countQuery = "SELECT COUNT(*) as total FROM shifts";
    const countParams: any[] = [];

    if (date) {
      countQuery += " WHERE date = ?";
      countParams.push(date as string);
    }

    const [countResult] = await pool.execute(countQuery, countParams);
    const total = Number((countResult as any[])[0]?.total ?? 0);

    res.json({
      success: true,
      message: "Shifts retrieved successfully",
      data: shifts,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (error) {
    console.error("Get shifts error:", error);
    res.status(500).json({
      success: false,
      message: "Failed to retrieve shifts",
      error: "Internal server error",
    });
  }
});

// POST /shift-assignments - จัดเวรให้พยาบาล (หัวหน้าพยาบาลเท่านั้น)
router.post(
  "/shift-assignments",
  authenticateToken,
  requireHeadNurse,
  validate(createShiftAssignmentSchema),
  async (req, res) => {
    try {
      const { user_id, shift_id }: ShiftAssignmentCreateInput = req.body;
      const assigned_by = req.user!.id;

      // Check if user exists and is a nurse
      const [users] = await pool.execute(
        "SELECT id, role FROM users WHERE id = ?",
        [user_id]
      );

      if ((users as any[]).length === 0) {
        return res.status(404).json({
          success: false,
          message: "User not found",
        });
      }

      const user = (users as any[])[0];
      if (!["nurse", "head_nurse"].includes(user.role)) {
        return res.status(400).json({
          success: false,
          message: "Can only assign shifts to nurses",
        });
      }

      // Check if shift exists
      const [shifts] = await pool.execute(
        "SELECT id FROM shifts WHERE id = ?",
        [shift_id]
      );

      if ((shifts as any[]).length === 0) {
        return res.status(404).json({
          success: false,
          message: "Shift not found",
        });
      }

      // Check if assignment already exists
      const [existingAssignments] = await pool.execute(
        "SELECT id FROM shift_assignments WHERE user_id = ? AND shift_id = ?",
        [user_id, shift_id]
      );

      if ((existingAssignments as any[]).length > 0) {
        return res.status(409).json({
          success: false,
          message: "Assignment already exists",
          error: "This nurse is already assigned to this shift",
        });
      }

      // Create assignment
      const [result] = await pool.execute(
        "INSERT INTO shift_assignments (user_id, shift_id, assigned_by) VALUES (?, ?, ?)",
        [user_id, shift_id, assigned_by]
      );

      const assignmentId = (result as any).insertId;

      // Get created assignment with details
      const [assignments] = await pool.execute(
        `
      SELECT 
        sa.*,
        u.name as user_name,
        s.date as shift_date,
        s.start_time as shift_start_time,
        s.end_time as shift_end_time,
        s.shift_name,
        assigner.name as assigned_by_name
      FROM shift_assignments sa
      JOIN users u ON sa.user_id = u.id
      JOIN shifts s ON sa.shift_id = s.id
      JOIN users assigner ON sa.assigned_by = assigner.id
      WHERE sa.id = ?
    `,
        [assignmentId]
      );

      const assignment = (assignments as ShiftAssignmentWithDetails[])[0];

      const response: APIResponse<ShiftAssignmentWithDetails> = {
        success: true,
        message: "Shift assigned successfully",
        data: assignment,
      };

      res.status(201).json(response);
    } catch (error) {
      console.error("Create shift assignment error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to assign shift",
        error: "Internal server error",
      });
    }
  }
);

// GET /my-schedule - ดูตารางเวรตัวเอง (พยาบาลทุกคน)
router.get(
  "/my-schedule",
  authenticateToken,
  requireNurse,
  async (req, res) => {
    try {
      const userId = req.user!.id;
      const { date_from, date_to, page = "1", limit = "10" } = req.query;

      let query = `
      SELECT 
        sa.*,
        s.date as shift_date,
        s.start_time as shift_start_time,
        s.end_time as shift_end_time,
        s.shift_name,
        assigner.name as assigned_by_name
      FROM shift_assignments sa
      JOIN shifts s ON sa.shift_id = s.id
      JOIN users assigner ON sa.assigned_by = assigner.id
      WHERE sa.user_id = ?
    `;

      const params: any[] = [userId];

      // Add date filters if provided
      if (date_from) {
        query += " AND s.date >= ?";
        params.push(date_from as string);
      }

      if (date_to) {
        query += " AND s.date <= ?";
        params.push(date_to as string);
      }

      query += " ORDER BY s.date DESC, s.start_time ASC";

      // Add pagination
      const pageNum = Math.max(parseInt(page as string) || 1, 1);
      const limitNum = Math.max(parseInt(limit as string) || 10, 1);
      const offset = (pageNum - 1) * limitNum;

      query += ` LIMIT ${limitNum} OFFSET ${offset}`;

      const [assignments] = await pool.execute(query, params);

      // Get total count
      let countQuery = `
      SELECT COUNT(*) as total 
      FROM shift_assignments sa
      JOIN shifts s ON sa.shift_id = s.id
      WHERE sa.user_id = ?
    `;
      const countParams = [userId];

      if (date_from) {
        countQuery += " AND s.date >= ?";
        countParams.push(date_from as string);
      }

      if (date_to) {
        countQuery += " AND s.date <= ?";
        countParams.push(date_to as string);
      }

      const [countResult] = await pool.execute(countQuery, countParams);
      const total = Number((countResult as any[])[0]?.total ?? 0);

      res.json({
        success: true,
        message: "Schedule retrieved successfully",
        data: assignments,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum),
        },
      });
    } catch (error) {
      console.error("Get my schedule error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to retrieve schedule",
        error: "Internal server error",
      });
    }
  }
);

// GET /shift-assignments - ดูการจัดเวรทั้งหมด (หัวหน้าพยาบาลเท่านั้น)
router.get(
  "/shift-assignments",
  authenticateToken,
  requireHeadNurse,
  async (req, res) => {
    try {
      const { date, user_id, page = "1", limit = "10" } = req.query;

      let query = `
      SELECT 
        sa.*,
        u.name as user_name,
        s.date as shift_date,
        s.start_time as shift_start_time,
        s.end_time as shift_end_time,
        s.shift_name,
        assigner.name as assigned_by_name
      FROM shift_assignments sa
      JOIN users u ON sa.user_id = u.id
      JOIN shifts s ON sa.shift_id = s.id
      JOIN users assigner ON sa.assigned_by = assigner.id
      WHERE 1=1
    `;

      const params: any[] = [];

      if (date) {
        query += " AND s.date = ?";
        params.push(date as string);
      }

      if (user_id) {
        query += " AND sa.user_id = ?";
        params.push(Number(user_id));
      }

      query += " ORDER BY s.date DESC, s.start_time ASC";

      // Add pagination
      const pageNum = Math.max(parseInt(page as string) || 1, 1);
      const limitNum = Math.max(parseInt(limit as string) || 10, 1);
      const offset = (pageNum - 1) * limitNum;

      query += ` LIMIT ${limitNum} OFFSET ${offset}`;

      const [assignments] = await pool.execute(query, params);

      // Get total count
      let countQuery = `
      SELECT COUNT(*) as total 
      FROM shift_assignments sa
      JOIN shifts s ON sa.shift_id = s.id
      WHERE 1=1
    `;
      const countParams: any[] = [];

      if (date) {
        countQuery += " AND s.date = ?";
        countParams.push(date as string);
      }

      if (user_id) {
        countQuery += " AND sa.user_id = ?";
        countParams.push(Number(user_id));
      }

      const [countResult] = await pool.execute(countQuery, countParams);
      const total = Number((countResult as any[])[0]?.total ?? 0);

      res.json({
        success: true,
        message: "Shift assignments retrieved successfully",
        data: assignments,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum),
        },
      });
    } catch (error) {
      console.error("Get shift assignments error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to retrieve shift assignments",
        error: "Internal server error",
      });
    }
  }
);

export default router;
