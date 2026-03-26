import { Router } from "express";
import type { Request, Response } from "express";
import { User } from "../db/mongo.js";
import { generateToken } from "../middleware/auth.middleware.js";

const router = Router();

/**
 * POST /api/auth/login
 * Login with Slack ID (after OTP verification in signup flow)
 */
router.post("/login", async (req: Request, res: Response) => {
    try {
        const { slackId } = req.body;

        if (!slackId || typeof slackId !== "string") {
            return res.status(400).json({ error: "slackId is required" });
        }

        // Find user
        const user = await User.findOne({ slackId });

        if (!user) {
            return res.status(404).json({
                error: "User not found",
                message: "Please complete signup first",
            });
        }

        // Generate JWT token
        const token = generateToken({
            slackId: user.slackId,
            slackName: user.slackName,
            email: user.email || undefined,
        });

        console.log(`[Auth] ✅ User logged in: ${user.slackName} (${user.slackId})`);

        return res.status(200).json({
            message: "Login successful",
            token,
            user: {
                slackId: user.slackId,
                slackName: user.slackName,
                name: user.name,
                email: user.email,
                role: user.role,
            },
        });
    } catch (err: any) {
        console.error("[Auth] ✘ Login error:", err);
        return res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/auth/verify
 * Verify if a token is valid
 */
router.post("/verify", async (req: Request, res: Response) => {
    try {
        const { token } = req.body;

        if (!token) {
            return res.status(400).json({ error: "Token is required" });
        }

        // Import verifyToken here to avoid circular dependency
        const { verifyToken } = await import("../middleware/auth.middleware.js");
        
        try {
            const payload = verifyToken(token);
            
            // Optionally fetch fresh user data
            const user = await User.findOne({ slackId: payload.slackId });
            
            if (!user) {
                return res.status(404).json({ error: "User not found" });
            }

            return res.status(200).json({
                valid: true,
                user: {
                    slackId: user.slackId,
                    slackName: user.slackName,
                    name: user.name,
                    email: user.email,
                    role: user.role,
                },
            });
        } catch (err) {
            return res.status(401).json({
                valid: false,
                error: "Invalid or expired token",
            });
        }
    } catch (err: any) {
        console.error("[Auth] ✘ Verify error:", err);
        return res.status(500).json({ error: err.message });
    }
});

export default router;

// Made with Bob
