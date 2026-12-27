"use client";

import { useCallback, useEffect, useState } from "react";

type Story = {
  id: string;
  body: string;
  is_mine: boolean;
  expires_at: string | null;
  author: { username: string | null; display_name: string | null };
};

export function StoriesClient() {
  const [stories, setStories] = useState<Story[] | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);

  const load = useCallback(async (preserveLocal = false) => {
    let response: Response;
    try {
      response = await fetch("/api/stories", { cache: "no-store" });
    } catch {
      setError("Stories could not load. Check your connection and try again.");
      setStories([]);
      return;
    }
    if (!response.ok) {
      setError("Stories could not load. Try again.");
      setStories([]);
      return;
    }
    try {
      const data = (await response.json()) as { stories: Story[] };
      setStories((current) => {
        if (!preserveLocal || !current) return data.stories;
        const serverIds = new Set(data.stories.map((story) => story.id));
        const localOnly = current.filter((story) => !serverIds.has(story.id));
        return [...localOnly, ...data.stories];
      });
    } catch {
      setError("Stories could not load. Try again.");
      setStories([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(id: string) {
    const response = await fetch(`/api/stories/${id}`, { method: "DELETE" });
    if (!response.ok) {
      setError("Story could not be deleted. Try again.");
      return;
    }
    await load();
  }

  async function report(id: string) {
    let response: Response;
    try {
      response = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_type: "story", target_id: id, reason: "other" }),
      });
    } catch {
      setNotice(null);
      setError("Report could not be sent. Check your connection and try again.");
      return;
    }
    if (response.ok) {
      setError(null);
      setNotice("Report sent to moderators.");
    } else {
      setNotice(null);
      setError("Report could not be sent. Try again.");
    }
  }

  async function submit() {
    const body = draft.trim();
    if (!body || posting) return;
    setPosting(true);
    setError(null);
    setNotice(null);
    let response: Response;
    try {
      response = await fetch("/api/stories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
    } catch {
      setPosting(false);
      setError("Story could not be published. Check your connection and try again.");
      return;
    }
    setPosting(false);
    if (!response.ok) {
      setError(
        response.status === 422
          ? "Stories cannot include email addresses or phone numbers."
          : "Story could not be published. Try again.",
      );
      return;
    }
    const data = (await response.json().catch(() => null)) as { story?: Story } | null;
    if (data?.story) {
      const created = data.story;
      setStories((current) => [
        created,
        ...(current ?? []).filter((story) => story.id !== created.id),
      ]);
    }
    setDraft("");
    setError(null);
    setNotice("Story published.");
    await load(true);
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8">
      <h1 className="text-3xl font-semibold tracking-tight text-ink">Stories</h1>
      <p className="mt-2 text-sm text-muted-soft">Text stories are visible to every signed-in member and disappear after 24 hours.</p>
      <div className="mt-6 rounded-2xl border border-line-cool bg-surface-warm p-4">
        <label className="text-sm font-medium text-ink" htmlFor="story-body">
          Share a story
        </label>
        <textarea
          id="story-body"
          className="mt-2 w-full resize-y rounded-xl border border-line-cool p-3 text-base text-ink"
          rows={3}
          maxLength={500}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="What is happening today?"
        />
        <div className="mt-3 flex items-center justify-between">
          <span className="text-xs text-muted-soft">{draft.length}/500</span>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={posting || draft.trim().length === 0}
            className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:opacity-50"
          >
            {posting ? "Posting..." : "Post story"}
          </button>
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="mt-3 text-sm text-success">
            {notice}
          </p>
        ) : null}
      </div>
      {stories === null ? (
        <p className="mt-8 text-sm text-muted-soft">Loading stories...</p>
      ) : stories.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-dashed border-line-cool p-6 text-center text-sm text-muted-soft">
          No stories right now. Yours can be the first.
        </p>
      ) : (
        <ul className="mt-8 space-y-4">
          {stories.map((story) => (
            <li key={story.id} className="rounded-2xl border border-line-cool bg-surface-warm p-5">
              <p className="text-sm font-semibold text-ink">
                {story.author.display_name ?? story.author.username ?? "Ahoya member"}
                {story.author.username ? (
                  <span className="ml-2 font-normal text-muted-soft">@{story.author.username}</span>
                ) : null}
              </p>
              <p className="mt-2 whitespace-pre-wrap text-base leading-7 text-ink">{story.body}</p>
              <div className="mt-3 flex gap-3 text-xs font-medium text-muted-soft">
                {story.is_mine ? (
                  <button type="button" onClick={() => void remove(story.id)} className="hover:text-brand">
                    Delete
                  </button>
                ) : (
                  <button type="button" onClick={() => void report(story.id)} className="hover:text-brand">
                    Report
                  </button>
                )}
              </div>
              {story.expires_at ? (
                <p className="mt-3 text-xs text-muted-soft">
                  Disappears {new Date(story.expires_at).toLocaleString()}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
