"use client";

import { useCallback, useEffect, useState } from "react";

type Block = { username: string | null; display_name: string | null };
type Report = {
  id: string;
  target_type: string;
  target_id: string;
  reason: string;
  note: string;
  status: string;
  created_at: string | null;
  reported_username?: string | null;
  target_excerpt?: string;
};

export function SafetyClient() {
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    let blockResponse: Response;
    try {
      blockResponse = await fetch("/api/blocks", { cache: "no-store" });
    } catch {
      setBlocks([]);
      setReports(null);
      setError("Safety settings could not load. Check your connection and try again.");
      return;
    }
    if (blockResponse.ok) {
      try {
        const data = (await blockResponse.json()) as { blocks: Block[] };
        setBlocks(data.blocks);
      } catch {
        setBlocks([]);
        setError("Blocked members could not load. Try again.");
      }
    } else {
      setBlocks([]);
      setError("Blocked members could not load. Try again.");
    }
    let reportResponse: Response;
    try {
      reportResponse = await fetch("/api/moderation/reports", { cache: "no-store" });
    } catch {
      setReports(null);
      setError("Moderator queue could not load. Check your connection and try again.");
      return;
    }
    if (reportResponse.ok) {
      try {
        const data = (await reportResponse.json()) as { reports: Report[] };
        setReports(data.reports);
      } catch {
        setReports(null);
        setError("Moderator queue could not load. Try again.");
      }
    } else {
      setReports(null);
      // 403 is the normal non-moderator response; anything else is a failure.
      if (reportResponse.status !== 403) {
        setError("Moderator queue could not load. Try again.");
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function unblock(username: string) {
    const response = await fetch(`/api/blocks/${username}`, { method: "DELETE" });
    if (!response.ok) {
      setError("Unblock failed. Try again.");
      return;
    }
    await load();
  }

  async function review(id: string, status: "resolved" | "dismissed") {
    const response = await fetch(`/api/moderation/reports/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!response.ok) {
      setError("Review failed. Try again.");
      return;
    }
    await load();
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8">
      <h1 className="text-3xl font-semibold tracking-tight text-ink">Safety</h1>
      <p className="mt-2 text-sm text-muted-soft">
        Blocked members disappear from your feed and cannot message you. Reports go to
        moderators for review.
      </p>
      {error ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <h2 className="mt-8 text-lg font-semibold text-ink">Blocked members</h2>
      {blocks === null ? (
        <p className="mt-3 text-sm text-muted-soft">Loading...</p>
      ) : blocks.length === 0 ? (
        <p className="mt-3 rounded-2xl border border-dashed border-line-cool p-6 text-center text-sm text-muted-soft">
          You have not blocked anyone.
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {blocks.map((block) => (
            <li
              key={block.username ?? "member"}
              className="flex items-center justify-between rounded-2xl border border-line-cool bg-surface-warm p-4"
            >
              <span className="text-sm font-medium text-ink">
                {block.display_name ?? block.username} @{block.username}
              </span>
              {block.username ? (
                <button
                  type="button"
                  onClick={() => void unblock(block.username as string)}
                  className="rounded-full border border-line-cool px-4 py-1.5 text-sm font-medium text-ink hover:text-brand"
                >
                  Unblock
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {reports !== null ? (
        <>
          <h2 className="mt-10 text-lg font-semibold text-ink">Moderator queue</h2>
          {reports.length === 0 ? (
            <p className="mt-3 text-sm text-muted-soft">No open reports.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {reports.map((report) => (
                <li key={report.id} className="rounded-2xl border border-line-cool bg-surface-warm p-4">
                  <p className="text-sm font-medium text-ink">
                    {report.target_type} report: {report.reason}
                    {report.reported_username ? ` about @${report.reported_username}` : ""}
                  </p>
                  {report.target_excerpt ? (
                    <p className="mt-1 whitespace-pre-wrap text-sm text-ink">
                      {report.target_excerpt}
                    </p>
                  ) : null}
                  {report.note ? (
                    <p className="mt-1 text-sm text-muted-soft">{report.note}</p>
                  ) : null}
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => void review(report.id, "resolved")}
                      className="rounded-full bg-brand px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-hover"
                    >
                      Resolve
                    </button>
                    <button
                      type="button"
                      onClick={() => void review(report.id, "dismissed")}
                      className="rounded-full border border-line-cool px-4 py-1.5 text-sm font-medium text-ink hover:text-brand"
                    >
                      Dismiss
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}
