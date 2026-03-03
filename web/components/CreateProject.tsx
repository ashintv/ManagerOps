"use client";

import { useState, useEffect, useCallback } from "react";
import { useDebounce } from "../hooks/useDebounce";
import { projectApi, type WorkspaceMember, type CreateProjectInput } from "../lib/api";

// ─── Sub-components ───────────────────────────────────────────────────────────

function Badge({ text, onRemove }: { text: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-900/60 px-2.5 py-0.5 text-xs font-medium text-indigo-200">
      {text}
      <button onClick={onRemove} className="ml-0.5 text-indigo-400 hover:text-white">×</button>
    </span>
  );
}

function MemberCard({
  member,
  selected,
  onToggle,
}: {
  member: WorkspaceMember;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`flex items-center gap-1.5 rounded-md border p-1.5 text-left transition-all h-[42px] ${
        selected
          ? "border-indigo-500 bg-indigo-900/40"
          : "border-zinc-700 bg-zinc-800/50 hover:border-zinc-500"
      }`}
    >
      {member.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={member.avatar} alt={member.displayName} className="h-6 w-6 rounded-full flex-shrink-0" />
      ) : (
        <div className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-700 text-[10px] font-bold text-white flex-shrink-0">
          {(member.displayName || member.slackName)[0]?.toUpperCase()}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[11px] font-medium text-zinc-100 leading-tight">{member.displayName || member.realName}</p>
        <p className="truncate text-[9px] text-zinc-400 leading-tight">@{member.slackName}</p>
      </div>
      {selected && <span className="text-indigo-400 text-xs flex-shrink-0">✓</span>}
    </button>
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
  const [memberSearch, setMemberSearch] = useState("");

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
    setSelectedMembers((prev) =>
      prev.find((x) => x.slackId === m.slackId)
        ? prev.filter((x) => x.slackId !== m.slackId)
        : [...prev, m]
    );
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
      users: selectedMembers.map((m) => ({
        slackId: m.slackId,
        slackName: m.slackName,
        name: m.displayName,
        email: m.email,
        timezone: m.timezone,
      })),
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

  return (
    <form onSubmit={handleSubmit} className="h-full flex flex-col gap-6 pb-6">
      {/* Grid layout for sections */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 overflow-hidden">
        {/* Left column - Project Metadata & GitHub */}
        <div className="lg:col-span-2 space-y-6 overflow-y-auto pr-2">
          {/* ── Project Metadata ── */}
          <section className="rounded-xl border border-zinc-700 bg-zinc-800/50 p-6 space-y-4 shadow-lg">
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
          <section className="rounded-xl border border-zinc-700 bg-zinc-800/50 p-6 space-y-4 shadow-lg">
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
        </div>

        {/* Right column - Team Members (scrollable) */}
        <section className="rounded-xl border border-zinc-700 bg-zinc-800/50 p-6 space-y-3 shadow-lg flex flex-col overflow-hidden">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-widest text-zinc-400">Team Members</h2>
          <span className="text-xs text-zinc-500">{selectedMembers.length} selected</span>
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
          <div className="grid grid-cols-2 gap-2 overflow-y-auto pr-2 flex-1">
            {filteredMembers.map((m) => (
              <MemberCard
                key={m.slackId}
                member={m}
                selected={!!selectedMembers.find((x) => x.slackId === m.slackId)}
                onToggle={() => toggleMember(m)}
              />
            ))}
            {filteredMembers.length === 0 && (
              <p className="col-span-2 py-4 text-center text-xs text-zinc-500">No members found</p>
            )}
          </div>
        )}
        </section>
      </div>

      {/* ── Submit & Result ── */}
      <div className="flex-shrink-0 space-y-4">
        <button
        type="submit"
        disabled={submitting || !nameCheck?.available || selectedMembers.length === 0}
        className="w-full rounded-xl bg-indigo-600 py-3.5 text-base font-semibold text-white transition-all hover:bg-indigo-500 hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.99]"
      >
        {submitting ? "Creating project…" : "Create Project"}
        </button>

        {/* ── Result ── */}
        {result && (
        <div className={`rounded-xl border p-5 text-sm shadow-lg ${result.ok ? "border-emerald-700 bg-emerald-900/30 text-emerald-300" : "border-red-700 bg-red-900/30 text-red-300"}`}>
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
      </div>
    </form>
  );
}

// 
