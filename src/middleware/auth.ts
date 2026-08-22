import { Request, Response, NextFunction } from "express";

export type UserRole = "owner" | "admin" | "manager" | "agent";

export type CurrentUser = {
  tenantId: string;
  userId: string;
  role: UserRole;
};

export interface AuthenticatedRequest extends Request {
  currentUser?: CurrentUser;
}

export const authMiddleware = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  const tenantId = req.header("x-tenant-id");
  const userId = req.header("x-user-id");
  const role = req.header("x-user-role");

  // Check required headers
  if (!tenantId || !userId || !role) {
    return res.status(401).json({
      message:
        "Missing required headers: x-tenant-id, x-user-id, x-user-role",
      statusCode: 401,
    });
  }

  // Check valid role
  const validRoles: UserRole[] = [
    "owner",
    "admin",
    "manager",
    "agent",
  ];

  if (!validRoles.includes(role as UserRole)) {
    return res.status(401).json({
      message: "Invalid user role",
      statusCode: 401,
    });
  }

  // Attach current user
  req.currentUser = {
    tenantId,
    userId,
    role: role as UserRole,
  };

  next();
};