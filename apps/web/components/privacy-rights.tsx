"use client";

import { signOut } from "next-auth/react";
import { useState } from "react";

const purposes = [
  { value: "privacy_notice", label: "Privacy notice" },
  { value: "terms_of_service", label: "Terms of service" },
  { value: "self_declared_date_of_birth", label: "Date of birth storage" },
  { value: "id_assisted_age_screening", label: "ID-assisted age screening" },
] as const;

export function PrivacyRights() {
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dob, setDob] = useState("");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  async function withdraw(purpose: string, label: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/consents/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purpose }),
      });
      if (!response.ok) throw new Error("withdraw failed");
      setStatus(`${label} consent withdrawn.`);
    } catch {
      setError("Consent could not be withdrawn. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function requestCorrection() {
    if (busy || !dob || reason.trim().length < 3) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/account/dob-correction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requested_date_of_birth: dob, reason: reason.trim() }),
      });
      if (!response.ok) throw new Error("correction failed");
      setStatus("Date of birth correction requested. It stays pending until verified.");
      setDob("");
      setReason("");
    } catch {
      setError("Correction request could not be sent. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount() {
    if (busy || confirm.trim().length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm_username: confirm.trim() }),
      });
      if (!response.ok) {
        setError(
          response.status === 422
            ? "Confirmation does not match your username."
            : "Account could not be deleted. Try again.",
        );
        return;
      }
      await signOut({ callbackUrl: "/" });
    } catch {
      setError("Account could not be deleted. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-labelledby="privacy-rights-heading"
      className="mx-auto mt-10 w-full max-w-3xl rounded-2xl border border-line-cool bg-white p-6"
    >
      <h2 id="privacy-rights-heading" className="text-xl font-semibold text-ink">
        Privacy rights
      </h2>
      {status ? (
        <p role="status" className="mt-3 text-sm text-success">
          {status}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <h3 className="mt-6 text-sm font-semibold text-ink">Withdraw consent</h3>
      <div className="mt-3 flex flex-wrap gap-3">
        {purposes.map((purpose) => (
          <button
            key={purpose.value}
            type="button"
            disabled={busy}
            onClick={() => void withdraw(purpose.value, purpose.label)}
            className="rounded-full border border-line-cool px-4 py-2 text-sm font-semibold text-ink transition hover:border-brand hover:text-brand disabled:opacity-50"
          >
            Withdraw {purpose.label}
          </button>
        ))}
      </div>

      <h3 className="mt-8 text-sm font-semibold text-ink">Correct your date of birth</h3>
      <p className="mt-1 text-sm text-muted-soft">
        Your stored date of birth was ID-screened, so corrections are reviewed before anything
        changes.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-ink">
          Correct date of birth
          <input
            type="date"
            className="mt-1 w-full rounded-xl border border-line-cool p-3 text-base text-ink"
            value={dob}
            onChange={(event) => setDob(event.target.value)}
          />
        </label>
        <label className="text-sm text-ink">
          Reason
          <input
            className="mt-1 w-full rounded-xl border border-line-cool p-3 text-base text-ink"
            maxLength={500}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="What was read wrong?"
          />
        </label>
      </div>
      <button
        type="button"
        disabled={busy || !dob || reason.trim().length < 3}
        onClick={() => void requestCorrection()}
        className="mt-3 rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:opacity-50"
      >
        Request correction
      </button>

      <h3 className="mt-8 text-sm font-semibold text-danger">Delete account</h3>
      <p className="mt-1 text-sm text-muted-soft">
        This permanently deletes your profile, posts, groups you own, conversations and consent
        records. Type your username to confirm.
      </p>
      <div className="mt-3 flex gap-3">
        <input
          aria-label="Type your username to confirm deletion"
          className="w-full rounded-xl border border-line-cool p-3 text-base text-ink"
          maxLength={64}
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          placeholder="your username"
        />
        <button
          type="button"
          disabled={busy || confirm.trim().length === 0}
          onClick={() => void deleteAccount()}
          className="shrink-0 rounded-full bg-danger px-5 py-2 text-sm font-semibold text-white transition disabled:opacity-50"
        >
          Delete account
        </button>
      </div>
    </section>
  );
}
