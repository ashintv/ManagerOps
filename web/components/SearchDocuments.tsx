"use client";

import { useState, useEffect } from "react";
import { useDebounce } from "../hooks/useDebounce";
import { agentApi, type SearchResult } from "../lib/api";
import ChannelSelect from "./ChannelSelect";

function ScoreBadge({ score }: { score: number }) {
  const pct = Math.round(score * 100);
  const color =
    score > 0.7
      ? "bg-emerald-900/50 text-emerald-300 border-emerald-700/50"
      : score > 0.4
      ? "bg-yellow-900/50 text-yellow-300 border-yellow-700/50"
      : "bg-zinc-800 text-zinc-400 border-zinc-700";
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-mono font-semibold ${color}`}>
      {pct}%
    </span>
  );
}

function ResultCard({ result, index }: { result: SearchResult; index: number }) {
  const [expanded, setExpanded] = useState(false);
  const preview = result.text.slice(0, 240);
  const hasMore = result.text.length > 240;

  return (
    <div className="group rounded-xl border border-zinc-700/60 bg-zinc-800/40 p-5 space-y-3 hover:border-zinc-600 hover:shadow-md transition-all">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex-shrink-0 flex h-6 w-6 items-center justify-center rounded-full bg-zinc-700 text-xs font-bold text-zinc-300">
            {index + 1}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-zinc-100">{result.filename}</p>
            <p className="text-xs text-zinc-500">
              chunk <span className="font-mono">#{result.chunkIdx}</span>
              {" · "}
              <span className="font-mono">{result.docId.slice(0, 8)}…</span>
            </p>
          </div>
        </div>
        <ScoreBadge score={result.score} />
      </div>

      {/* Content */}
      <div className="rounded-lg bg-zinc-900/60 px-3 py-2.5">
        <p className="text-xs leading-relaxed text-zinc-300 whitespace-pre-wrap font-mono">
          {expanded ? result.text : preview}
          {hasMore && !expanded && (
            <span className="text-zinc-600">…</span>
          )}
        </p>
      </div>

      {hasMore && (
        <button
          onClick={() => setExpanded((v) => !v)}
          className="text-xs text-indigo-400 hover:text-indigo-300 transition-colors"
        >
          {expanded ? "▲ Show less" : "▼ Show more"}
        </button>
      )}
    </div>
  );
}

export default function SearchDocuments() {
  const [query, setQuery] = useState("");
  const [channelId, setChannelId] = useState("");
  const [topK, setTopK] = useState(5);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);

  const debouncedQuery = useDebounce(query, 600);

  useEffect(() => {
    if (!debouncedQuery.trim()) {
      setResults([]);
      setSearched(false);
      return;
    }

    setLoading(true);
    setError(null);

    agentApi
      .search(debouncedQuery, channelId.trim() || undefined, topK)
      .then((r) => {
        setResults(r.results);
        setSearched(true);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
        setSearched(true);
      })
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery, channelId, topK]);

  return (
    <div className="h-full flex flex-col gap-6 pb-6">
      {/* Search controls */}
      <div className="flex-shrink-0 space-y-6">
        {/* Search bar */}
        <div>
        <label className="block text-xs font-medium text-zinc-300 mb-1.5">Search Query</label>
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
            </svg>
          </span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="What does this project do? How is auth handled?"
            className="w-full rounded-lg border border-zinc-600 bg-zinc-900 pl-9 pr-10 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/40 transition-colors"
          />
          {loading && (
            <span className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
          )}
          {!loading && query && (
            <button
              type="button"
              onClick={() => { setQuery(""); setResults([]); setSearched(false); }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 transition-colors"
            >
              ✕
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-zinc-600">Results update automatically · 600ms debounce</p>
        </div>

        {/* Filters row */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {/* Channel filter */}
        <ChannelSelect
          label="Filter by Channel"
          value={channelId}
          onChange={(id) => { setChannelId(id); setResults([]); setSearched(false); }}
          placeholder="All channels"
          hint="Leave unselected to search across all channels"
        />

        {/* Top K */}
        <div>
          <label className="block text-xs font-medium text-zinc-300 mb-1.5">Results per query</label>
          <div className="flex gap-2">
            {[3, 5, 10, 20].map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setTopK(k)}
                className={`flex-1 rounded-lg border py-2 text-xs font-semibold transition-colors ${
                  topK === k
                    ? "border-indigo-500 bg-indigo-600/20 text-indigo-300"
                    : "border-zinc-700 bg-zinc-800/40 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200"
                }`}
              >
                {k}
              </button>
            ))}
          </div>
        </div>
        </div>

        {/* Status bar */}
        {searched && !loading && (
        <div className="flex items-center justify-between text-xs text-zinc-500 border-b border-zinc-800 pb-3">
          <span>
            {results.length > 0
              ? `${results.length} result${results.length !== 1 ? "s" : ""} for "${debouncedQuery}"`
              : `No results for "${debouncedQuery}"`}
            {channelId && ` in #${channelId}`}
          </span>
          {results.length > 0 && (
            <span>
              Best match: <span className="font-mono">{Math.round((results[0]?.score ?? 0) * 100)}%</span>
            </span>
          )}
        </div>
        )}

        {/* Error */}
        {error && (
        <div className="rounded-xl border border-red-700/60 bg-red-950/40 p-5 flex items-start gap-3 shadow-lg">
          <span className="text-red-400 flex-shrink-0">✗</span>
          <p className="text-sm text-red-300">{error}</p>
        </div>
        )}
      </div>

      {/* Results - scrollable area */}
      <div className="flex-1 overflow-y-auto pr-2">
        {results.length > 0 && (
        <div className="space-y-3">
          {results.map((r, i) => (
            <ResultCard key={`${r.docId}-${r.chunkIdx}-${i}`} result={r} index={i} />
          ))}
        </div>
        )}

        {/* Empty state */}
        {!query && (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="text-4xl mb-3 opacity-40">🔍</div>
          <p className="text-sm text-zinc-500">Type a query above to search ingested documents</p>
          <p className="text-xs text-zinc-600 mt-1">Optionally filter by channel to narrow results</p>
        </div>
        )}

        {searched && !loading && results.length === 0 && !error && (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <div className="text-4xl mb-3 opacity-40">📭</div>
          <p className="text-sm text-zinc-500">No results found for &ldquo;{debouncedQuery}&rdquo;</p>
          <p className="text-xs text-zinc-600 mt-1">Try a different query or ingest more documents</p>
        </div>
        )}
      </div>
    </div>
  );
}

// 
