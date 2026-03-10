import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { User, OTP } from "../db/mongo.js";
import { slack_service } from "../config.js";
import { generateToken } from "../middleware/auth.middleware.js";

const router = Router();

// ─── Helper Functions ─────────────────────────────────────────────────────────

/**
 * Generate a 6-digit OTP
 */
function generateOTP(): string {
    return Math.floor(100000 + Math.random() * 900000).toString();
}

/**
 * Send OTP to user via Slack DM
 */
async function sendOTPToSlack(slackId: string, otp: string, purpose: string = "signup"): Promise<void> {
    const message = `🔐 Your verification code for ${purpose} is: *${otp}*\n\nThis code will expire in 10 minutes.\n\nIf you didn't request this code, please ignore this message.`;
    
    await slack_service.sendMessage(slackId, message);
}

// ─── Zod Schemas ──────────────────────────────────────────────────────────────

const SignupSchema = z.object({
    slackId: z.string().min(1, "slackId is required"),
    slackName: z.string().min(1, "slackName is required"),
    name: z.string().optional(),
    email: z.string().email("Invalid email format").optional(),
    role: z.string().optional(),
    skills: z.array(z.string()).default([]),
    specializations: z.array(z.string()).default([]),
    experience: z
        .object({
            years: z.number().nonnegative("Years must be non-negative").optional(),
            level: z.enum(["junior", "mid", "senior", "lead", "principal"]).optional(),
            summary: z.string().optional(),
        })
        .optional(),
    timezone: z.string().optional(),
    availability: z.enum(["full-time", "part-time", "contract", "unavailable"]).optional(),
    github: z.string().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
});

const UpdateUserSchema = SignupSchema.partial().omit({ slackId: true });

// ─── Routes ───────────────────────────────────────────────────────────────────

/**
 * POST /api/user/request-otp
 * Request OTP for signup verification
 */
