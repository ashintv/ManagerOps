"use client";

import { useChannels } from "../hooks/useChannels";

interface Props {
  value: string;
  onChange: (id: string, name: string) => void;
  required?: boolean;
  placeholder?: string;
  label?: string;
  hint?: string;
  className?: string;
}

export default function ChannelSelect({
  value,
  onChange,
  required = false,
  placeholder = "Select a channel…",
  label,
  hint,
  className = "",
}: Props) {
  const { channels, loading, error } = useChannels();

  return (
    <div className={className}>
      {label && (
        <label className="block text-xs font-medium text-zinc-300 mb-1.5">
          {label}
          {required && <span className="ml-1 text-red-400">*</span>}
        </label>
      )}

      <div className="relative">
        {/* Channel icon */}
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 text-sm">
          #
        </span>

        <select
          value={value}
          required={required}
          disabled={loading}
          onChange={(e) => {
            const selected = channels.find((c) => c.id === e.target.value);
            onChange(e.target.value, selected?.name ?? "");
          }}
          className="w-full appearance-none rounded-lg border border-zinc-600 bg-zinc-900 pl-7 pr-9 py-2.5 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/40 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          <option value="" disabled>
            {loading ? "Loading channels…" : error ? "Failed to load channels" : placeholder}
          </option>
          {channels.map((ch) => (
            <option key={ch.id} value={ch.id}>
              #{ch.name}
              {ch.num_members > 0 ? ` (${ch.num_members})` : ""}
              {ch.is_private ? " 🔒" : ""}
            </option>
          ))}
        </select>

        {/* Chevron */}
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500">
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </span>
      </div>

      {/* Selected channel ID badge */}
      {value && (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-zinc-500">
          <span className="font-mono bg-zinc-800 rounded px-1.5 py-0.5 text-zinc-400">{value}</span>
          <span>·</span>
          <span>{channels.find((c) => c.id === value)?.num_members ?? 0} members</span>
        </p>
      )}

      {hint && !value && (
        <p className="mt-1 text-xs text-zinc-500">{hint}</p>
      )}

      {error && (
        <p className="mt-1 text-xs text-red-400">⚠ {error}</p>
      )}
    </div>
  );
}

// Made with Bob