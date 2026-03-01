"use client";

import { useState, useEffect } from "react";
import { useDebounce } from "../hooks/useDebounce";
import { agentApi, type SearchResult } from "../lib/api";

function ScoreBadge({ score }: { score: number }) {
  const pct = Math.round(score * 100);
  const color =
    score > 0.7 ? "text-emerald-400" : score > 0.4 ? "text-yellow-400" : "text-zinc-400";
  return <span className={`text-xs font-mono ${color}`}>{pct}%</span>;
}

function ResultCard({ result }: { result: SearchResult }) {
  const [expanded, setExpanded] = useState(false);
  const preview = result.text.slice(0, 200);
  const hasMore = result.text.length > 200;

  return (
    <div className="rounded-xl border border-zinc-700 bg-zinc-800/50 p-4 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-zinc-100">{result.filename}</p>
          <p className="text-xs text-zinc-500">
            chunk #{result.chunkIdx} · doc <span className="font-mono">{result.docId.slice(0, 8)}…</span>
          </p>
        </div>
        <ScoreBadge score={result.score} />
      </div>
      <p className="text-xs leading-relaxed text-zinc-300 whitespace-pre-wrap">
        {expanded ? result.text : preview}
        {hasMore && !expanded && "…"}
      </p>
      {hasMore && (
        <button
          onClick={() => setExpanded((v) => !v)}
          className="text-xs text-indigo-400 hover:text-indigo-300"
        >
          {expanded ? "Show less" : "Show more"}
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
  }, [debouncedQuery, topK]);

  return (
    <div className="space-y-5">
      {/* Controls */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {/* Query */}
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-zinc-300 mb-1">Search Query</label>
          <div className="relative">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="What does this project do?"
              className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 pr-8 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
            />
            {loading && (
              <span className="absolute right-2.5 top-2.5 h-4 w-4 animate-spin rounded-full border-2 border-indigo-500 border-t-transparent" />
            )}
          </div>
        </div>

        {/* Top K */}
        <div>
          <label className="block text-xs font-medium text-zinc-300 mb-1">Top K</label>
          <select
            value={topK}
            onChange={(e) => setTopK(Number(e.target.value))}
            className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
          >
            {[3, 5, 10, 20].map((k) => (
              <option key={k} value={k}>{k} results</option>
            ))}
          </select>
        </div>
      </div>

      {/* Channel filter */}
      <div>
        <label className="block text-xs font-medium text-zinc-300 mb-1">
          Filter by Channel ID{" "}
          <span className="text-zinc-500 font-normal">(optional — leave blank to search all)</span>
        </label>
        <input
          value={channelId}
          onChange={(e) => setChannelId(e.target.value)}
          placeholder="C0AHB41FU79"
          className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
        />
      </div>

      {/* Results */}
      {error && (
        <div className="rounded-xl border border-red-700 bg-red-900/30 p-4 text-sm text-red-300">
          ✗ {error}
        </div>
      )}

      {searched && !loading && results.length === 0 && !error && (
        <p className="text-center text-sm text-zinc-500 py-8">No results found for &ldquo;{debouncedQuery}&rdquo;</p>
      )}

      {results.length > 0 && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-500">{results.length} result{results.length !== 1 ? "s" : ""}</p>
          {results.map((r, i) => (
            <ResultCard key={`${r.docId}-${r.chunkIdx}-${i}`} result={r} />
          ))}
        </div>
      )}

      {!query && (
        <p className="text-center text-sm text-zinc-600 py-8">
          Type a query above — results appear automatically after 600ms
        </p>
      )}
    </div>
  );
}

// Made with Bob
