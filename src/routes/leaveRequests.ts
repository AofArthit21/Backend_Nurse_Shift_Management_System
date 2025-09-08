import { Router } from "express";
import pool from "../config/database";
import {
  authenticateToken,
  requireHeadNurse,
  requireNurse,
} from "../middleware/auth";
import {
  validate,
  createLeaveRequestSchema,
  updateLeaveRequestSchema,
} from "../middleware/validation";
import {
  LeaveRequest,
  LeaveRequestCreateInput,
  LeaveRequestWithDetails,
  LeaveRequestUpdateInput,
  APIResponse,
} from "../types";

const router = Router();

// POST /leave-requests - ขออนุมัติลา (พยาบาล)
router.post(
  "/leave-requests",
  authenticateToken,
  requireNurse,
  validate(createLeaveRequestSchema),
  async (req, res) => {
    try {
      const { shift_assignment_id, reason }: LeaveRequestCreateInput = req.body;
      const userId = req.user!.id;

      // Check if shift assignment exists and belongs to the requesting user
      const [assignments] = await pool.execute(
        `
      SELECT sa.*, s.date, s.start_time, s.end_time 
      FROM shift_assignments sa
      JOIN shifts s ON sa.shift_id = s.id
      WHERE sa.id = ? AND sa.user_id = ?
    `,
        [shift_assignment_id, userId]
      );

      if ((assignments as any[]).length === 0) {
        return res.status(404).json({
          success: false,
          message: "Shift assignment not found or access denied",
        });
      }

      const assignment = (assignments as any[])[0];

      // Check if shift is in the past
      const shiftDate = new Date(assignment.date);
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      if (shiftDate < today) {
        return res.status(400).json({
          success: false,
          message: "Cannot request leave for past shifts",
        });
      }

      // Check if leave request already exists for this assignment
      const [existingRequests] = await pool.execute(
        "SELECT id FROM leave_requests WHERE shift_assignment_id = ?",
        [shift_assignment_id]
      );

      if ((existingRequests as any[]).length > 0) {
        return res.status(409).json({
          success: false,
          message: "Leave request already exists for this shift",
        });
      }

      // Create leave request
      const [result] = await pool.execute(
        "INSERT INTO leave_requests (shift_assignment_id, reason, status) VALUES (?, ?, ?)",
        [shift_assignment_id, reason, "pending"]
      );

      const requestId = (result as any).insertId;

      // Get created leave request with details
      const [requests] = await pool.execute(
        `
      SELECT 
        lr.*,
        u.name as user_name,
        s.date as shift_date,
        s.start_time as shift_start_time,
        s.end_time as shift_end_time,
        s.shift_name
      FROM leave_requests lr
      JOIN shift_assignments sa ON lr.shift_assignment_id = sa.id
      JOIN users u ON sa.user_id = u.id
      JOIN shifts s ON sa.shift_id = s.id
      WHERE lr.id = ?
    `,
        [requestId]
      );

      const leaveRequest = (requests as LeaveRequestWithDetails[])[0];

      const response: APIResponse<LeaveRequestWithDetails> = {
        success: true,
        message: "Leave request submitted successfully",
        data: leaveRequest,
      };

      res.status(201).json(response);
    } catch (error) {
      console.error("Create leave request error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to submit leave request",
        error: "Internal server error",
      });
    }
  }
);

