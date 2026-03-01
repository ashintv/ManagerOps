"use client";

import { useState } from "react";
import CreateProject from "../components/CreateProject";
import IngestDocument from "../components/IngestDocument";
import SearchDocuments from "../components/SearchDocuments";
import SlackMembers from "../components/SlackMembers";

const TABS = [
  { id: "create", label: "🚀 Create Project" },
  { id: "ingest", label: "📄 Ingest Document" },
  { id: "search", label: "🔍 Search Docs" },
  { id: "members", label: "👥 Slack Members" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<TabId>("create");

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* ── Header ── */}
      <header className="border-b border-zinc-800 bg-zinc-900/80 backdrop-blur sticky top-0 z-10">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="text-2xl">⚙️</span>
            <div>
              <h1 className="text-base font-bold tracking-tight text-zinc-50">M-ops</h1>
              <p className="text-xs text-zinc-500">DevOps AI Assistant</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-xs text-zinc-400">API: localhost:3000</span>
          </div>
        </div>
      </header>

      {/* ── Tab Bar ── */}
      <div className="border-b border-zinc-800 bg-zinc-900/50">
        <div className="mx-auto max-w-4xl px-6">
          <nav className="flex gap-1 overflow-x-auto">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`whitespace-nowrap px-4 py-3 text-sm font-medium transition-colors border-b-2 ${
                  activeTab === tab.id
                    ? "border-indigo-500 text-indigo-300"
                    : "border-transparent text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* ── Content ── */}
      <main className="mx-auto max-w-4xl px-6 py-8">
        {activeTab === "create" && (
          <section>
            <div className="mb-6">
              <h2 className="text-xl font-semibold text-zinc-50">Create Project</h2>
              <p className="mt-1 text-sm text-zinc-400">
                Set up a new project — creates a Slack channel, invites team members, and stores credentials.
              </p>
            </div>
            <CreateProject />
          </section>
        )}

        {activeTab === "ingest" && (
          <section>
            <div className="mb-6">
              <h2 className="text-xl font-semibold text-zinc-50">Ingest Document</h2>
              <p className="mt-1 text-sm text-zinc-400">
                Upload a README, spec, or any text document. It will be chunked, embedded with{" "}
                <code className="rounded bg-zinc-800 px-1 py-0.5 text-xs text-indigo-300">nomic-embed-text</code>{" "}
                via Ollama, and stored in Milvus for semantic search.
              </p>
            </div>
            <IngestDocument />
          </section>
        )}

        {activeTab === "search" && (
          <section>
            <div className="mb-6">
              <h2 className="text-xl font-semibold text-zinc-50">Search Documents</h2>
              <p className="mt-1 text-sm text-zinc-400">
                Semantic search over ingested project documents. Results update automatically as you type (600ms debounce).
              </p>
            </div>
            <SearchDocuments />
          </section>
        )}

        {activeTab === "members" && (
          <section>
            <div className="mb-6">
              <h2 className="text-xl font-semibold text-zinc-50">Slack Members</h2>
              <p className="mt-1 text-sm text-zinc-400">
                Browse workspace members and look up who's in a specific channel.
              </p>
            </div>
            <SlackMembers />
          </section>
        )}
      </main>
    </div>
  );
}

// Made with Bob
