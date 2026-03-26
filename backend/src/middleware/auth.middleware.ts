import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET || "your-secret-key-change-in-production";

export interface JWTPayload {
    slackId: string;
    slackName: string;
    email?: string;
}

// Extend Express Request to include user
declare global {
    namespace Express {
        interface Request {
            user?: JWTPayload;
        }
    }
}

/**
 * Generate JWT token for a user
 */
export function generateToken(payload: JWTPayload): string {
    return jwt.sign(payload, JWT_SECRET, {
        expiresIn: "7d", // Token expires in 7 days
    });
}

/**
 * Verify JWT token
 */
export function verifyToken(token: string): JWTPayload {
    return jwt.verify(token, JWT_SECRET) as JWTPayload;
}

/**
 * Middleware to authenticate requests using JWT
 */
export function authenticateToken(req: Request, res: Response, next: NextFunction): void {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1]; // Bearer TOKEN

    if (!token) {
        res.status(401).json({ error: "Access token required" });
        return;
    }

    try {
        const payload = verifyToken(token);
        req.user = payload;
        next();
    } catch (err: any) {
        console.error("[Auth] Token verification failed:", err.message);
        res.status(403).json({ error: "Invalid or expired token" });
    }
}

/**
 * Optional authentication - doesn't fail if no token provided
 */
export function optionalAuth(req: Request, res: Response, next: NextFunction): void {
    const authHeader = req.headers["authorization"];
    const token = authHeader && authHeader.split(" ")[1];

    if (token) {
        try {
            const payload = verifyToken(token);
            req.user = payload;
        } catch (err) {
            // Token invalid but we don't fail the request
            console.warn("[Auth] Invalid token provided, continuing without auth");
        }
    }

    next();
}

// Made with Bob