// GET /leave-requests - ดูคำขอลาทั้งหมด (หัวหน้าพยาบาล) หรือคำขอลาตัวเอง (พยาบาล)
router.get(
  "/leave-requests",
  authenticateToken,
  requireNurse,
  async (req, res) => {
    try {
      const userId = req.user!.id;
      const userRole = req.user!.role;
      const { status, date, page = "1", limit = "10" } = req.query;

      let query = `
      SELECT 
        lr.*,
        u.name as user_name,
        s.date as shift_date,
        s.start_time as shift_start_time,
        s.end_time as shift_end_time,
        s.shift_name,
        approver.name as approved_by_name
      FROM leave_requests lr
      JOIN shift_assignments sa ON lr.shift_assignment_id = sa.id
      JOIN users u ON sa.user_id = u.id
      JOIN shifts s ON sa.shift_id = s.id
      LEFT JOIN users approver ON lr.approved_by = approver.id
    `;

      const params: any[] = [];

      // If regular nurse, only show their own requests
      if (userRole === "nurse") {
        query += " WHERE sa.user_id = ?";
        params.push(userId);
      } else {
        // Head nurse can see all requests
        query += " WHERE 1=1";
      }

      // Add filters
      if (
        status &&
        ["pending", "approved", "rejected"].includes(status as string)
      ) {
        query += " AND lr.status = ?";
        params.push(status as string);
      }

      if (date) {
        query += " AND s.date = ?";
        params.push(date as string);
      }

      query += " ORDER BY lr.created_at DESC";

      // Add pagination
      const pageNum = Math.max(1, Number(page) || 1);
      const limitNum = Math.max(1, Number(limit) || 10);
      const offset = (pageNum - 1) * limitNum;

      // ✅ แบบใหม่
      query += ` LIMIT ${limitNum} OFFSET ${offset}`;

      const [requests] = await pool.execute(query, params);

      // Get total count
      let countQuery = `
      SELECT COUNT(*) as total 
      FROM leave_requests lr
      JOIN shift_assignments sa ON lr.shift_assignment_id = sa.id
      JOIN shifts s ON sa.shift_id = s.id
    `;
      let countParams: any[] = [];

      if (userRole === "nurse") {
        countQuery += " WHERE sa.user_id = ?";
        countParams.push(userId);
      } else {
        countQuery += " WHERE 1=1";
      }

      if (
        status &&
        ["pending", "approved", "rejected"].includes(status as string)
      ) {
        countQuery += " AND lr.status = ?";
        countParams.push(status as string);
      }

      if (date) {
        countQuery += " AND s.date = ?";
        countParams.push(date as string);
      }

      const [countResult] = await pool.execute(countQuery, countParams);
      const total = (countResult as any[])[0].total;

      res.json({
        success: true,
        message: "Leave requests retrieved successfully",
        data: requests,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum),
        },
      });
    } catch (error) {
      console.error("Get leave requests error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to retrieve leave requests",
        error: "Internal server error",
      });
    }
  }
);

// GET /leave-requests/:id - ดูรายละเอียดคำขอลา
router.get(
  "/leave-requests/:id",
  authenticateToken,
  requireNurse,
  async (req, res) => {
    try {
      const requestId = parseInt(req.params.id);
      const userId = req.user!.id;
      const userRole = req.user!.role;

      let query = `
      SELECT 
        lr.*,
        u.name as user_name,
        s.date as shift_date,
        s.start_time as shift_start_time,
        s.end_time as shift_end_time,
        s.shift_name,
        approver.name as approved_by_name
      FROM leave_requests lr
      JOIN shift_assignments sa ON lr.shift_assignment_id = sa.id
      JOIN users u ON sa.user_id = u.id
      JOIN shifts s ON sa.shift_id = s.id
      LEFT JOIN users approver ON lr.approved_by = approver.id
      WHERE lr.id = ?
    `;

      const params: any[] = [requestId];

      // If regular nurse, ensure they can only see their own requests
      if (userRole === "nurse") {
        query += " AND sa.user_id = ?";
        params.push(userId);
      }

      const [requests] = await pool.execute(query, params);

      if ((requests as LeaveRequestWithDetails[]).length === 0) {
        return res.status(404).json({
          success: false,
          message: "Leave request not found or access denied",
        });
      }

      const leaveRequest = (requests as LeaveRequestWithDetails[])[0];

      res.json({
        success: true,
        message: "Leave request retrieved successfully",
        data: leaveRequest,
      });
    } catch (error) {
      console.error("Get leave request error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to retrieve leave request",
        error: "Internal server error",
      });
    }
  }
);

