"use client";

import { useState, useEffect } from "react";
import { useDebounce } from "../hooks/useDebounce";
import { projectApi, slackApi, type WorkspaceMember } from "../lib/api";
import ChannelSelect from "./ChannelSelect";

function MemberRow({ member }: { member: WorkspaceMember }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-zinc-700/60 bg-zinc-800/40 px-4 py-3 hover:border-zinc-600 hover:bg-zinc-800/60 hover:shadow-md transition-all">
      {member.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={member.avatar} alt={member.displayName} className="h-10 w-10 rounded-full flex-shrink-0 ring-2 ring-zinc-700" />
      ) : (
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 to-purple-700 text-sm font-bold text-white ring-2 ring-zinc-700">
          {(member.displayName || member.slackName)[0]?.toUpperCase()}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-zinc-100">{member.displayName || member.realName}</p>
        <p className="truncate text-xs text-zinc-400">@{member.slackName}</p>
        {member.title && <p className="truncate text-xs text-zinc-500 mt-0.5">{member.title}</p>}
      </div>
      <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
        <div className="flex gap-1">
          {member.isOwner && (
            <span className="rounded-full bg-purple-900/60 border border-purple-700/50 px-2 py-0.5 text-xs text-purple-300">Owner</span>
          )}
          {member.isAdmin && !member.isOwner && (
            <span className="rounded-full bg-amber-900/60 border border-amber-700/50 px-2 py-0.5 text-xs text-amber-300">Admin</span>
          )}
        </div>
        <span className="text-xs text-zinc-600 font-mono">{member.slackId}</span>
      </div>
    </div>
  );
}

function ChannelMembersList({
  channelId,
  channelName,
  allMembers,
}: {
  channelId: string;
  channelName: string;
  allMembers: WorkspaceMember[];
}) {
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!channelId.trim()) { setMemberIds([]); return; }
    setLoading(true);
    setError(null);
    slackApi
      .channelMembers(channelId.trim())
      .then((r) => setMemberIds(r.members))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [channelId]);

  if (!channelId.trim()) return null;

  // Enrich member IDs with workspace member data
  const enriched = memberIds.map((id) => allMembers.find((m) => m.slackId === id));

  return (
    <div className="rounded-xl border border-zinc-700/60 bg-zinc-800/20 p-5 space-y-3 shadow-lg">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-widest text-zinc-400">
          #{channelName || channelId}
        </p>
        {!loading && memberIds.length > 0 && (
          <span className="text-xs text-zinc-500">{memberIds.length} member{memberIds.length !== 1 ? "s" : ""}</span>
        )}
      </div>

      {loading && (
        <div className="flex items-center gap-2 py-2">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
          <span className="text-xs text-zinc-500">Loading members…</span>
        </div>
      )}
      {error && <p className="text-xs text-red-400">✗ {error}</p>}
      {!loading && !error && memberIds.length === 0 && (
        <p className="text-xs text-zinc-500 py-2">No members found in this channel</p>
      )}

      {memberIds.length > 0 && (
        <div className="space-y-2">
          {enriched.map((member, i) =>
            member ? (
              <MemberRow key={member.slackId} member={member} />
            ) : (
              <div key={memberIds[i]} className="flex items-center gap-3 rounded-xl border border-zinc-700/40 bg-zinc-800/20 px-4 py-3">
                <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-zinc-700 text-xs text-zinc-400">?</div>
                <div>
                  <p className="text-xs font-mono text-zinc-400">{memberIds[i]}</p>
                  <p className="text-xs text-zinc-600">Not in workspace list</p>
                </div>
              </div>
            )
          )}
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
  const [channelName, setChannelName] = useState("");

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
    <div className="h-full flex flex-col gap-6 pb-6">
      {/* Grid layout for sections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 flex-1 overflow-hidden">
        {/* Channel member lookup */}
        <div className="rounded-xl border border-zinc-700/60 bg-zinc-800/20 p-6 space-y-4 shadow-lg flex flex-col overflow-hidden">
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">Channel Members</h3>
          <p className="text-xs text-zinc-500 mt-0.5">Select a channel to see who's in it</p>
        </div>
        <ChannelSelect
          label="Select Channel"
          value={channelId}
          onChange={(id, name) => { setChannelId(id); setChannelName(name); }}
          placeholder="Pick a channel…"
        />
          <div className="flex-1 overflow-y-auto pr-2">
            <ChannelMembersList channelId={channelId} channelName={channelName} allMembers={members} />
          </div>
        </div>

        {/* Workspace member list */}
        <div className="space-y-4 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-zinc-200">Workspace Members</h3>
            {!loading && members.length > 0 && (
              <p className="text-xs text-zinc-500 mt-0.5">{members.length} members total</p>
            )}
          </div>
          </div>

          {/* Search */}
          <div className="relative flex-shrink-0">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
            </svg>
          </span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, @handle, email, or Slack ID…"
            className="w-full rounded-lg border border-zinc-600 bg-zinc-900 pl-9 pr-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/40 transition-colors"
          />
          </div>

          {error && (
          <div className="rounded-xl border border-red-700/60 bg-red-950/40 p-5 text-sm text-red-300 shadow-lg">
            ✗ {error}
          </div>
          )}

          {loading ? (
          <div className="flex items-center justify-center py-12">
            <span className="h-6 w-6 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
          </div>
          ) : (
            <div className="space-y-2 flex-1 overflow-y-auto pr-2">
            {filtered.length === 0 && search && (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="text-3xl mb-2 opacity-40">👤</div>
                <p className="text-sm text-zinc-500">No members matching &ldquo;{debouncedSearch}&rdquo;</p>
              </div>
            )}
            {filtered.length === 0 && !search && !loading && (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="text-3xl mb-2 opacity-40">👥</div>
                <p className="text-sm text-zinc-500">No workspace members found</p>
              </div>
            )}
            {filtered.map((m) => (
              <MemberRow key={m.slackId} member={m} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// 
