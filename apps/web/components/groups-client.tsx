"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Group = {
  id: string;
  name: string;
  description: string;
  member_count: number;
  is_member: boolean;
  is_owner: boolean;
};

type Post = {
  id: string;
  body: string;
  created_at: string | null;
  author: { username: string | null; display_name: string | null };
};

async function readJson<T>(response: Response): Promise<T | null> {
  if (!response.ok) return null;
  return (await response.json()) as T;
}

export function GroupsClient() {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [draft, setDraft] = useState("");
  const [rename, setRename] = useState<Record<string, string>>({});
  const [transfer, setTransfer] = useState<Record<string, string>>({});
  const openRequest = useRef(0);

  const load = useCallback(async (offset = 0, preserveLocal = false) => {
    let data: { groups: Group[] } | null;
    try {
      data = await readJson<{ groups: Group[] }>(
        await fetch(`/api/groups?limit=20&offset=${offset}`, { cache: "no-store" }),
      );
    } catch {
      data = null;
    }
    if (!data) {
      setError("Groups could not load. Try again.");
      if (offset === 0) setGroups([]);
      return;
    }
    setGroups((current) => {
      if (offset !== 0 && current) return [...current, ...data.groups];
      if (!preserveLocal || !current) return data.groups;
      const serverIds = new Set(data.groups.map((group) => group.id));
      const localOnly = current.filter((group) => !serverIds.has(group.id));
      return [...localOnly, ...data.groups];
    });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    if (busy || name.trim().length < 3) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    let response: Response;
    try {
      response = await fetch("/api/groups", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), description: description.trim() }),
      });
    } catch {
      setBusy(false);
      setError("Group could not be created. Try again.");
      return;
    }
    setBusy(false);
    if (!response.ok) {
      setError(
        response.status === 422
          ? "Group name and description cannot include email addresses or phone numbers."
          : response.status === 403
            ? "Finish your profile before creating a group."
            : "Group could not be created. Try again.",
      );
      return;
    }
    const data = (await response.json().catch(() => null)) as { group?: Group } | null;
    if (data?.group) {
      const created = data.group;
      setGroups((current) => [
        created,
        ...(current ?? []).filter((group) => group.id !== created.id),
      ]);
      setNotice(`Group "${created.name}" created. It is at the top of the list below.`);
    } else {
      setNotice("Group created. It is at the top of the list below.");
    }
    setName("");
    setDescription("");
    await load(0, true);
  }

  async function membership(group: Group) {
    setError(null);
    const action = group.is_member ? "leave" : "join";
    const response = await fetch(`/api/groups/${group.id}/${action}`, { method: "POST" });
    if (!response.ok) {
      setError(
        response.status === 409
          ? "Owners cannot leave their own group."
          : "Membership could not change. Try again.",
      );
      return;
    }
    if (action === "leave" && openId === group.id) setOpenId(null);
    await load();
  }

  async function ownerAction(group: Group, action: "rename" | "transfer" | "delete") {
    if (action === "delete" && !window.confirm(`Delete ${group.name} and all its posts?`)) return;
    if (
      action === "transfer" &&
      !window.confirm(`Transfer ${group.name} to @${(transfer[group.id] ?? "").trim()}?`)
    )
      return;
    setError(null);
    const init: RequestInit =
      action === "delete"
        ? { method: "DELETE" }
        : {
            method: action === "rename" ? "PATCH" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              action === "rename"
                ? { name: (rename[group.id] ?? "").trim() }
                : { username: (transfer[group.id] ?? "").trim() },
            ),
          };
    const path =
      action === "transfer" ? `/api/groups/${group.id}/transfer` : `/api/groups/${group.id}`;
    const response = await fetch(path, init);
    if (!response.ok) {
      setError(
        action === "transfer"
          ? "Transfer failed. The new owner must already be a member."
          : "Group update failed. Try again.",
      );
      return;
    }
    await load();
  }

  async function openPosts(group: Group, offset = 0, preserveLocal = false) {
    const ticket = ++openRequest.current;
    setOpenId(group.id);
    if (offset === 0) setDraft("");
    let data: { posts: Post[] } | null;
    try {
      data = await readJson<{ posts: Post[] }>(
        await fetch(`/api/groups/${group.id}/posts?limit=20&offset=${offset}`, {
          cache: "no-store",
        }),
      );
    } catch {
      data = null;
    }
    if (ticket !== openRequest.current) return;
    if (!data) {
      setError("Group posts could not load.");
      if (offset === 0) setPosts([]);
      return;
    }
    setPosts((current) => {
      if (offset !== 0) return [...current, ...data.posts];
      if (!preserveLocal) return data.posts;
      const serverIds = new Set(data.posts.map((item) => item.id));
      const localOnly = current.filter((item) => !serverIds.has(item.id));
      return [...localOnly, ...data.posts];
    });
  }

  async function post(group: Group) {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    let response: Response;
    try {
      response = await fetch(`/api/groups/${group.id}/posts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
    } catch {
      setBusy(false);
      setError("Post could not be published. Try again.");
      return;
    }
    setBusy(false);
    if (!response.ok) {
      setError(
        response.status === 422
          ? "Posts cannot include email addresses or phone numbers."
          : "Post could not be published. Try again.",
      );
      return;
    }
    const data = (await response.json().catch(() => null)) as { post?: Post } | null;
    if (data?.post) {
      const created = data.post;
      setPosts((current) => [
        created,
        ...current.filter((item) => item.id !== created.id),
      ]);
    }
    setDraft("");
    setNotice("Post published to the group.");
    await openPosts(group, 0, true);
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8">
      <h1 className="text-3xl font-semibold tracking-tight text-ink">Groups</h1>
      {notice ? (
        <p
          role="status"
          aria-live="polite"
          className="mt-4 rounded-2xl border border-success-line bg-success-surface p-4 text-sm font-medium text-success"
        >
          {notice}
        </p>
      ) : null}
      <div className="mt-6 rounded-2xl border border-line-cool bg-surface-warm p-4">
        <label className="text-sm font-medium text-ink" htmlFor="group-name">
          Start a group
        </label>
        <input
          id="group-name"
          className="mt-2 w-full rounded-xl border border-line-cool p-3 text-base text-ink"
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Group name"
        />
        <textarea
          aria-label="Group description"
          className="mt-3 w-full resize-y rounded-xl border border-line-cool p-3 text-base text-ink"
          rows={2}
          maxLength={280}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="What is this group for?"
        />
        <button
          type="button"
          onClick={() => void create()}
          disabled={busy || name.trim().length < 3}
          className="mt-3 rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:opacity-50"
        >
          Create group
        </button>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>

      {groups === null ? (
        <p className="mt-8 text-sm text-muted-soft">Loading groups...</p>
      ) : groups.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-dashed border-line-cool p-6 text-center text-sm text-muted-soft">
          No groups yet. Yours can be the first.
        </p>
      ) : (
        <ul className="mt-8 space-y-4">
          {groups.map((group) => (
            <li key={group.id} className="rounded-2xl border border-line-cool bg-surface-warm p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold text-ink">{group.name}</h2>
                  {group.description ? (
                    <p className="mt-1 text-sm leading-6 text-muted-soft">{group.description}</p>
                  ) : null}
                  <p className="mt-2 text-xs text-muted-soft">
                    {group.member_count} {group.member_count === 1 ? "member" : "members"}
                    {group.is_owner ? " · You own this group" : ""}
                  </p>
                </div>
                {group.is_owner ? null : (
                <button
                  type="button"
                  onClick={() => void membership(group)}
                  className="shrink-0 rounded-full border border-line-cool px-4 py-2 text-sm font-semibold text-ink transition hover:border-brand hover:text-brand"
                >
                  {group.is_member ? "Leave" : "Join"}
                </button>
                )}
              </div>
              {group.is_owner ? (
                <div className="mt-4 space-y-2 border-t border-line-cool pt-4">
                  <div className="flex gap-2">
                    <input
                      aria-label={`Rename ${group.name}`}
                      className="w-full rounded-xl border border-line-cool p-2 text-sm text-ink"
                      maxLength={60}
                      placeholder="New group name"
                      value={rename[group.id] ?? ""}
                      onChange={(event) =>
                        setRename((current) => ({ ...current, [group.id]: event.target.value }))
                      }
                    />
                    <button
                      type="button"
                      onClick={() => void ownerAction(group, "rename")}
                      className="shrink-0 rounded-full border border-line-cool px-4 py-2 text-sm font-semibold text-ink hover:text-brand"
                    >
                      Rename
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      aria-label={`Transfer ${group.name} to member username`}
                      className="w-full rounded-xl border border-line-cool p-2 text-sm text-ink"
                      placeholder="Member username for ownership"
                      value={transfer[group.id] ?? ""}
                      onChange={(event) =>
                        setTransfer((current) => ({ ...current, [group.id]: event.target.value }))
                      }
                    />
                    <button
                      type="button"
                      onClick={() => void ownerAction(group, "transfer")}
                      className="shrink-0 rounded-full border border-line-cool px-4 py-2 text-sm font-semibold text-ink hover:text-brand"
                    >
                      Transfer
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void ownerAction(group, "delete")}
                    className="text-sm font-semibold text-danger hover:underline"
                  >
                    Delete group
                  </button>
                </div>
              ) : null}
              {group.is_member ? (
                <div className="mt-4 border-t border-line-cool pt-4">
                  {openId !== group.id ? (
                    <button
                      type="button"
                      onClick={() => void openPosts(group)}
                      className="text-sm font-semibold text-brand hover:underline"
                    >
                      View group posts
                    </button>
                  ) : (
                    <>
                      <label className="text-sm font-medium text-ink" htmlFor={`post-${group.id}`}>
                        Post to {group.name}
                      </label>
                      <textarea
                        id={`post-${group.id}`}
                        className="mt-2 w-full resize-y rounded-xl border border-line-cool p-3 text-base text-ink"
                        rows={2}
                        maxLength={500}
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                      />
                      <button
                        type="button"
                        onClick={() => void post(group)}
                        disabled={busy || draft.trim().length === 0}
                        className="mt-2 rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:opacity-50"
                      >
                        Post
                      </button>
                      {posts.length >= 20 ? (
                        <button
                          type="button"
                          onClick={() => void openPosts(group, posts.length)}
                          className="mt-3 text-sm font-semibold text-brand hover:underline"
                        >
                          Load more posts
                        </button>
                      ) : null}
                      {posts.length === 0 ? (
                        <p className="mt-4 text-sm text-muted-soft">No posts in this group yet.</p>
                      ) : (
                        <ul className="mt-4 space-y-3">
                          {posts.map((item) => (
                            <li key={item.id} className="rounded-xl bg-surface p-3">
                              <p className="text-sm font-semibold text-ink">
                                {item.author.display_name ?? item.author.username ?? "Ahoya member"}
                              </p>
                              <p className="mt-1 whitespace-pre-wrap text-base leading-7 text-ink">
                                {item.body}
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {groups !== null && groups.length >= 20 ? (
        <button
          type="button"
          onClick={() => void load(groups.length)}
          className="mt-6 text-sm font-semibold text-brand hover:underline"
        >
          Load more groups
        </button>
      ) : null}
    </div>
  );
}
