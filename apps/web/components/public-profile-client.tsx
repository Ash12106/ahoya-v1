"use client";

import { useEffect, useState } from "react";

type PublicProfile = {
  username: string;
  display_name: string;
  bio: string;
  cover_alt_text: string;
  member_since: string | null;
};

export function PublicProfileClient({ username }: { username: string }) {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/profiles/${encodeURIComponent(username)}`, { cache: "no-store" })
      .then(async (response) => {
        if (cancelled) return;
        if (!response.ok) {
          if (response.status === 404) setMissing(true);
          else setLoadError(true);
          return;
        }
        const data = (await response.json()) as { profile: PublicProfile };
        setProfile(data.profile);
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [username]);

  if (missing) {
    return (
      <div className="mx-auto w-full max-w-2xl px-5 py-16 text-center sm:px-8">
        <h1 className="text-2xl font-semibold text-ink">Profile not found</h1>
        <p className="mt-2 text-sm text-muted-soft">No Ahoya member uses @{username}.</p>
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="mx-auto w-full max-w-2xl px-5 py-16 text-center sm:px-8">
        <h1 className="text-2xl font-semibold text-ink">Profile could not load</h1>
        <p className="mt-2 text-sm text-muted-soft">
          Check your connection and try again in a minute.
        </p>
      </div>
    );
  }
  if (!profile) {
    return <p className="mx-auto w-full max-w-2xl px-5 py-16 text-sm text-muted-soft sm:px-8">Loading profile...</p>;
  }
  return (
    <div className="mx-auto w-full max-w-2xl px-5 py-12 sm:px-8">
      <div className="rounded-3xl border border-line-cool bg-surface-warm p-8">
        <div
          aria-hidden="true"
          className="flex h-20 w-20 items-center justify-center rounded-full bg-brand text-3xl font-semibold text-white"
        >
          {profile.display_name.charAt(0).toUpperCase()}
        </div>
        <h1 className="mt-5 text-3xl font-semibold tracking-tight text-ink">{profile.display_name}</h1>
        <p className="mt-1 text-sm text-muted-soft">@{profile.username}</p>
        {profile.bio ? (
          <p className="mt-4 whitespace-pre-wrap text-base leading-7 text-ink">{profile.bio}</p>
        ) : profile.cover_alt_text ? (
          <p className="mt-4 text-base leading-7 text-ink">{profile.cover_alt_text}</p>
        ) : null}
        {profile.member_since ? (
          <p className="mt-6 text-xs text-muted-soft">
            Member since {new Date(profile.member_since).toLocaleDateString()}
          </p>
        ) : null}
      </div>
    </div>
  );
}
