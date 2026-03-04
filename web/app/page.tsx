"use client";

import { useState } from "react";
import CreateProject from "../components/CreateProject";
import IngestDocument from "../components/IngestDocument";
import SearchDocuments from "../components/SearchDocuments";
import SlackMembers from "../components/SlackMembers";
import UserOnboarding from "../components/UserOnboarding";

const TABS = [
  { id: "onboarding", label: "User Onboarding" },
  { id: "create", label: "Create Project" },
  { id: "ingest", label: "Ingest Document" },
  { id: "search", label: "Search Docs" },
  { id: "members", label: "Slack Members" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function Dashboard() {
  const [activeTab, setActiveTab] = useState<TabId>("onboarding");

  return (
    <div className="h-screen w-screen bg-zinc-950 text-zinc-100 flex flex-col">
      {/* ── Unified Navigation Bar ── */}
      <header className="border-b border-zinc-800/80 bg-zinc-900 backdrop-blur-xl flex-shrink-0 z-20 shadow-xl">
        <div className="px-8 py-4">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-4">
              <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-gradient-to-br from-indigo-600 to-purple-700 shadow-lg">
                <span className="text-xl font-bold text-white">M</span>
              </div>
              <div>
                <h1 className="text-lg font-bold tracking-tight text-zinc-50">M-ops Dashboard</h1>
                <p className="text-xs text-zinc-400">DevOps AI Assistant · Slack · GitHub · Milvus</p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-800/50 border border-zinc-700/50">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse shadow-lg shadow-emerald-400/50" />
                <span className="text-xs font-medium text-zinc-300">API Connected</span>
              </div>
              <div className="text-xs text-zinc-500 font-mono">localhost:3000</div>
            </div>
          </div>
          <nav className="flex gap-1 overflow-x-auto scrollbar-hide">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`relative whitespace-nowrap px-5 py-2.5 text-sm font-semibold rounded-lg transition-all ${
                  activeTab === tab.id
                    ? "bg-zinc-800 text-indigo-300 border border-zinc-700"
                    : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* ── Content ── */}
      <main className="flex-1 overflow-hidden px-8 py-6 bg-gradient-to-br from-zinc-950 via-zinc-950 to-zinc-900">
        <div className="max-w-7xl mx-auto h-full flex flex-col">
          {activeTab === "onboarding" && (
            <section className="flex flex-col h-full min-h-0">
              <div className="mb-5 flex-shrink-0">
                <h2 className="text-2xl font-bold text-zinc-50">
                  User Onboarding
                </h2>
                <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                  Create your account with Slack OTP verification. Complete your profile to get started with M-ops.
                </p>
              </div>
              <div className="flex-1 min-h-0 overflow-auto">
                <UserOnboarding />
              </div>
            </section>
          )}

          {activeTab === "create" && (
            <section className="flex flex-col h-full min-h-0">
              <div className="mb-5 flex-shrink-0">
                <h2 className="text-2xl font-bold text-zinc-50">
                  Create Project
                </h2>
                <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                  Set up a new project — creates a Slack channel, invites team members, and stores credentials.
                </p>
              </div>
              <div className="flex-1 min-h-0">
                <CreateProject />
              </div>
            </section>
          )}

          {activeTab === "ingest" && (
            <section className="flex flex-col h-full min-h-0">
              <div className="mb-5 flex-shrink-0">
                <h2 className="text-2xl font-bold text-zinc-50">
                  Ingest Document
                </h2>
                <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                  Upload a README, spec, or any text document. It will be chunked, embedded with{" "}
                  <code className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs text-indigo-300 font-mono">nomic-embed-text</code>{" "}
                  via Ollama, and stored in Milvus for semantic search.
                </p>
              </div>
              <div className="flex-1 min-h-0">
                <IngestDocument />
              </div>
            </section>
          )}

          {activeTab === "search" && (
            <section className="flex flex-col h-full min-h-0">
              <div className="mb-5 flex-shrink-0">
                <h2 className="text-2xl font-bold text-zinc-50">
                  Search Documents
                </h2>
                <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                  Semantic search over ingested project documents. Results update automatically as you type (600ms debounce).
                </p>
              </div>
              <div className="flex-1 min-h-0">
                <SearchDocuments />
              </div>
            </section>
          )}

          {activeTab === "members" && (
            <section className="flex flex-col h-full min-h-0">
              <div className="mb-5 flex-shrink-0">
                <h2 className="text-2xl font-bold text-zinc-50">
                  Slack Members
                </h2>
                <p className="mt-2 text-sm text-zinc-400 leading-relaxed">
                  Browse workspace members and look up who's in a specific channel.
                </p>
              </div>
              <div className="flex-1 min-h-0">
                <SlackMembers />
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

// 