// PATCH /leave-requests/:id/approve - อนุมัติ/ปฏิเสธคำขอลา (หัวหน้าพยาบาลเท่านั้น)
router.patch(
  "/leave-requests/:id/approve",
  authenticateToken,
  requireHeadNurse,
  validate(updateLeaveRequestSchema),
  async (req, res) => {
    try {
      const requestId = parseInt(req.params.id);
      const { status }: LeaveRequestUpdateInput = req.body;
      const approvedBy = req.user!.id;

      // Check if leave request exists and is still pending
      const [requests] = await pool.execute(
        "SELECT * FROM leave_requests WHERE id = ?",
        [requestId]
      );

      if ((requests as LeaveRequest[]).length === 0) {
        return res.status(404).json({
          success: false,
          message: "Leave request not found",
        });
      }

      const leaveRequest = (requests as LeaveRequest[])[0];

      if (leaveRequest.status !== "pending") {
        return res.status(400).json({
          success: false,
          message: "Leave request has already been processed",
        });
      }

      // Update leave request status
      await pool.execute(
        "UPDATE leave_requests SET status = ?, approved_by = ?, approved_at = NOW() WHERE id = ?",
        [status, approvedBy, requestId]
      );

      // Get updated leave request with details
      const [updatedRequests] = await pool.execute(
        `
      SELECT 
        lr.*,
        u.name as user_name,
        s.date as shift_date,
        s.start_time as shift_start_time,
        s.end_time as shift_end_time,
        s.shift_name,
        approver.name as approved_by_name
      FROM leave_requests lr
      JOIN shift_assignments sa ON lr.shift_assignment_id = sa.id
      JOIN users u ON sa.user_id = u.id
      JOIN shifts s ON sa.shift_id = s.id
      LEFT JOIN users approver ON lr.approved_by = approver.id
      WHERE lr.id = ?
    `,
        [requestId]
      );

      const updatedRequest = (updatedRequests as LeaveRequestWithDetails[])[0];

      const response: APIResponse<LeaveRequestWithDetails> = {
        success: true,
        message: `Leave request ${status} successfully`,
        data: updatedRequest,
      };

      res.json(response);
    } catch (error) {
      console.error("Update leave request error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to update leave request",
        error: "Internal server error",
      });
    }
  }
);

// DELETE /leave-requests/:id - ยกเลิกคำขอลา (พยาบาลยกเลิกคำขอตัวเองที่ยังเป็น pending)
router.delete(
  "/leave-requests/:id",
  authenticateToken,
  requireNurse,
  async (req, res) => {
    try {
      const requestId = parseInt(req.params.id);
      const userId = req.user!.id;

      // Check if leave request exists, belongs to user, and is still pending
      const [requests] = await pool.execute(
        `
      SELECT lr.* 
      FROM leave_requests lr
      JOIN shift_assignments sa ON lr.shift_assignment_id = sa.id
      WHERE lr.id = ? AND sa.user_id = ?
    `,
        [requestId, userId]
      );

      if ((requests as LeaveRequest[]).length === 0) {
        return res.status(404).json({
          success: false,
          message: "Leave request not found or access denied",
        });
      }

      const leaveRequest = (requests as LeaveRequest[])[0];

      if (leaveRequest.status !== "pending") {
        return res.status(400).json({
          success: false,
          message: "Cannot cancel a processed leave request",
        });
      }

      // Delete leave request
      await pool.execute("DELETE FROM leave_requests WHERE id = ?", [
        requestId,
      ]);

      res.json({
        success: true,
        message: "Leave request cancelled successfully",
      });
    } catch (error) {
      console.error("Delete leave request error:", error);
      res.status(500).json({
        success: false,
        message: "Failed to cancel leave request",
        error: "Internal server error",
      });
    }
  }
);

export default router;
