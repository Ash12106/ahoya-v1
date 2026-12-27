"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Conversation = {
  id: string;
  other: { username: string | null; display_name: string | null };
  updated_at: string | null;
};

type Message = {
  id: string;
  body: string;
  mine: boolean;
  created_at: string | null;
};

export function MessagesClient() {
  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const openRequest = useRef(0);

  const load = useCallback(async (offset = 0) => {
    let response: Response;
    try {
      response = await fetch(`/api/conversations?limit=20&offset=${offset}`, {
        cache: "no-store",
      });
    } catch {
      setError("Conversations could not load. Check your connection and try again.");
      if (offset === 0) setConversations([]);
      return;
    }
    if (!response.ok) {
      setError("Conversations could not load. Try again.");
      if (offset === 0) setConversations([]);
      return;
    }
    let data: { conversations: Conversation[] };
    try {
      data = (await response.json()) as { conversations: Conversation[] };
    } catch {
      setError("Conversations could not load. Try again.");
      if (offset === 0) setConversations([]);
      return;
    }
    setConversations((current) =>
      offset === 0 || !current ? data.conversations : [...current, ...data.conversations],
    );
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function open(conversation: Conversation, offset = 0) {
    const ticket = ++openRequest.current;
    setOpenId(conversation.id);
    if (offset === 0) setDraft("");
    let response: Response;
    try {
      response = await fetch(
        `/api/conversations/${conversation.id}/messages?limit=50&offset=${offset}`,
        { cache: "no-store" },
      );
    } catch {
      if (ticket === openRequest.current) {
        setError("Messages could not load. Check your connection and try again.");
        if (offset === 0) setMessages([]);
      }
      return;
    }
    if (ticket !== openRequest.current) return;
    if (!response.ok) {
      setError("Messages could not load.");
      if (offset === 0) setMessages([]);
      return;
    }
    let data: { messages: Message[] };
    try {
      data = (await response.json()) as { messages: Message[] };
    } catch {
      if (ticket === openRequest.current) {
        setError("Messages could not load.");
        if (offset === 0) setMessages([]);
      }
      return;
    }
    if (ticket === openRequest.current) {
      setMessages((current) => (offset === 0 ? data.messages : [...data.messages, ...current]));
    }
  }

  async function start() {
    const target = username.trim().toLowerCase();
    if (busy || !/^[a-z0-9_]{3,24}$/.test(target)) return;
    setBusy(true);
    setError(null);
    let response: Response;
    try {
      response = await fetch("/api/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: target }),
      });
    } catch {
      setBusy(false);
      setError("Conversation could not start. Try again.");
      return;
    }
    setBusy(false);
    if (!response.ok) {
      setError(
        response.status === 404
          ? "No member with that username."
          : response.status === 422
            ? "You cannot message yourself."
            : "Conversation could not start. Try again.",
      );
      return;
    }
    const data = (await response.json()) as { conversation: Conversation };
    setUsername("");
    await load();
    await open(data.conversation);
  }

  async function send(conversation: Conversation) {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    let response: Response;
    try {
      response = await fetch(`/api/conversations/${conversation.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
    } catch {
      setBusy(false);
      setError("Message could not send. Try again.");
      return;
    }
    setBusy(false);
    if (!response.ok) {
      setError(
        response.status === 422
          ? "Messages cannot include email addresses or phone numbers."
          : "Message could not send. Try again.",
      );
      return;
    }
    setDraft("");
    await open(conversation);
    await load();
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-10 sm:px-8">
      <h1 className="text-3xl font-semibold tracking-tight text-ink">Messages</h1>
      <div className="mt-6 rounded-2xl border border-line-cool bg-surface-warm p-4">
        <label className="text-sm font-medium text-ink" htmlFor="dm-username">
          Message a member by username
        </label>
        <div className="mt-2 flex gap-3">
          <input
            id="dm-username"
            className="w-full rounded-xl border border-line-cool p-3 text-base text-ink"
            maxLength={24}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="username"
          />
          <button
            type="button"
            onClick={() => void start()}
            disabled={busy || !/^[a-z0-9_]{3,24}$/.test(username.trim().toLowerCase())}
            className="shrink-0 rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:opacity-50"
          >
            Start
          </button>
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>

      {conversations === null ? (
        <p className="mt-8 text-sm text-muted-soft">Loading conversations...</p>
      ) : conversations.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-dashed border-line-cool p-6 text-center text-sm text-muted-soft">
          No conversations yet.
        </p>
      ) : (
        <ul className="mt-8 space-y-4">
          {conversations.map((conversation) => (
            <li
              key={conversation.id}
              className="rounded-2xl border border-line-cool bg-surface-warm p-5"
            >
              <button
                type="button"
                onClick={() => void open(conversation)}
                className="text-left text-base font-semibold text-ink hover:text-brand"
              >
                {conversation.other.display_name ?? conversation.other.username ?? "Ahoya member"}
                {conversation.other.username ? (
                  <span className="ml-2 text-sm font-normal text-muted-soft">
                    @{conversation.other.username}
                  </span>
                ) : null}
              </button>
              {openId === conversation.id ? (
                <div className="mt-4 border-t border-line-cool pt-4">
                  {messages.length >= 50 ? (
                    <button
                      type="button"
                      onClick={() => void open(conversation, messages.length)}
                      className="mb-3 text-sm font-semibold text-brand hover:underline"
                    >
                      Load older messages
                    </button>
                  ) : null}
                  {messages.length === 0 ? (
                    <p className="text-sm text-muted-soft">No messages yet. Say hello.</p>
                  ) : (
                    <ul className="space-y-2" aria-label="Conversation messages">
                      {messages.map((message) => (
                        <li
                          key={message.id}
                          className={`max-w-[85%] rounded-2xl p-3 text-base leading-6 ${
                            message.mine
                              ? "ml-auto bg-brand text-white"
                              : "bg-surface text-ink"
                          }`}
                        >
                          <span className="sr-only">{message.mine ? "You: " : "Them: "}</span>
                          <span className="whitespace-pre-wrap">{message.body}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <label
                    className="mt-4 block text-sm font-medium text-ink"
                    htmlFor={`dm-${conversation.id}`}
                  >
                    Reply
                  </label>
                  <textarea
                    id={`dm-${conversation.id}`}
                    className="mt-2 w-full resize-y rounded-xl border border-line-cool p-3 text-base text-ink"
                    rows={2}
                    maxLength={500}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => void send(conversation)}
                    disabled={busy || draft.trim().length === 0}
                    className="mt-2 rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:opacity-50"
                  >
                    Send
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {conversations !== null && conversations.length >= 20 ? (
        <button
          type="button"
          onClick={() => void load(conversations.length)}
          className="mt-6 text-sm font-semibold text-brand hover:underline"
        >
          Load more conversations
        </button>
      ) : null}
    </div>
  );
}
