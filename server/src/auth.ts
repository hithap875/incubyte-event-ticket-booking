import type { NextFunction, Request, Response } from "express";
import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import type Database from "better-sqlite3";
import { AppError, isUniqueConstraintError } from "./errors.js";

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(254),
  password: z.string().min(10).max(72)
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(72)
});

export type AuthUser = { id: number; role: "user" | "admin" };

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const jwtSecret = () => {
  const secret = process.env.JWT_SECRET ?? (process.env.NODE_ENV === "production" ? "" : "local-development-secret-change-me");
  if (secret.length < 32) throw new AppError(500, "JWT_SECRET must be set to at least 32 characters");
  return secret;
};

export function requireAuth(request: Request, _response: Response, next: NextFunction) {
  const authorization = request.header("authorization");
  if (!authorization?.startsWith("Bearer ")) return next(new AppError(401, "Authentication required"));

  try {
    const payload = jwt.verify(authorization.slice(7), jwtSecret());
    if (typeof payload === "string" || typeof payload.sub !== "string" || !["user", "admin"].includes(String(payload.role))) {
      throw new AppError(401, "Invalid authentication token");
    }
    request.user = { id: Number(payload.sub), role: payload.role as AuthUser["role"] };
    next();
  } catch (error) {
    next(error instanceof AppError ? error : new AppError(401, "Invalid or expired authentication token"));
  }
}

export function requireAdmin(request: Request, _response: Response, next: NextFunction) {
  if (request.user?.role !== "admin") return next(new AppError(403, "Administrator access required"));
  next();
}

function issueToken(user: AuthUser) {
  return jwt.sign({ role: user.role }, jwtSecret(), {
    subject: String(user.id),
    expiresIn: "12h"
  });
}

export function authRoutes(db: Database.Database) {
  const router = express.Router();

  router.post("/register", async (request, response, next) => {
    try {
      const input = registerSchema.parse(request.body);
      const email = input.email.toLowerCase();
      const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
      const role: AuthUser["role"] = email === adminEmail ? "admin" : "user";
      const result = db.prepare(`
        INSERT INTO users (name, email, password_hash, role, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(input.name, email, await bcrypt.hash(input.password, 12), role, new Date().toISOString());
      const user = { id: Number(result.lastInsertRowid), name: input.name, email, role };
      response.status(201).json({ user, token: issueToken(user) });
    } catch (error) {
      if (isUniqueConstraintError(error)) return next(new AppError(409, "An account with this email already exists"));
      next(error);
    }
  });

  router.post("/login", async (request, response, next) => {
    try {
      const input = loginSchema.parse(request.body);
      const user = db.prepare(`
        SELECT id, name, email, password_hash AS passwordHash, role
        FROM users WHERE email = ?
      `).get(input.email.toLowerCase()) as
        | { id: number; name: string; email: string; passwordHash: string; role: AuthUser["role"] }
        | undefined;

      if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
        throw new AppError(401, "Email or password is incorrect");
      }

      const safeUser = { id: user.id, name: user.name, email: user.email, role: user.role };
      response.json({ user: safeUser, token: issueToken(user) });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
