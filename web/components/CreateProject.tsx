"use client";

import { useState, useEffect, useCallback } from "react";
import { useDebounce } from "../hooks/useDebounce";
import { projectApi, type WorkspaceMember, type CreateProjectInput, type UserInput } from "../lib/api";

// ─── Types ────────────────────────────────────────────────────────────────────

type ExperienceLevel = "junior" | "mid" | "senior" | "lead" | "principal";
type Availability = "full-time" | "part-time" | "contract" | "unavailable";

interface MemberProfile {
  role: string;
  skills: string[];
  specializations: string[];
  experienceYears: string;
  experienceLevel: ExperienceLevel | "";
  experienceSummary: string;
  availability: Availability | "";
  github: string;
  timezone: string;
}

const DEFAULT_PROFILE: MemberProfile = {
  role: "",
  skills: [],
  specializations: [],
  experienceYears: "",
  experienceLevel: "",
  experienceSummary: "",
  availability: "",
  github: "",
  timezone: "",
};

// ─── Sub-components ───────────────────────────────────────────────────────────

function Badge({ text, onRemove }: { text: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-900/60 px-2.5 py-0.5 text-xs font-medium text-indigo-200">
      {text}
      <button type="button" onClick={onRemove} className="ml-0.5 text-indigo-400 hover:text-white">×</button>
    </span>
  );
}

function SkillBadge({ text, onRemove }: { text: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-900/50 border border-emerald-700/40 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
      {text}
      <button type="button" onClick={onRemove} className="ml-0.5 text-emerald-400 hover:text-white">×</button>
    </span>
  );
}

function SpecBadge({ text, onRemove }: { text: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-violet-900/50 border border-violet-700/40 px-2.5 py-0.5 text-xs font-medium text-violet-300">
      {text}
      <button type="button" onClick={onRemove} className="ml-0.5 text-violet-400 hover:text-white">×</button>
    </span>
  );
}

/** Returns a short summary of a profile for display on the card */
function profileSummary(p: MemberProfile): string {
  const parts: string[] = [];
  if (p.role) parts.push(p.role);
  if (p.experienceLevel) parts.push(p.experienceLevel);
  if (p.skills.length) parts.push(`${p.skills.length} skill${p.skills.length > 1 ? "s" : ""}`);
  return parts.join(" · ");
}

