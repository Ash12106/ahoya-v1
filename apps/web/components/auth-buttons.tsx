"use client";

import { signIn, signOut } from "next-auth/react";

type AuthButtonsProps = {
  configured: boolean;
  signedIn?: boolean;
};

export function AuthButtons({ configured, signedIn = false }: AuthButtonsProps) {
  if (signedIn) {
    return (
      <button
        className="rounded-full border border-line-cool-strong px-5 py-2.5 text-sm font-medium transition hover:border-brand hover:text-brand"
        onClick={() => signOut({ redirectTo: "/" })}
        type="button"
      >
        Sign out
      </button>
    );
  }

  return (
    <button
      className="rounded-full bg-brand px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-disabled"
      disabled={!configured}
      onClick={() => signIn("google", { redirectTo: "/onboarding" })}
      type="button"
    >
      Continue with Google
    </button>
  );
}
