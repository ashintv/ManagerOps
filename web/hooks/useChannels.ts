"use client";

import { useState, useEffect } from "react";
import { slackApi, type SlackChannel } from "../lib/api";

export function useChannels() {
  const [channels, setChannels] = useState<SlackChannel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    slackApi
      .channels()
      .then((r) => setChannels(r.channels))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, []);

  return { channels, loading, error };
}

// Made with Bob