function MemberCard({
  member,
  selected,
  profile,
  onToggle,
  onEditProfile,
}: {
  member: WorkspaceMember;
  selected: boolean;
  profile: MemberProfile | null;
  onToggle: () => void;
  onEditProfile: () => void;
}) {
  const hasProfile = profile && (
    profile.role || profile.skills.length > 0 || profile.experienceLevel
  );

  return (
    <div
      className={`flex flex-col rounded-lg border transition-all ${
        selected
          ? "border-indigo-500 bg-indigo-900/30"
          : "border-zinc-700 bg-zinc-800/50"
      }`}
    >
      {/* Top row: avatar + name + select toggle */}
      <button
        type="button"
        onClick={onToggle}
        className="flex items-center gap-3 p-3 text-left w-full hover:bg-white/5 rounded-t-lg transition-colors"
      >
        {member.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={member.avatar} alt={member.displayName} className="h-8 w-8 rounded-full flex-shrink-0" />
        ) : (
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-indigo-700 text-sm font-bold text-white">
            {(member.displayName || member.slackName)[0]?.toUpperCase()}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-zinc-100">{member.displayName || member.realName}</p>
          <p className="truncate text-xs text-zinc-400">@{member.slackName}</p>
          {selected && hasProfile && (
            <p className="truncate text-xs text-indigo-400 mt-0.5">{profileSummary(profile!)}</p>
          )}
        </div>
        {selected && <span className="text-indigo-400 flex-shrink-0">✓</span>}
      </button>

      {/* Edit profile button — only shown when selected */}
      {selected && (
        <button
          type="button"
          onClick={onEditProfile}
          className="flex items-center justify-center gap-1.5 border-t border-indigo-700/40 py-1.5 text-xs text-indigo-400 hover:text-indigo-200 hover:bg-indigo-900/20 rounded-b-lg transition-colors"
        >
          <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
          </svg>
          {hasProfile ? "Edit profile & skills" : "Add profile & skills"}
        </button>
      )}
    </div>
  );
}

// ─── Member Profile Modal ─────────────────────────────────────────────────────

function MemberProfileModal({
  member,
  profile,
  onSave,
  onClose,
}: {
  member: WorkspaceMember;
  profile: MemberProfile;
  onSave: (p: MemberProfile) => void;
  onClose: () => void;
}) {
  const [local, setLocal] = useState<MemberProfile>({ ...profile });
  const [skillInput, setSkillInput] = useState("");
  const [specInput, setSpecInput] = useState("");

  const set = <K extends keyof MemberProfile>(key: K, val: MemberProfile[K]) =>
    setLocal((p) => ({ ...p, [key]: val }));

  const addSkill = () => {
    const v = skillInput.trim();
    if (v && !local.skills.includes(v)) set("skills", [...local.skills, v]);
    setSkillInput("");
  };

  const addSpec = () => {
    const v = specInput.trim();
    if (v && !local.specializations.includes(v)) set("specializations", [...local.specializations, v]);
    setSpecInput("");
  };

  return (
    /* Backdrop */
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-900 shadow-2xl">

        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-zinc-700/60 bg-zinc-900 px-5 py-4">
          {member.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={member.avatar} alt={member.displayName} className="h-10 w-10 rounded-full flex-shrink-0 ring-2 ring-indigo-500/50" />
          ) : (
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 to-purple-700 text-sm font-bold text-white ring-2 ring-indigo-500/50">
              {(member.displayName || member.slackName)[0]?.toUpperCase()}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-zinc-100 truncate">{member.displayName || member.realName}</p>
            <p className="text-xs text-zinc-400">@{member.slackName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex-shrink-0 rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100 transition-colors"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">

          {/* Role */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-widest text-zinc-400 mb-1.5">Role</label>
            <input
              value={local.role}
              onChange={(e) => set("role", e.target.value)}
              placeholder="e.g. Backend Engineer, DevOps Lead, QA…"
              className="w-full rounded-lg border border-zinc-600 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 transition-colors"
            />
          </div>

          {/* Skills */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-widest text-zinc-400 mb-1.5">Skills</label>
            <div className="flex gap-2">
              <input
                value={skillInput}
                onChange={(e) => setSkillInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSkill(); } }}
                placeholder="e.g. Python, Kubernetes, React…"
                className="flex-1 rounded-lg border border-zinc-600 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 transition-colors"
              />
              <button
                type="button"
                onClick={addSkill}
                className="rounded-lg bg-emerald-800/60 border border-emerald-700/50 px-3 py-2 text-sm text-emerald-200 hover:bg-emerald-700/60 transition-colors"
              >
                Add
              </button>
            </div>
            {local.skills.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {local.skills.map((s) => (
                  <SkillBadge key={s} text={s} onRemove={() => set("skills", local.skills.filter((x) => x !== s))} />
                ))}
              </div>
            )}
          </div>

          {/* Specializations */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-widest text-zinc-400 mb-1.5">Specializations</label>
            <div className="flex gap-2">
              <input
                value={specInput}
                onChange={(e) => setSpecInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSpec(); } }}
                placeholder="e.g. Distributed Systems, ML Ops, Security…"
                className="flex-1 rounded-lg border border-zinc-600 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 transition-colors"
              />
              <button
                type="button"
                onClick={addSpec}
                className="rounded-lg bg-violet-800/60 border border-violet-700/50 px-3 py-2 text-sm text-violet-200 hover:bg-violet-700/60 transition-colors"
              >
                Add
              </button>
            </div>
            {local.specializations.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {local.specializations.map((s) => (
                  <SpecBadge key={s} text={s} onRemove={() => set("specializations", local.specializations.filter((x) => x !== s))} />
                ))}
              </div>
            )}
          </div>

          {/* Experience */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-widest text-zinc-400 mb-1.5">Experience</label>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-zinc-500 mb-1">Level</label>
                <select
                  value={local.experienceLevel}
                  onChange={(e) => set("experienceLevel", e.target.value as ExperienceLevel | "")}
                  className="w-full rounded-lg border border-zinc-600 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none transition-colors"
                >
                  <option value="">— select —</option>
                  {(["junior", "mid", "senior", "lead", "principal"] as ExperienceLevel[]).map((l) => (
                    <option key={l} value={l}>{l.charAt(0).toUpperCase() + l.slice(1)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-zinc-500 mb-1">Years</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={local.experienceYears}
                  onChange={(e) => set("experienceYears", e.target.value)}
                  placeholder="e.g. 5"
                  className="w-full rounded-lg border border-zinc-600 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none transition-colors"
                />
              </div>
            </div>
            <div className="mt-3">
              <label className="block text-xs text-zinc-500 mb-1">Background / Summary</label>
              <textarea
                value={local.experienceSummary}
                onChange={(e) => set("experienceSummary", e.target.value)}
                rows={3}
                placeholder="Brief background — previous projects, domain expertise, notable achievements…"
                className="w-full rounded-lg border border-zinc-600 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none resize-none transition-colors"
              />
            </div>
          </div>

          {/* Availability + Timezone */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-widest text-zinc-400 mb-1.5">Availability</label>
              <select
                value={local.availability}
                onChange={(e) => set("availability", e.target.value as Availability | "")}
                className="w-full rounded-lg border border-zinc-600 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none transition-colors"
              >
                <option value="">— select —</option>
                {(["full-time", "part-time", "contract", "unavailable"] as Availability[]).map((a) => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-widest text-zinc-400 mb-1.5">Timezone</label>
              <input
                value={local.timezone}
                onChange={(e) => set("timezone", e.target.value)}
                placeholder={member.timezone || "e.g. Asia/Kolkata"}
                className="w-full rounded-lg border border-zinc-600 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none transition-colors"
              />
            </div>
          </div>

          {/* GitHub */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-widest text-zinc-400 mb-1.5">GitHub Username</label>
            <div className="flex items-center gap-2">
              <span className="text-zinc-500 text-sm">github.com/</span>
              <input
                value={local.github}
                onChange={(e) => set("github", e.target.value)}
                placeholder="octocat"
                className="flex-1 rounded-lg border border-zinc-600 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none transition-colors"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 flex gap-3 border-t border-zinc-700/60 bg-zinc-900 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-zinc-600 py-2.5 text-sm font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => { onSave(local); onClose(); }}
            className="flex-1 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors"
          >
            Save Profile
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function CreateProject() {
  // Form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<"low" | "medium" | "high" | "critical">("medium");
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [gitToken, setGitToken] = useState("");
  const [gitRepo, setGitRepo] = useState("");
  const [gitUser, setGitUser] = useState("");
  const [gitOrg, setGitOrg] = useState("");
  const [selectedMembers, setSelectedMembers] = useState<WorkspaceMember[]>([]);
  const [memberProfiles, setMemberProfiles] = useState<Record<string, MemberProfile>>({});
  const [memberSearch, setMemberSearch] = useState("");

  // Modal state
  const [editingMember, setEditingMember] = useState<WorkspaceMember | null>(null);

  // Async state
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [nameCheck, setNameCheck] = useState<{ available: boolean; channelName: string; suggestion?: string } | null>(null);
  const [nameChecking, setNameChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string; channelId?: string } | null>(null);

  // Debounced title for name check
  const debouncedTitle = useDebounce(title, 500);

  // Load workspace members on mount
  useEffect(() => {
    setMembersLoading(true);
    projectApi
      .workspaceMembers()
      .then((r) => setMembers(r.members))
      .catch(console.error)
      .finally(() => setMembersLoading(false));
  }, []);

  // Debounced channel name availability check
  useEffect(() => {
    if (!debouncedTitle.trim()) {
      setNameCheck(null);
      return;
    }
    setNameChecking(true);
    projectApi
      .checkName(debouncedTitle)
      .then((r) => setNameCheck({ available: r.available, channelName: r.channelName, suggestion: r.suggestion }))
      .catch(() => setNameCheck(null))
      .finally(() => setNameChecking(false));
  }, [debouncedTitle]);

  const toggleMember = useCallback((m: WorkspaceMember) => {
    setSelectedMembers((prev) => {
      const isSelected = prev.find((x) => x.slackId === m.slackId);
      if (isSelected) {
        // Remove profile when deselected
        setMemberProfiles((pp) => {
          const next = { ...pp };
          delete next[m.slackId];
          return next;
        });
        return prev.filter((x) => x.slackId !== m.slackId);
      }
      // Pre-fill timezone from Slack profile
      setMemberProfiles((pp) => ({
        ...pp,
        [m.slackId]: { ...DEFAULT_PROFILE, timezone: m.timezone ?? "" },
      }));
      return [...prev, m];
    });
  }, []);

  const saveProfile = useCallback((slackId: string, profile: MemberProfile) => {
    setMemberProfiles((pp) => ({ ...pp, [slackId]: profile }));
  }, []);

  const addTag = () => {
    const t = tagInput.trim();
    if (t && !tags.includes(t)) setTags((p) => [...p, t]);
    setTagInput("");
  };

  const filteredMembers = members.filter(
    (m) =>
      m.displayName.toLowerCase().includes(memberSearch.toLowerCase()) ||
      m.slackName.toLowerCase().includes(memberSearch.toLowerCase())
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameCheck?.available) return;
    if (selectedMembers.length === 0) return;

    setSubmitting(true);
    setResult(null);

    const payload: CreateProjectInput = {
      users: selectedMembers.map((m): UserInput => {
        const p = memberProfiles[m.slackId] ?? DEFAULT_PROFILE;
        return {
          slackId: m.slackId,
          slackName: m.slackName,
          name: m.displayName,
          email: m.email,
          role: p.role || undefined,
          skills: p.skills,
          specializations: p.specializations,
          experience: (p.experienceLevel || p.experienceYears || p.experienceSummary)
            ? {
                level: (p.experienceLevel as UserInput["experience"] extends { level?: infer L } ? L : never) || undefined,
                years: p.experienceYears ? Number(p.experienceYears) : undefined,
                summary: p.experienceSummary || undefined,
              }
            : undefined,
          availability: (p.availability as UserInput["availability"]) || undefined,
          github: p.github || undefined,
          timezone: p.timezone || m.timezone || undefined,
        };
      }),
      metadata: { title, description, tags, priority },
      git: { token: gitToken, repoName: gitRepo, user: gitUser, org: gitOrg || undefined },
    };

    try {
      const r = await projectApi.create(payload);
      setResult({ ok: true, message: r.message, channelId: r.project.slackChannelId });
    } catch (err: unknown) {
      setResult({ ok: false, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setSubmitting(false);
    }
  };

  // Count members with profiles filled
  const profiledCount = selectedMembers.filter((m) => {
    const p = memberProfiles[m.slackId];
    return p && (p.role || p.skills.length > 0 || p.experienceLevel);
  }).length;

  return (
    <>
      {/* Member Profile Modal */}
      {editingMember && (
        <MemberProfileModal
          member={editingMember}
          profile={memberProfiles[editingMember.slackId] ?? DEFAULT_PROFILE}
          onSave={(p) => saveProfile(editingMember.slackId, p)}
          onClose={() => setEditingMember(null)}
        />
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* ── Project Metadata ── */}
        <section className="rounded-xl border border-zinc-700 bg-zinc-800/50 p-5 space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-widest text-zinc-400">Project Details</h2>

          {/* Title + name check */}
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1">Project Title *</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="My Awesome Project"
              required
              className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
            {title && (
              <p className={`mt-1 text-xs ${nameChecking ? "text-zinc-400" : nameCheck?.available ? "text-emerald-400" : "text-red-400"}`}>
                {nameChecking
                  ? "Checking channel name…"
                  : nameCheck?.available
                  ? `✓ #${nameCheck.channelName} is available`
                  : nameCheck
                  ? `✗ #${nameCheck.channelName} is taken${nameCheck.suggestion ? ` — try #${nameCheck.suggestion}` : ""}`
                  : ""}
              </p>
            )}
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1">Description *</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              required
              placeholder="What does this project do?"
              className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none resize-none"
            />
          </div>

          {/* Priority */}
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1">Priority</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as typeof priority)}
              className="rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
            >
              {["low", "medium", "high", "critical"].map((p) => (
                <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>
              ))}
            </select>
          </div>

          {/* Tags */}
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1">Tags</label>
            <div className="flex gap-2">
              <input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }}
                placeholder="Add tag…"
                className="flex-1 rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
              />
              <button type="button" onClick={addTag} className="rounded-lg bg-zinc-700 px-3 py-2 text-sm text-zinc-200 hover:bg-zinc-600">Add</button>
            </div>
            {tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {tags.map((t) => <Badge key={t} text={t} onRemove={() => setTags((p) => p.filter((x) => x !== t))} />)}
              </div>
            )}
          </div>
        </section>

        {/* ── GitHub Config ── */}
        <section className="rounded-xl border border-zinc-700 bg-zinc-800/50 p-5 space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-widest text-zinc-400">GitHub</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              { label: "Personal Access Token *", value: gitToken, set: setGitToken, type: "password", placeholder: "ghp_..." },
              { label: "Repository Name *", value: gitRepo, set: setGitRepo, placeholder: "my-repo" },
              { label: "GitHub Username *", value: gitUser, set: setGitUser, placeholder: "octocat" },
              { label: "Organisation (optional)", value: gitOrg, set: setGitOrg, placeholder: "my-org" },
            ].map(({ label, value, set, type, placeholder }) => (
              <div key={label}>
                <label className="block text-xs font-medium text-zinc-300 mb-1">{label}</label>
                <input
                  type={type ?? "text"}
                  value={value}
                  onChange={(e) => set(e.target.value)}
                  placeholder={placeholder}
                  required={label.endsWith("*")}
                  className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
                />
              </div>
            ))}
          </div>
        </section>

        {/* ── Team Members ── */}
        <section className="rounded-xl border border-zinc-700 bg-zinc-800/50 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-widest text-zinc-400">Team Members</h2>
              {selectedMembers.length > 0 && (
                <p className="text-xs text-zinc-500 mt-0.5">
                  {selectedMembers.length} selected
                  {profiledCount > 0 && (
                    <span className="ml-1.5 text-emerald-400">· {profiledCount} with profiles</span>
                  )}
                </p>
              )}
            </div>
            {selectedMembers.length > 0 && profiledCount < selectedMembers.length && (
              <span className="text-xs text-amber-400/80 flex items-center gap-1">
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                </svg>
                {selectedMembers.length - profiledCount} missing profiles
              </span>
            )}
          </div>

          <input
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            placeholder="Search members…"
            className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
          />

          {membersLoading ? (
            <p className="text-xs text-zinc-500 py-4 text-center">Loading workspace members…</p>
          ) : (
            <div className="grid grid-cols-1 gap-2 max-h-72 overflow-y-auto sm:grid-cols-2">
              {filteredMembers.map((m) => (
                <MemberCard
                  key={m.slackId}
                  member={m}
                  selected={!!selectedMembers.find((x) => x.slackId === m.slackId)}
                  profile={memberProfiles[m.slackId] ?? null}
                  onToggle={() => toggleMember(m)}
                  onEditProfile={() => setEditingMember(m)}
                />
              ))}
              {filteredMembers.length === 0 && (
                <p className="col-span-2 py-4 text-center text-xs text-zinc-500">No members found</p>
              )}
            </div>
          )}

          {/* Selected members summary with profile completeness */}
          {selectedMembers.length > 0 && (
            <div className="rounded-lg border border-zinc-700/50 bg-zinc-900/50 p-3 space-y-1.5">
              <p className="text-xs font-semibold text-zinc-400 uppercase tracking-widest mb-2">Selected Team</p>
              {selectedMembers.map((m) => {
                const p = memberProfiles[m.slackId];
                const hasProfile = p && (p.role || p.skills.length > 0 || p.experienceLevel);
                return (
                  <div key={m.slackId} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs text-zinc-300 truncate">{m.displayName || m.slackName}</span>
                      {hasProfile && (
                        <span className="text-xs text-zinc-500 truncate">{profileSummary(p!)}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingMember(m)}
                      className={`flex-shrink-0 text-xs px-2 py-0.5 rounded-full border transition-colors ${
                        hasProfile
                          ? "border-emerald-700/50 text-emerald-400 hover:bg-emerald-900/30"
                          : "border-amber-700/50 text-amber-400 hover:bg-amber-900/30"
                      }`}
                    >
                      {hasProfile ? "✓ Edit" : "+ Add profile"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ── Submit ── */}
        <button
          type="submit"
          disabled={submitting || !nameCheck?.available || selectedMembers.length === 0}
          className="w-full rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {submitting ? "Creating project…" : "Create Project"}
        </button>

        {/* ── Result ── */}
        {result && (
          <div className={`rounded-xl border p-4 text-sm ${result.ok ? "border-emerald-700 bg-emerald-900/30 text-emerald-300" : "border-red-700 bg-red-900/30 text-red-300"}`}>
            {result.ok ? (
              <>
                <p className="font-semibold">✓ {result.message}</p>
                <p className="mt-1 text-xs opacity-75">Channel ID: {result.channelId}</p>
              </>
            ) : (
              <p>✗ {result.message}</p>
            )}
          </div>
        )}
      </form>
    </>
  );
}

// Made with Bob
