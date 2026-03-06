# Authentication Flow Documentation

## Overview

The M-ops application now implements a complete JWT-based authentication system with Slack OTP verification.

## Authentication Flow

### 1. User Login/Signup Page (`/`)

**Initial State:**
- Checks for existing JWT token in localStorage
- If valid token exists → redirects to `/dashboard`
- If no token or invalid token → shows UserOnboarding component

### 2. User Onboarding Process

The onboarding flow consists of 4 steps:

#### Step 1: Slack Username Selection
- User types their Slack username
- Autocomplete dropdown shows matching workspace members
- User selects their profile from the dropdown
- System captures: `slackId`, `slackName`, `email`, `timezone`

#### Step 2: OTP Request
- System checks if user exists
- Sends 6-digit OTP to user's Slack DM
- OTP is valid for 10 minutes
- Purpose is automatically determined: `"login"` for existing users, `"signup"` for new users
- Endpoint: `POST /api/user/request-otp`
  ```json
  {
    "slackId": "U123456"
  }
  ```
- Response:
  ```json
  {
    "message": "OTP sent successfully",
    "expiresIn": "10 minutes",
    "purpose": "login" | "signup",
    "userExists": true | false
  }
  ```

#### Step 3: OTP Verification
- User enters the 6-digit code from Slack
- System verifies the OTP
- **For existing users (login):** Returns JWT token immediately and redirects to dashboard
- **For new users (signup):** Proceeds to profile form
- Endpoint: `POST /api/user/verify-otp`
  ```json
  {
    "slackId": "U123456",
    "otp": "123456"
  }
  ```
- Response for **login**:
  ```json
  {
    "message": "Login successful",
    "verified": true,
    "purpose": "login",
    "token": "jwt-token-here",
    "user": {
      "slackId": "U123456",
      "slackName": "john.doe",
      "name": "John Doe",
      "email": "john@example.com",
      "role": "Software Engineer"
    }
  }
  ```
- Response for **signup**:
  ```json
  {
    "message": "OTP verified successfully",
    "verified": true,
    "purpose": "signup"
  }
  ```

#### Step 4: Profile Completion (New Users Only)
- **Only shown for new users after OTP verification**
- User fills in additional profile information:
  - Full Name
  - Email (pre-filled from Slack)
  - Role
  - Skills (comma-separated) ✅ **Fixed validation bug**
  - Specializations (comma-separated) ✅ **Fixed validation bug**
  - Years of Experience
  - Experience Level
  - Availability
  - GitHub Username
  - Timezone (pre-filled from Slack)

#### Step 5: Account Creation
- System creates user account
- **Automatically generates JWT token**
- Stores token in localStorage
- Endpoint: `POST /api/user/signup`
- Response includes:
  ```json
  {
    "message": "User created successfully",
    "user": { ... },
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  }
  ```

### 3. Dashboard Access (`/dashboard`)

**Protected Route:**
- Checks for JWT token in localStorage
- Verifies token with backend: `POST /api/auth/verify`
- If valid → shows dashboard
- If invalid/missing → redirects to `/`

**Features:**
- User info displayed in header
- Logout button (clears localStorage and redirects to `/`)
- Access to all application features:
  - Create Project
  - Ingest Document
  - Search Documents
  - Slack Members

## API Endpoints

### Authentication Routes (`/api/auth`)

#### Login
```http
POST /api/auth/login
Content-Type: application/json

{
  "slackId": "U123456"
}

Response:
{
  "message": "Login successful",
  "token": "jwt-token-here",
  "user": {
    "slackId": "U123456",
    "slackName": "john.doe",
    "name": "John Doe",
    "email": "john@example.com",
    "role": "Software Engineer"
  }
}
```

#### Verify Token
```http
POST /api/auth/verify
Content-Type: application/json

{
  "token": "jwt-token-here"
}

Response:
{
  "valid": true,
  "user": {
    "slackId": "U123456",
    "slackName": "john.doe",
    "name": "John Doe",
    "email": "john@example.com",
    "role": "Software Engineer"
  }
}
```

### User Routes (`/api/user`)

All existing user routes remain functional:
- `POST /api/user/request-otp` - Request OTP
- `POST /api/user/verify-otp` - Verify OTP
- `POST /api/user/signup` - Create account (now returns JWT token)
- `GET /api/user/:slackId` - Get user profile
- `PUT /api/user/:slackId` - Update user profile
- `DELETE /api/user/:slackId` - Delete user account

## JWT Token Details

**Token Payload:**
```json
{
  "slackId": "U123456",
  "slackName": "john.doe",
  "email": "john@example.com",
  "iat": 1234567890,
  "exp": 1234567890
}
```

**Token Expiration:** 7 days

**Storage:** localStorage
- Key: `auth_token`
- Additional key: `user` (stores user object)

## Security Features

1. **JWT Secret:** Configurable via `JWT_SECRET` environment variable
2. **Token Expiration:** 7-day expiration with automatic cleanup
3. **OTP Verification:** Required before account creation
4. **Protected Routes:** Dashboard requires valid JWT
5. **Automatic Logout:** Invalid tokens trigger logout and redirect

## Bug Fixes

### Comma-Separated Input Validation ✅

**Problem:** 
- Skills and specializations fields had validation issues with comma-separated values
- Empty strings were not handled properly
- Array conversion was inconsistent

**Solution:**
```typescript
// Before (buggy)
value={formData.skills?.join(", ")}
onChange={(e) =>
  updateFormData(
    "skills",
    e.target.value.split(",").map((s) => s.trim()).filter(Boolean)
  )
}

// After (fixed)
value={formData.skills?.join(", ") || ""}
onChange={(e) => {
  const value = e.target.value;
  if (value.trim() === "") {
    updateFormData("skills", []);
  } else {
    updateFormData(
      "skills",
      value.split(",").map((s) => s.trim()).filter(Boolean)
    );
  }
}}
```

## Environment Variables

Add to your `.env` file:

```bash
JWT_SECRET=your-secret-key-change-in-production
```

## Testing the Flow

1. **Start the backend:**
   ```bash
   cd api
   npm run dev
   ```

2. **Start the frontend:**
   ```bash
   cd web
   npm run dev
   ```

3. **Test the flow:**
   - Visit `http://localhost:3001`
   - Should show login/signup page
   - Complete onboarding process
   - After signup, should automatically redirect to `/dashboard`
   - Refresh page - should stay on dashboard (token persists)
   - Click logout - should redirect to `/`
   - Visit `/dashboard` directly without token - should redirect to `/`

## Migration Notes

**For existing users:**
- Existing users can log in using `POST /api/auth/login` with their `slackId`
- This will generate a JWT token for them
- No need to go through signup again

**For new users:**
- Must complete the full onboarding flow
- JWT token is automatically generated after signup
- No additional login step required

## Future Enhancements

Potential improvements:
- [ ] Add refresh token mechanism
- [ ] Implement "Remember Me" functionality
- [ ] Add password reset via Slack
- [ ] Multi-factor authentication options
- [ ] Session management dashboard
- [ ] Token revocation system