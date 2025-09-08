// User Types
export interface User {
  id: number;
  name: string;
  email: string;
  password: string;
  role: "nurse" | "head_nurse";
  created_at: Date;
  updated_at: Date;
}

export interface UserCreateInput {
  name: string;
  email: string;
  password: string;
  role: "nurse" | "head_nurse";
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthResponse {
  token: string;
  user: Omit<User, "password">;
}

// Shift Types
export interface Shift {
  id: number;
  date: string;
  start_time: string;
  end_time: string;
  shift_name?: string;
  created_at: Date;
  updated_at: Date;
}

export interface ShiftCreateInput {
  date: string;
  start_time: string;
  end_time: string;
  shift_name?: string;
}

// Shift Assignment Types
export interface ShiftAssignment {
  id: number;
  user_id: number;
  shift_id: number;
  assigned_by: number;
  created_at: Date;
  updated_at: Date;
}

export interface ShiftAssignmentCreateInput {
  user_id: number;
  shift_id: number;
}

export interface ShiftAssignmentWithDetails extends ShiftAssignment {
  user_name: string;
  shift_date: string;
  shift_start_time: string;
  shift_end_time: string;
  shift_name?: string;
}

// Leave Request Types
export interface LeaveRequest {
  id: number;
  shift_assignment_id: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
  approved_by?: number;
  approved_at?: Date;
  created_at: Date;
  updated_at: Date;
}

export interface LeaveRequestCreateInput {
  shift_assignment_id: number;
  reason: string;
}

export interface LeaveRequestWithDetails extends LeaveRequest {
  user_name: string;
  shift_date: string;
  shift_start_time: string;
  shift_end_time: string;
  shift_name?: string;
  approved_by_name?: string;
}

export interface LeaveRequestUpdateInput {
  status: "approved" | "rejected";
}

// JWT Payload
export interface JWTPayload {
  id: number;
  email: string;
  role: "nurse" | "head_nurse";
}

// Request Extensions
declare global {
  namespace Express {
    interface Request {
      user?: JWTPayload;
    }
  }
}

// API Response Types
export interface APIResponse<T = any> {
  success: boolean;
  message: string;
  data?: T;
  error?: string;
}

export interface PaginatedResponse<T> extends APIResponse<T[]> {
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
