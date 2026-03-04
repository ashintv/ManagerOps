"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { userApi, projectApi, type SignupInput, type WorkspaceMember } from "@/lib/api";

type OnboardingStep = "slack-username" | "otp" | "profile" | "complete";

export default function UserOnboarding() {
  const [step, setStep] = useState<OnboardingStep>("slack-username");
  const [slackUsername, setSlackUsername] = useState("");
  const [slackId, setSlackId] = useState("");
  const [workspaceMembers, setWorkspaceMembers] = useState<WorkspaceMember[]>([]);
  const [filteredMembers, setFilteredMembers] = useState<WorkspaceMember[]>([]);
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [formData, setFormData] = useState<SignupInput>({
    slackId: "",
    slackName: "",
    name: "",
    email: "",
    role: "",
    skills: [],
    specializations: [],
    experience: {
      years: 0,
      level: "junior",
      summary: "",
    },
    timezone: "",
    availability: "full-time",
    github: "",
  });

  // Fetch workspace members on mount
  useEffect(() => {
    const fetchMembers = async () => {
      try {
        const response = await projectApi.workspaceMembers();
        setWorkspaceMembers(response.members);
      } catch (err) {
        console.error("Failed to fetch workspace members:", err);
      }
    };
    fetchMembers();
  }, []);

  // Filter members based on username input
  useEffect(() => {
    if (slackUsername.trim().length > 0) {
      const filtered = workspaceMembers.filter(
        (m) =>
          m.slackName.toLowerCase().includes(slackUsername.toLowerCase()) ||
          m.displayName.toLowerCase().includes(slackUsername.toLowerCase()) ||
          m.realName.toLowerCase().includes(slackUsername.toLowerCase())
      );
      setFilteredMembers(filtered.slice(0, 5)); // Show top 5 matches
    } else {
      setFilteredMembers([]);
    }
  }, [slackUsername, workspaceMembers]);

  const handleSelectMember = (member: WorkspaceMember) => {
    setSlackUsername(member.slackName);
    setSlackId(member.slackId);
    setFilteredMembers([]);
    setFormData({
      ...formData,
      slackId: member.slackId,
      slackName: member.slackName,
      name: member.realName,
      email: member.email,
      timezone: member.timezone,
    });
  };

  const handleRequestOTP = async () => {
    if (!slackId.trim()) {
      setError("Please select a user from the dropdown");
      return;
    }

    setLoading(true);
    setError("");
    setSuccess("");

    try {
      const response = await userApi.requestOTP(slackId);
      setSuccess(response.message + ". Check your Slack DMs!");
      setTimeout(() => setStep("otp"), 1500);
    } catch (err: any) {
      setError(err.message || "Failed to send OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOTP = async () => {
    if (!otp.trim() || otp.length !== 6) {
      setError("Please enter a valid 6-digit OTP");
      return;
    }

    setLoading(true);
    setError("");
    setSuccess("");

    try {
      const response = await userApi.verifyOTP(slackId, otp);
      setSuccess(response.message);
      setTimeout(() => setStep("profile"), 1500);
    } catch (err: any) {
      setError(err.message || "Invalid OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async () => {
    if (!formData.slackName.trim()) {
      setError("Slack Name is required");
      return;
    }

    setLoading(true);
    setError("");
    setSuccess("");

    try {
      const response = await userApi.signup(formData);
      setSuccess("Account created successfully! 🎉");
      setTimeout(() => setStep("complete"), 1500);
    } catch (err: any) {
      setError(err.message || "Failed to create account");
    } finally {
      setLoading(false);
    }
  };

  const updateFormData = (field: keyof SignupInput, value: any) => {
    setFormData({ ...formData, [field]: value });
  };

  const updateExperience = (field: string, value: any) => {
    setFormData({
      ...formData,
      experience: { ...formData.experience, [field]: value },
    });
  };

  return (
    <div className="w-full max-w-2xl mx-auto p-6">
      {/* Step 1: Slack Username */}
      {step === "slack-username" && (
        <Card>
          <CardHeader>
            <CardTitle>Welcome to M-ops! 👋</CardTitle>
            <CardDescription>
              Let's get you started. First, we need to verify your Slack account.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 relative">
              <Label htmlFor="slackUsername">Slack Username</Label>
              <Input
                id="slackUsername"
                placeholder="Start typing your Slack username..."
                value={slackUsername}
                onChange={(e) => setSlackUsername(e.target.value)}
                disabled={loading}
                autoComplete="off"
              />
              
              {/* Dropdown for filtered members */}
              {filteredMembers.length > 0 && (
                <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-md shadow-lg max-h-60 overflow-auto">
                  {filteredMembers.map((member) => (
                    <button
                      key={member.slackId}
                      type="button"
                      onClick={() => handleSelectMember(member)}
                      className="w-full px-4 py-3 text-left hover:bg-gray-100 flex items-center gap-3 border-b last:border-b-0"
                    >
                      {member.avatar && (
                        <img
                          src={member.avatar}
                          alt={member.displayName}
                          className="w-8 h-8 rounded-full"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-gray-900 truncate">
                          {member.displayName || member.realName}
                        </div>
                        <div className="text-sm text-gray-500 truncate">
                          @{member.slackName}
                          {member.email && ` · ${member.email}`}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              <p className="text-sm text-muted-foreground">
                Type your Slack username and select from the dropdown
              </p>
            </div>

            {error && (
              <div className="p-3 text-sm text-red-600 bg-red-50 rounded-md">
                {error}
              </div>
            )}

            {success && (
              <div className="p-3 text-sm text-green-600 bg-green-50 rounded-md">
                {success}
              </div>
            )}

            <Button onClick={handleRequestOTP} disabled={loading} className="w-full">
              {loading ? "Sending..." : "Send OTP to Slack"}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Step 2: OTP Verification */}
      {step === "otp" && (
        <Card>
          <CardHeader>
            <CardTitle>Verify Your Identity 🔐</CardTitle>
            <CardDescription>
              Enter the 6-digit code we sent to your Slack DM
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="otp">Verification Code</Label>
              <Input
                id="otp"
                placeholder="123456"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                disabled={loading}
                className="text-center text-2xl tracking-widest"
              />
              <p className="text-sm text-muted-foreground">
                Code expires in 10 minutes
              </p>
            </div>

            {error && (
              <div className="p-3 text-sm text-red-600 bg-red-50 rounded-md">
                {error}
              </div>
            )}

            {success && (
              <div className="p-3 text-sm text-green-600 bg-green-50 rounded-md">
                {success}
              </div>
            )}

            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => setStep("slack-username")}
                disabled={loading}
                className="flex-1"
              >
                Back
              </Button>
              <Button onClick={handleVerifyOTP} disabled={loading} className="flex-1">
                {loading ? "Verifying..." : "Verify Code"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 3: Profile Setup */}
      {step === "profile" && (
        <Card>
          <CardHeader>
            <CardTitle>Complete Your Profile 📝</CardTitle>
            <CardDescription>
              Tell us about yourself to help us match you with the right projects
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="slackName">Slack Name *</Label>
                <Input
                  id="slackName"
                  placeholder="john.doe"
                  value={formData.slackName}
                  onChange={(e) => updateFormData("slackName", e.target.value)}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="name">Full Name</Label>
                <Input
                  id="name"
                  placeholder="John Doe"
                  value={formData.name}
                  onChange={(e) => updateFormData("name", e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="john@example.com"
                  value={formData.email}
                  onChange={(e) => updateFormData("email", e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="role">Role</Label>
                <Input
                  id="role"
                  placeholder="Software Engineer"
                  value={formData.role}
                  onChange={(e) => updateFormData("role", e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="skills">Skills (comma-separated)</Label>
              <Input
                id="skills"
                placeholder="React, Node.js, Python"
                value={formData.skills?.join(", ") || ""}
                onChange={(e) => {
                  const value = e.target.value;
                  // Only split if there's actual content, otherwise set empty array
                  const skillsArray = value.trim()
                    ? value.split(",").map((s) => s.trim()).filter(Boolean)
                    : [];
                  updateFormData("skills", skillsArray);
                }}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="specializations">Specializations (comma-separated)</Label>
              <Input
                id="specializations"
                placeholder="Frontend, DevOps"
                value={formData.specializations?.join(", ") || ""}
                onChange={(e) => {
                  const value = e.target.value;
                  // Only split if there's actual content, otherwise set empty array
                  const specsArray = value.trim()
                    ? value.split(",").map((s) => s.trim()).filter(Boolean)
                    : [];
                  updateFormData("specializations", specsArray);
                }}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="expYears">Years of Experience</Label>
                <Input
                  id="expYears"
                  type="number"
                  min="0"
                  placeholder="5"
                  value={formData.experience?.years || ""}
                  onChange={(e) =>
                    updateExperience("years", parseInt(e.target.value) || 0)
                  }
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="expLevel">Experience Level</Label>
                <select
                  id="expLevel"
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={formData.experience?.level}
                  onChange={(e) => updateExperience("level", e.target.value)}
                >
                  <option value="junior">Junior</option>
                  <option value="mid">Mid</option>
                  <option value="senior">Senior</option>
                  <option value="lead">Lead</option>
                  <option value="principal">Principal</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="availability">Availability</Label>
                <select
                  id="availability"
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={formData.availability}
                  onChange={(e) => updateFormData("availability", e.target.value)}
                >
                  <option value="full-time">Full-time</option>
                  <option value="part-time">Part-time</option>
                  <option value="contract">Contract</option>
                  <option value="unavailable">Unavailable</option>
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="github">GitHub Username</Label>
                <Input
                  id="github"
                  placeholder="johndoe"
                  value={formData.github}
                  onChange={(e) => updateFormData("github", e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="timezone">Timezone</Label>
              <Input
                id="timezone"
                placeholder="America/New_York"
                value={formData.timezone}
                onChange={(e) => updateFormData("timezone", e.target.value)}
              />
            </div>

            {error && (
              <div className="p-3 text-sm text-red-600 bg-red-50 rounded-md">
                {error}
              </div>
            )}

            {success && (
              <div className="p-3 text-sm text-green-600 bg-green-50 rounded-md">
                {success}
              </div>
            )}

            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => setStep("otp")}
                disabled={loading}
                className="flex-1"
              >
                Back
              </Button>
              <Button onClick={handleSignup} disabled={loading} className="flex-1">
                {loading ? "Creating Account..." : "Complete Signup"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 4: Complete */}
      {step === "complete" && (
        <Card>
          <CardHeader>
            <CardTitle>Welcome Aboard! 🎉</CardTitle>
            <CardDescription>
              Your account has been created successfully
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="p-6 text-center space-y-4">
              <div className="text-6xl">✅</div>
              <h3 className="text-xl font-semibold">You're all set!</h3>
              <p className="text-muted-foreground">
                You can now start collaborating on projects and accessing all M-ops features.
              </p>
            </div>

            <Button onClick={() => window.location.reload()} className="w-full">
              Go to Dashboard
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// Made with Bob
