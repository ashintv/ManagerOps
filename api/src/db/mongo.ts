import mongoose from 'mongoose';
const { Schema } = mongoose;

/**
 * User Schema
 * Represents a team member with their Slack profile and project-related information
 */
const UserSchema = new Schema({
    slackId: {
        type: String,
        required: true,
        unique: true,
        index: true
    },
    slackName: {
        type: String,
        required: true
    },
    name: {
        type: String
    },
    email: {
        type: String,
        lowercase: true,
        trim: true
    },
    role: {
        type: String
    },
    skills: {
        type: [String],
        default: []
    },
    specializations: {
        type: [String],
        default: []
    },
    experience: {
        years: {
            type: Number,
            min: 0
        },
        level: {
            type: String,
            enum: ['junior', 'mid', 'senior', 'lead', 'principal']
        },
        summary: {
            type: String
        }
    },
    timezone: {
        type: String
    },
    availability: {
        type: String,
        enum: ['full-time', 'part-time', 'contract', 'unavailable']
    },
    github: {
        type: String
    },
    metadata: {
        type: Map,
        of: Schema.Types.Mixed
    },
    createdAt: {
        type: Date,
        default: Date.now
    },
    updatedAt: {
        type: Date,
        default: Date.now
    }
}, {
    timestamps: true
});

/**
 * Channel Schema
 * Represents a Slack channel with associated project metadata and team information
 */
const ChannelSchema = new Schema({
    slackChannelId: {
        type: String,
        required: true,
        unique: true,
        index: true
    },
    slackChannelName: {
        type: String,
        required: true
    },
    metadata: {
        title: {
            type: String,
            required: true
        },
        description: {
            type: String,
            required: true
        },
        tags: {
            type: [String],
            default: []
        },
        priority: {
            type: String,
            enum: ['low', 'medium', 'high', 'critical'],
            default: 'medium'
        },
        status: {
            type: String,
            enum: ['planning', 'active', 'paused', 'completed', 'archived'],
            default: 'planning'
        },
        startDate: {
            type: Date
        },
        endDate: {
            type: Date
        },
        slackChannel: {
            type: String
        }
    },
    git: {
        repoName: {
            type: String,
            required: true
        },
        user: {
            type: String,
            required: true
        },
        org: {
            type: String
        },
        branch: {
            type: String,
            default: 'main'
        },
        private: {
            type: Boolean,
            default: true
        }
    },
    team: {
        users: [{
            type: Schema.Types.ObjectId,
            ref: 'User'
        }],
        invited: [{
            type: Schema.Types.ObjectId,
            ref: 'User'
        }],
        pending: [{
            type: Schema.Types.ObjectId,
            ref: 'User'
        }]
    },
    inviteErrors: {
        type: [String],
        default: []
    },
    createdAt: {
        type: Date,
        default: Date.now
    },
    updatedAt: {
        type: Date,
        default: Date.now
    }
}, {
    timestamps: true
});

/**
 * OTP Schema
 * Stores one-time passwords for user verification during signup
 */
const OTPSchema = new Schema({
    slackId: {
        type: String,
        required: true,
        index: true
    },
    otp: {
        type: String,
        required: true
    },
    purpose: {
        type: String,
        enum: ['signup', 'login', 'password_reset'],
        default: 'signup'
    },
    verified: {
        type: Boolean,
        default: false
    },
    expiresAt: {
        type: Date,
        required: true,
        index: true
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// TTL index to automatically delete expired OTPs
OTPSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/**
 * GitCredentials Schema
 * Stores Git credentials for each channel/project
 */
const GitCredentialsSchema = new Schema({
    channelId: {
        type: String,
        required: true,
        unique: true,
        index: true
    },
    token: {
        type: String,
        required: true
    },
    owner: {
        type: String,
        required: true
    },
    repo: {
        type: String,
        required: true
    },
    createdAt: {
        type: Date,
        default: Date.now
    },
    updatedAt: {
        type: Date,
        default: Date.now
    }
}, {
    timestamps: true
});

/**
 * Task Schema
 * Simple: tasks, assignees, status - references Channel for project info
 */
const TaskSchema = new Schema({
    channelId: {
        type: String,
        required: true,
        index: true,
        ref: 'Channel'
    },
    title: {
        type: String,
        required: true
    },
    description: String,
    assignedTo: [{
        type: Schema.Types.ObjectId,
        ref: 'User'
    }],
    status: {
        type: String,
        enum: ['pending', 'in_progress', 'blocked', 'review', 'completed', 'cancelled'],
        default: 'pending',
        index: true
    },
    priority: {
        type: String,
        enum: ['low', 'medium', 'high', 'critical'],
        default: 'medium'
    },
    estimatedHours: Number,
    actualHours: Number,
    dueDate: Date,
    completedAt: Date,
    githubIssueUrl: String,
    githubIssueNumber: Number,
    tags: [String],
    notes: String,
    createdAt: {
        type: Date,
        default: Date.now
    },
    updatedAt: {
        type: Date,
        default: Date.now
    }
}, {
    timestamps: true
});

// Create indexes for better query performance
UserSchema.index({ email: 1 });
UserSchema.index({ 'experience.level': 1 });
UserSchema.index({ availability: 1 });

ChannelSchema.index({ 'metadata.status': 1 });
ChannelSchema.index({ 'metadata.priority': 1 });
ChannelSchema.index({ 'team.users.slackId': 1 });

TaskSchema.index({ channelId: 1, status: 1 });
TaskSchema.index({ assignedTo: 1 });

// Export models
export const User = mongoose.model('User', UserSchema);
export const Channel = mongoose.model('Channel', ChannelSchema);
export const OTP = mongoose.model('OTP', OTPSchema);
export const GitCredentials = mongoose.model('GitCredentials', GitCredentialsSchema);
export const Task = mongoose.model('Task', TaskSchema);

// Export connection helper
export async function connectDB(uri: string = process.env.MONGODB_URI || 'mongodb://admin:admin123@localhost:27017/mops?authSource=admin') {
    try {
        await mongoose.connect(uri);
        console.log('[MongoDB] ✅ Connected successfully');
    } catch (error) {
        console.error('[MongoDB] ✘ Connection failed:', error);
        throw error;
    }
}

export default mongoose;

