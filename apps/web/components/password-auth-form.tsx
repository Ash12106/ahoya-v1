"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { FormEvent, useEffect, useState } from "react";

type Mode = "signin" | "signup" | "forgot";

const copy: Record<Mode, { title: string; submit: string }> = {
  signin: { title: "Sign in to Ahoya", submit: "Sign in" },
  signup: { title: "Create your Ahoya account", submit: "Create account" },
  forgot: { title: "Reset your password", submit: "Request reset" },
};

export function PasswordAuthForm({
  mode,
  googleConfigured,
  callbackUrl = "/onboarding",
}: {
  mode: Mode;
  googleConfigured: boolean;
  callbackUrl?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  // Block native submission until hydration: a pre-hydration submit would
  // POST the password to the page URL and reload with a blank form.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    setBusy(true);
    let accountCreated = false;
    try {
      if (mode === "signup") {
        if (password !== String(form.get("confirm") ?? "")) {
          setError("Passwords do not match.");
          return;
        }
        const response = await fetch("/api/auth/password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "register",
            display_name: String(form.get("display_name") ?? "").trim(),
            email,
            password,
            terms_of_service: form.get("terms") === "on",
            privacy_notice: form.get("privacy") === "on",
            terms_notice_version: "terms-alpha-v1",
            privacy_notice_version: "privacy-alpha-v1",
          }),
        });
        if (!response.ok) {
          setError(
            response.status === 422
              ? "Check your details and accept the terms and privacy notice."
              : response.status === 429
                ? "Too many attempts. Wait a few minutes and try again."
                : response.status === 503
                  ? "The service is waking up or unavailable. Wait a minute and try again."
                  : "Could not create the account. Check your details and try again.",
          );
          return;
        }
        accountCreated = true;
      }
      if (mode === "forgot") {
        await fetch("/api/auth/password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "reset-request", email }),
        }).catch(() => null);
        setNotice(
          "If an account exists for that email, a reset was recorded. Email delivery is not configured yet, so no message was sent.",
        );
        return;
      }
      const result = await signIn("password", { email, password, redirect: false });
      if (result?.error) {
        setError(
          mode === "signup"
            ? "Account created, but automatic sign-in failed. Sign in with your new password."
            : "Email or password is incorrect.",
        );
        return;
      }
      router.push(mode === "signup" ? "/onboarding" : callbackUrl);
      router.refresh();
    } catch {
      setError(
        accountCreated
          ? "Account created, but automatic sign-in failed. Sign in with your new password."
          : "Something went wrong. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "mt-1.5 w-full rounded-xl border border-line-cool-strong bg-surface px-4 py-3 text-base outline-none focus:border-brand";
  const labelClass = "block text-sm font-medium";

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">{copy[mode].title}</h1>
      {mode === "signup" ? (
        <p className="mt-3 text-sm leading-6 text-muted-soft">
          Use an email you own and keep your password safe. Email verification and
          password-reset mail are not configured yet, so a forgotten password cannot
          be recovered by email today.
        </p>
      ) : null}
      <form className="mt-8 space-y-5" method="post" onSubmit={onSubmit}>
        {mode === "signup" ? (
          <label className={labelClass}>
            Your name
            <input className={inputClass} name="display_name" required maxLength={80} autoComplete="name" />
          </label>
        ) : null}
        <label className={labelClass}>
          Email
          <input className={inputClass} name="email" type="email" required maxLength={254} autoComplete="email" />
        </label>
        {mode !== "forgot" ? (
          <label className={labelClass}>
            Password
            <input
              className={inputClass}
              name="password"
              type="password"
              required
              minLength={mode === "signup" ? 10 : 1}
              maxLength={128}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
            />
            {mode === "signup" ? (
              <span className="mt-1 block text-xs text-muted-soft">At least 10 characters.</span>
            ) : null}
          </label>
        ) : null}
        {mode === "signup" ? (
          <>
            <label className={labelClass}>
              Confirm password
              <input className={inputClass} name="confirm" type="password" required maxLength={128} autoComplete="new-password" />
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input className="mt-1" name="terms" type="checkbox" required />
              <span>
                I accept the <Link className="underline" href="/terms">terms of service</Link>
              </span>
            </label>
            <label className="flex items-start gap-3 text-sm">
              <input className="mt-1" name="privacy" type="checkbox" required />
              <span>
                I accept the <Link className="underline" href="/privacy">privacy notice</Link>
              </span>
            </label>
          </>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm font-medium text-danger">{error}</p>
        ) : null}
        {notice ? <p className="text-sm text-muted-soft">{notice}</p> : null}
        <button
          className="w-full rounded-full bg-brand px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-disabled"
          disabled={busy || !ready}
          type="submit"
        >
          {busy ? "Working..." : ready ? copy[mode].submit : "Loading..."}
        </button>
      </form>
      {googleConfigured && mode !== "forgot" ? (
        <button
          className="mt-4 w-full rounded-full border border-line-cool-strong px-6 py-3 text-sm font-semibold transition hover:border-brand hover:text-brand"
          onClick={() => signIn("google", { redirectTo: mode === "signup" ? "/onboarding" : callbackUrl })}
          type="button"
        >
          Continue with Google
        </button>
      ) : null}
      <nav className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-soft">
        {mode !== "signin" ? <Link className="hover:text-brand" href="/signin">Sign in</Link> : null}
        {mode !== "signup" ? <Link className="hover:text-brand" href="/signup">Create account</Link> : null}
        {mode !== "forgot" ? (
          <Link className="hover:text-brand" href="/forgot-password">Forgot password</Link>
        ) : null}
        <Link className="hover:text-brand" href="/">Home</Link>
      </nav>
    </main>
  );
}
