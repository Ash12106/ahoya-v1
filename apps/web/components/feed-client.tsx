"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Post = {
  id: string;
  body: string;
  created_at: string | null;
  author: { username: string | null; display_name: string | null };
};

export function FeedClient() {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);

  const load = useCallback(async (preserveLocal = false) => {
    let response: Response;
    try {
      response = await fetch("/api/posts", { cache: "no-store" });
    } catch {
      setError("Feed could not load. Check your connection and try again.");
      setPosts([]);
      return;
    }
    if (!response.ok) {
      setError("Feed could not load. Try again.");
      setPosts([]);
      return;
    }
    try {
      const data = (await response.json()) as { posts: Post[] };
      // A refresh right after posting can race replication/cache and miss
      // the new post; keep locally confirmed posts the list has not caught
      // up with yet instead of making the post vanish until reload.
      setPosts((current) => {
        if (!preserveLocal || !current) return data.posts;
        const serverIds = new Set(data.posts.map((post) => post.id));
        const localOnly = current.filter((post) => !serverIds.has(post.id));
        return [...localOnly, ...data.posts];
      });
    } catch {
      setError("Feed could not load. Try again.");
      setPosts([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function report(postId: string) {
    let response: Response;
    try {
      response = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_type: "post", target_id: postId, reason: "other" }),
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

  async function block(username: string) {
    const response = await fetch("/api/blocks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    });
    if (!response.ok) {
      setError("Block failed. Try again.");
      return;
    }
    await load();
  }

  async function submit() {
    const body = draft.trim();
    if (!body || posting) return;
    setPosting(true);
    setError(null);
    setNotice(null);
    let response: Response;
    try {
      response = await fetch("/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
    } catch {
      setPosting(false);
      setError("Post could not be published. Check your connection and try again.");
      return;
    }
    setPosting(false);
    if (!response.ok) {
      setError(
        response.status === 422
          ? "Posts cannot include email addresses or phone numbers."
          : response.status === 403
            ? "Finish your profile before posting."
            : "Post could not be published. Try again.",
      );
      return;
    }
    const data = (await response.json().catch(() => null)) as { post?: Post } | null;
    if (data?.post) {
      const created = data.post;
      setPosts((current) => [
        created,
        ...(current ?? []).filter((post) => post.id !== created.id),
      ]);
    }
    setDraft("");
    setNotice("Post published.");
    await load(true);
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8">
      <h1 className="text-3xl font-semibold tracking-tight text-ink">Feed</h1>
      <div className="mt-6 rounded-2xl border border-line-cool bg-surface-warm p-4">
        <label className="text-sm font-medium text-ink" htmlFor="post-body">
          Share something with the community
        </label>
        <textarea
          id="post-body"
          className="mt-2 w-full resize-y rounded-xl border border-line-cool p-3 text-base text-ink"
          rows={3}
          maxLength={500}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="What is happening in your community?"
        />
        <div className="mt-3 flex items-center justify-between">
          <span className="text-xs text-muted-soft">{draft.length}/500</span>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={posting || draft.trim().length === 0}
            className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:opacity-50"
          >
            {posting ? "Posting..." : "Post"}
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

      {posts === null ? (
        <p className="mt-8 text-sm text-muted-soft">Loading posts...</p>
      ) : posts.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-dashed border-line-cool p-6 text-center text-sm text-muted-soft">
          No posts yet. Yours can be the first.
        </p>
      ) : (
        <ul className="mt-8 space-y-4">
          {posts.map((post) => (
            <li key={post.id} className="rounded-2xl border border-line-cool bg-surface-warm p-5">
              <p className="text-sm font-semibold text-ink">
                {post.author.username ? (
                  <Link className="hover:text-brand" href={`/u/${post.author.username}`}>
                    {post.author.display_name ?? post.author.username}
                  </Link>
                ) : (
                  "Ahoya member"
                )}
                {post.author.username ? (
                  <span className="ml-2 font-normal text-muted-soft">@{post.author.username}</span>
                ) : null}
              </p>
              <p className="mt-2 whitespace-pre-wrap text-base leading-7 text-ink">{post.body}</p>
              <div className="mt-3 flex gap-3 text-xs font-medium text-muted-soft">
                <button type="button" onClick={() => void report(post.id)} className="hover:text-brand">
                  Report
                </button>
                {post.author.username ? (
                  <button
                    type="button"
                    onClick={() => void block(post.author.username as string)}
                    className="hover:text-brand"
                  >
                    Block author
                  </button>
                ) : null}
              </div>
              {post.created_at ? (
                <time className="mt-3 block text-xs text-muted-soft" dateTime={post.created_at}>
                  {new Date(post.created_at).toLocaleString()}
                </time>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
