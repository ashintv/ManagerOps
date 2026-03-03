"use client";

import { useState, useRef } from "react";
import { agentApi, type IngestResponse } from "../lib/api";
import ChannelSelect from "./ChannelSelect";

export default function IngestDocument() {
  const [channelId, setChannelId] = useState("");
  const [channelName, setChannelName] = useState("");
  const [filename, setFilename] = useState("");
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<IngestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = (file: File) => {
    setFilename(file.name);
    setResult(null);
    setError(null);
    const reader = new FileReader();
    reader.onload = (e) => setContent((e.target?.result as string) ?? "");
    reader.readAsText(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!channelId.trim() || !filename.trim() || !content.trim()) return;

    setLoading(true);
    setResult(null);
    setError(null);

    try {
      const r = await agentApi.ingest(channelId.trim(), filename.trim(), content);
      setResult(r);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const wordCount = content.trim().split(/\s+/).filter(Boolean).length;
  const charCount = content.length;

  return (
    <form onSubmit={handleSubmit} className="h-full flex flex-col gap-6 pb-6">
      {/* Grid layout for sections */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 flex-1">
        {/* Left column */}
        <div className="space-y-6">
          {/* Channel selector */}
          <ChannelSelect
        label="Target Channel"
        required
        value={channelId}
        onChange={(id, name) => { setChannelId(id); setChannelName(name); setResult(null); }}
        hint="The document will be scoped to this channel in Milvus."
          />

          {/* File drop zone */}
          <div>
        <label className="block text-xs font-medium text-zinc-300 mb-1.5">
          Document File <span className="text-zinc-500 font-normal">(optional — or paste below)</span>
        </label>
        <div
          onDrop={handleDrop}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onClick={() => fileRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed py-8 text-center transition-all ${
            dragging
              ? "border-indigo-400 bg-indigo-950/40 scale-[1.01]"
              : content
              ? "border-emerald-700 bg-emerald-950/20 hover:border-emerald-500"
              : "border-zinc-700 bg-zinc-800/30 hover:border-indigo-500 hover:bg-zinc-800/50"
          }`}
        >
          <input
            ref={fileRef}
            type="file"
            accept=".md,.txt,.rst,.json,.yaml,.yml,.ts,.js,.py,.go,.java,.cs,.cpp,.c,.html,.css"
            className="hidden"
            onChange={handleFileInput}
          />
          {content ? (
            <div className="space-y-1">
              <p className="text-sm font-medium text-emerald-300">✓ {filename || "File loaded"}</p>
              <p className="text-xs text-zinc-500">{charCount.toLocaleString()} chars · {wordCount.toLocaleString()} words</p>
              <p className="text-xs text-zinc-600">Click to replace</p>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="text-3xl mb-2">📄</div>
              <p className="text-sm text-zinc-300">
                Drop a file here or{" "}
                <span className="text-indigo-400 underline underline-offset-2">browse</span>
              </p>
              <p className="text-xs text-zinc-600">.md · .txt · .rst · .json · .yaml · .ts · .js · .py · …</p>
            </div>
          )}
        </div>
          </div>

          {/* Filename */}
          <div>
        <label className="block text-xs font-medium text-zinc-300 mb-1.5">
          Filename <span className="text-red-400">*</span>
        </label>
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 text-xs">📎</span>
          <input
            value={filename}
            onChange={(e) => setFilename(e.target.value)}
            placeholder="README.md"
            required
            className="w-full rounded-lg border border-zinc-600 bg-zinc-900 pl-8 pr-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/40 transition-colors"
          />
        </div>
          </div>
        </div>

        {/* Right column */}
        <div className="space-y-6">
          {/* Content textarea */}
          <div className="flex flex-col h-full">
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-xs font-medium text-zinc-300">
            Content <span className="text-red-400">*</span>
          </label>
          {content && (
            <span className="text-xs text-zinc-500">
              {charCount.toLocaleString()} chars · {wordCount.toLocaleString()} words
            </span>
          )}
        </div>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
              placeholder="Paste your document content here, or drop a file above…"
              className="w-full flex-1 rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500/40 resize-none font-mono leading-relaxed transition-colors"
            />
          </div>
        </div>
      </div>

      {/* Submit & Results */}
      <div className="flex-shrink-0 space-y-4">
        <button
        type="submit"
        disabled={loading || !channelId.trim() || !filename.trim() || !content.trim()}
        className="group relative w-full overflow-hidden rounded-xl bg-indigo-600 py-3.5 text-base font-semibold text-white transition-all hover:bg-indigo-500 hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.99]"
      >
        {loading ? (
          <span className="flex items-center justify-center gap-2">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
            Ingesting…
          </span>
        ) : (
          <span className="flex items-center justify-center gap-2">
            <span>⬆</span>
            Ingest into{channelName ? ` #${channelName}` : " channel"}
          </span>
        )}
        </button>

        {/* Success */}
        {result && (
        <div className="rounded-xl border border-emerald-700/60 bg-emerald-950/40 p-5 space-y-2 shadow-lg">
          <div className="flex items-center gap-2">
            <span className="text-emerald-400 text-lg">✓</span>
            <p className="text-sm font-semibold text-emerald-300">{result.message}</p>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-zinc-900/60 px-3 py-2">
              <p className="text-zinc-500 mb-0.5">Doc ID</p>
              <p className="font-mono text-zinc-300 truncate">{result.docId}</p>
            </div>
            <div className="rounded-lg bg-zinc-900/60 px-3 py-2">
              <p className="text-zinc-500 mb-0.5">Channel</p>
              <p className="font-mono text-zinc-300">#{channelName || result.channelId}</p>
            </div>
          </div>
          <p className="text-xs text-zinc-500">File: {result.filename}</p>
        </div>
        )}

        {/* Error */}
        {error && (
        <div className="rounded-xl border border-red-700/60 bg-red-950/40 p-5 flex items-start gap-3 shadow-lg">
          <span className="text-red-400 text-lg flex-shrink-0">✗</span>
          <p className="text-sm text-red-300">{error}</p>
        </div>
        )}
      </div>
    </form>
  );
}

// 
