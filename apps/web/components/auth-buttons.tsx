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
        className="onboarding-header-link min-h-11 rounded-full border border-[#c9c2b8] px-5 py-2.5 text-sm font-medium transition-colors hover:border-[#a90000] hover:text-[#a90000]"
        onClick={() => signOut({ redirectTo: "/" })}
        type="button"
      >
        Sign out
      </button>
    );
  }

  return (
    <button
      className="primary-action min-h-14"
      disabled={!configured}
      onClick={() => signIn("google", { redirectTo: "/profile" })}
      type="button"
    >
      Continue with Google
    </button>
  );
}
