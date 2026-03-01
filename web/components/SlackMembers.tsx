"use client";

import { useState, useEffect } from "react";
import { useDebounce } from "../hooks/useDebounce";
import { projectApi, slackApi, type WorkspaceMember } from "../lib/api";

function MemberRow({ member }: { member: WorkspaceMember }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-zinc-700 bg-zinc-800/40 px-4 py-3">
      {member.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={member.avatar} alt={member.displayName} className="h-9 w-9 rounded-full flex-shrink-0" />
      ) : (
        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-indigo-700 text-sm font-bold text-white">
          {(member.displayName || member.slackName)[0]?.toUpperCase()}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-zinc-100">{member.displayName || member.realName}</p>
        <p className="truncate text-xs text-zinc-400">@{member.slackName}</p>
        {member.title && <p className="truncate text-xs text-zinc-500">{member.title}</p>}
      </div>
      <div className="flex flex-col items-end gap-1 flex-shrink-0">
        {member.isAdmin && (
          <span className="rounded-full bg-amber-900/50 px-2 py-0.5 text-xs text-amber-300">Admin</span>
        )}
        {member.isOwner && (
          <span className="rounded-full bg-purple-900/50 px-2 py-0.5 text-xs text-purple-300">Owner</span>
        )}
        <span className="text-xs text-zinc-600 font-mono">{member.slackId}</span>
      </div>
    </div>
  );
}

function ChannelMembersList({ channelId }: { channelId: string }) {
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!channelId.trim()) return;
    setLoading(true);
    setError(null);
    slackApi
      .channelMembers(channelId.trim())
      .then((r) => setMemberIds(r.members))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [channelId]);

  if (!channelId.trim()) return null;

  return (
    <div className="mt-4 rounded-xl border border-zinc-700 bg-zinc-800/30 p-4 space-y-2">
      <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">
        Members in #{channelId}
      </p>
      {loading && <p className="text-xs text-zinc-500">Loading…</p>}
      {error && <p className="text-xs text-red-400">✗ {error}</p>}
      {!loading && !error && memberIds.length === 0 && (
        <p className="text-xs text-zinc-500">No members found</p>
      )}
      {memberIds.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {memberIds.map((id) => (
            <span key={id} className="rounded-full bg-zinc-700 px-2.5 py-0.5 text-xs font-mono text-zinc-300">
              {id}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function SlackMembers() {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [channelId, setChannelId] = useState("");

  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    setLoading(true);
    projectApi
      .workspaceMembers()
      .then((r) => setMembers(r.members))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, []);

  const filtered = members.filter(
    (m) =>
      m.displayName.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      m.slackName.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      m.slackId.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
      (m.email ?? "").toLowerCase().includes(debouncedSearch.toLowerCase())
  );

  return (
    <div className="space-y-5">
      {/* Search */}
      <div>
        <label className="block text-xs font-medium text-zinc-300 mb-1">
          Search Workspace Members
          {!loading && members.length > 0 && (
            <span className="ml-2 text-zinc-500 font-normal">({members.length} total)</span>
          )}
        </label>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Name, @handle, email, or Slack ID…"
          className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
        />
      </div>

      {/* Channel member lookup */}
      <div>
        <label className="block text-xs font-medium text-zinc-300 mb-1">
          Look up members in a channel
        </label>
        <input
          value={channelId}
          onChange={(e) => setChannelId(e.target.value)}
          placeholder="C0AHB41FU79"
          className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
        />
        <ChannelMembersList channelId={channelId} />
      </div>

      {/* Member list */}
      {error && (
        <div className="rounded-xl border border-red-700 bg-red-900/30 p-4 text-sm text-red-300">
          ✗ {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <span className="h-6 w-6 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.length === 0 && search && (
            <p className="text-center text-sm text-zinc-500 py-8">
              No members matching &ldquo;{debouncedSearch}&rdquo;
            </p>
          )}
          {filtered.map((m) => (
            <MemberRow key={m.slackId} member={m} />
          ))}
        </div>
      )}
    </div>
  );
}

// Made with Bob
