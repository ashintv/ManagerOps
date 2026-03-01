"use client";

import { useState, useRef } from "react";
import { agentApi, type IngestResponse } from "../lib/api";

export default function IngestDocument() {
  const [channelId, setChannelId] = useState("");
  const [filename, setFilename] = useState("");
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<IngestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  /** Read a dropped / selected file into the textarea */
  const handleFile = (file: File) => {
    setFilename(file.name);
    const reader = new FileReader();
    reader.onload = (e) => setContent((e.target?.result as string) ?? "");
    reader.readAsText(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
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

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Channel ID */}
      <div>
        <label className="block text-xs font-medium text-zinc-300 mb-1">
          Slack Channel ID *
        </label>
        <input
          value={channelId}
          onChange={(e) => setChannelId(e.target.value)}
          placeholder="C0AHB41FU79"
          required
          className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
        />
        <p className="mt-1 text-xs text-zinc-500">
          The document will be scoped to this channel in Milvus.
        </p>
      </div>

      {/* File drop zone */}
      <div
        onDrop={handleDrop}
        onDragOver={(e) => e.preventDefault()}
        onClick={() => fileRef.current?.click()}
        className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-zinc-600 bg-zinc-800/40 py-8 text-center transition-colors hover:border-indigo-500 hover:bg-zinc-800/70"
      >
        <input ref={fileRef} type="file" accept=".md,.txt,.rst,.json,.yaml,.yml" className="hidden" onChange={handleFileInput} />
        <p className="text-sm text-zinc-400">
          {filename ? (
            <span className="font-medium text-indigo-300">📄 {filename}</span>
          ) : (
            <>Drop a file here or <span className="text-indigo-400 underline">browse</span></>
          )}
        </p>
        <p className="mt-1 text-xs text-zinc-600">.md · .txt · .rst · .json · .yaml</p>
      </div>

      {/* Filename override */}
      <div>
        <label className="block text-xs font-medium text-zinc-300 mb-1">Filename *</label>
        <input
          value={filename}
          onChange={(e) => setFilename(e.target.value)}
          placeholder="README.md"
          required
          className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none"
        />
      </div>

      {/* Content textarea */}
      <div>
        <label className="block text-xs font-medium text-zinc-300 mb-1">
          Content *{" "}
          <span className="text-zinc-500 font-normal">({content.length.toLocaleString()} chars)</span>
        </label>
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={10}
          required
          placeholder="Paste your document content here, or drop a file above…"
          className="w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none resize-y font-mono"
        />
      </div>

      {/* Submit */}
      <button
        type="submit"
        disabled={loading || !channelId.trim() || !filename.trim() || !content.trim()}
        className="w-full rounded-xl bg-indigo-600 py-3 text-sm font-semibold text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {loading ? "Ingesting…" : "Ingest Document"}
      </button>

      {/* Result */}
      {result && (
        <div className="rounded-xl border border-emerald-700 bg-emerald-900/30 p-4 text-sm text-emerald-300">
          <p className="font-semibold">✓ {result.message}</p>
          <p className="mt-1 text-xs opacity-75">
            Doc ID: <span className="font-mono">{result.docId}</span>
          </p>
          <p className="text-xs opacity-75">
            File: {result.filename} → channel {result.channelId}
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-700 bg-red-900/30 p-4 text-sm text-red-300">
          ✗ {error}
        </div>
      )}
    </form>
  );
}

// Made with Bob