router.post("/request-otp", async (req: Request, res: Response) => {
    try {
        const { slackId } = req.body;

        if (!slackId || typeof slackId !== "string") {
            return res.status(400).json({ error: "slackId is required" });
        }

        // Check if user already exists
        const existingUser = await User.findOne({ slackId });
        const purpose = existingUser ? "login" : "signup";

        // Generate OTP
        const otpCode = generateOTP();
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

        // Delete any existing OTPs for this user
        await OTP.deleteMany({ slackId });

        // Create new OTP record
        const otpRecord = new OTP({
            slackId,
            otp: otpCode,
            purpose,
            expiresAt,
        });
        await otpRecord.save();

        // Send OTP via Slack DM
        await sendOTPToSlack(slackId, otpCode, purpose);

        console.log(`[User] ✅ OTP sent to ${slackId} for ${purpose}`);

        return res.status(200).json({
            message: "OTP sent successfully",
            expiresIn: "10 minutes",
            purpose,
            userExists: !!existingUser,
        });
    } catch (err: any) {
        console.error("[User] ✘ Error sending OTP:", err);
        return res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/user/verify-otp
 * Verify OTP code
 */
router.post("/verify-otp", async (req: Request, res: Response) => {
    try {
        const { slackId, otp } = req.body;

        if (!slackId || !otp) {
            return res.status(400).json({ error: "slackId and otp are required" });
        }

        // Find valid OTP (for either login or signup)
        const otpRecord = await OTP.findOne({
            slackId,
            otp,
            verified: false,
            expiresAt: { $gt: new Date() },
        });

        if (!otpRecord) {
            return res.status(401).json({
                error: "Invalid or expired OTP",
                message: "Please request a new OTP",
            });
        }

        const purpose = otpRecord.purpose;

        // Mark OTP as verified
        otpRecord.verified = true;
        await otpRecord.save();

        console.log(`[User] ✅ OTP verified for ${slackId} (${purpose})`);

        // If this is a login OTP, generate token immediately
        if (purpose === "login") {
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

            // Delete the used OTP
            await OTP.deleteOne({ _id: otpRecord._id });

            return res.status(200).json({
                message: "Login successful",
                verified: true,
                purpose: "login",
                token,
                user: {
                    slackId: user.slackId,
                    slackName: user.slackName,
                    name: user.name,
                    email: user.email,
                    role: user.role,
                },
            });
        }

        // For signup, just verify and let them proceed to profile form
        return res.status(200).json({
            message: "OTP verified successfully",
            verified: true,
            purpose: "signup",
        });
    } catch (err: any) {
        console.error("[User] ✘ Error verifying OTP:", err);
        return res.status(500).json({ error: err.message });
    }
});

/**
 * POST /api/user/signup
 * Create a new user account (requires verified OTP)
 */
router.post("/signup", async (req: Request, res: Response) => {
    try {
        const parsed = SignupSchema.safeParse(req.body);

        if (!parsed.success) {
            return res.status(400).json({
                error: "Validation failed",
                issues: parsed.error.flatten(),
            });
        }

        const userData = parsed.data;

        // Verify that OTP was verified for this user
        const verifiedOTP = await OTP.findOne({
            slackId: userData.slackId,
            purpose: "signup",
            verified: true,
            expiresAt: { $gt: new Date() },
        });

        if (!verifiedOTP) {
            return res.status(403).json({
                error: "OTP verification required",
                message: "Please verify your OTP before signing up",
            });
        }

        // Check if user already exists
        const existingUser = await User.findOne({ slackId: userData.slackId });
        if (existingUser) {
            return res.status(409).json({
                error: "User already exists",
                user: existingUser,
            });
        }

        // Create new user
        const newUser = new User(userData);
        await newUser.save();

        // Delete the used OTP
        await OTP.deleteOne({ _id: verifiedOTP._id });

        // Generate JWT token for immediate login
        const token = generateToken({
            slackId: newUser.slackId,
            slackName: newUser.slackName,
            email: newUser.email || undefined,
        });

        console.log(`[User] ✅ New user created: ${newUser.slackName} (${newUser.slackId})`);

        return res.status(201).json({
            message: "User created successfully",
            user: newUser,
            token,
        });
    } catch (err: any) {
        console.error("[User] ✘ Error creating user:", err);
        return res.status(500).json({ error: err.message });
    }
});

/**
 * GET /api/user/:slackId
 * Get user by Slack ID
 */
router.get("/:slackId", async (req: Request, res: Response) => {
    try {
        const { slackId } = req.params;

        const user = await User.findOne({ slackId });

        if (!user) {
            return res.status(404).json({ error: "User not found" });
        }

        return res.json({ user });
    } catch (err: any) {
        console.error("[User] ✘ Error fetching user:", err);
        return res.status(500).json({ error: err.message });
    }
});



/**
 * PUT /api/user/:slackId
 * Update user profile
 */
router.put("/:slackId", async (req: Request, res: Response) => {
    try {
        const { slackId } = req.params;

        const parsed = UpdateUserSchema.safeParse(req.body);

        if (!parsed.success) {
            return res.status(400).json({
                error: "Validation failed",
                issues: parsed.error.flatten(),
            });
        }

        const updateData = parsed.data;

        const user = await User.findOneAndUpdate(
            { slackId },
            { $set: updateData },
            { returnDocument: 'after', runValidators: true }
        );

        if (!user) {
            return res.status(404).json({ error: "User not found" });
        }

        console.log(`[User] ✅ User updated: ${user.slackName} (${user.slackId})`);

        return res.json({
            message: "User updated successfully",
            user,
        });
    } catch (err: any) {
        console.error("[User] ✘ Error updating user:", err);
        return res.status(500).json({ error: err.message });
    }
});

/**
 * DELETE /api/user/:slackId
 * Delete user account
 */
router.delete("/:slackId", async (req: Request, res: Response) => {
    try {
        const { slackId } = req.params;

        const user = await User.findOneAndDelete({ slackId });

        if (!user) {
            return res.status(404).json({ error: "User not found" });
        }

        console.log(`[User] ✅ User deleted: ${user.slackName} (${user.slackId})`);

        return res.json({
            message: "User deleted successfully",
            user,
        });
    } catch (err: any) {
        console.error("[User] ✘ Error deleting user:", err);
        return res.status(500).json({ error: err.message });
    }
});

export default router;



