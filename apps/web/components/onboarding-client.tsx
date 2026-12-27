"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { ProfileResponse } from "@/components/profile/types";

const steps = ["Your name", "Bio and photo", "Review and finish"] as const;
const contactPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(?:\+?\d[\s()-]*){10,}/;

function latestEligibleBirthDate(minimumAgeYears: number): string {
  const now = new Date();
  const cutoff = new Date(
    Date.UTC(now.getUTCFullYear() - minimumAgeYears, now.getUTCMonth(), now.getUTCDate()),
  );
  if (cutoff.getUTCMonth() !== now.getUTCMonth()) cutoff.setUTCDate(0);
  return cutoff.toISOString().slice(0, 10);
}

function isComplete(data: ProfileResponse): boolean {
  if (!data.profile?.username || !data.profile.display_name) return false;
  if (!data.terms_accepted || !data.privacy_accepted) return false;
  if (data.date_of_birth_collection_enabled && !data.profile.date_of_birth) return false;
  return true;
}

export function OnboardingClient() {
  const router = useRouter();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [settings, setSettings] = useState<ProfileResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [termsChecked, setTermsChecked] = useState(false);
  const [privacyChecked, setPrivacyChecked] = useState(false);
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [dobConsent, setDobConsent] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [photoWarning, setPhotoWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/profile", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("load failed");
        return (await response.json()) as ProfileResponse;
      })
      .then((data) => {
        if (!active) return;
        if (isComplete(data)) {
          router.replace("/feed");
          return;
        }
        setSettings(data);
        setUsername(data.profile?.username ?? "");
        setDisplayName(data.profile?.display_name ?? data.pending_display_name ?? "");
        setBio(data.profile?.bio ?? "");
      })
      .catch(() => {
        if (active) {
          setLoadError("Your setup could not load. Check your connection and reload the page.");
        }
      });
    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step, settings]);

  useEffect(
    () => () => {
      if (photoPreview) URL.revokeObjectURL(photoPreview);
    },
    [photoPreview],
  );

  function goTo(next: number) {
    setFormError(null);
    setStep(next);
  }

  function validateStepOne(): boolean {
    const errors: Record<string, string> = {};
    const normalized = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(normalized)) {
      errors.username = "Use 3 to 24 lowercase letters, numbers, or underscores.";
    } else if (/^[0-9_]+$/.test(normalized) && normalized.replaceAll("_", "").length >= 10) {
      errors.username = "Username cannot be a phone number.";
    }
    if (!displayName.trim()) {
      errors.displayName = "Enter the name people will see.";
    } else if (contactPattern.test(displayName)) {
      errors.displayName = "Display name cannot include an email address or phone number.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length === 0) setUsername(normalized);
    return Object.keys(errors).length === 0;
  }

  function validateStepTwo(): boolean {
    const errors: Record<string, string> = {};
    if (contactPattern.test(bio)) {
      errors.bio = "Bio cannot include an email address or phone number.";
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  function choosePhoto(file: File | null) {
    setFieldErrors((current) => ({ ...current, photo: "" }));
    if (!file) {
      setPhoto(null);
      setPhotoPreview(null);
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setFieldErrors((current) => ({
        ...current,
        photo: "Choose a JPEG, PNG, or WebP image, or skip the photo.",
      }));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFieldErrors((current) => ({
        ...current,
        photo: "That photo is over 5 MB. Choose a smaller one, or skip the photo.",
      }));
      return;
    }
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
  }

  async function recordConsent(purpose: string, noticeVersion: string | null | undefined) {
    const response = await fetch("/api/consents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ purpose, notice_version: noticeVersion, consented: true }),
    });
    if (!response.ok) throw new Error("consent");
  }

  async function finish() {
    if (!settings || busy) return;
    const errors: Record<string, string> = {};
    if (!settings.terms_accepted && !termsChecked) {
      errors.terms = "Accept the Terms of Service to finish.";
    }
    if (!settings.privacy_accepted && !privacyChecked) {
      errors.privacy = "Accept the Privacy Notice to finish.";
    }
    const needsDob =
      settings.date_of_birth_collection_enabled && !settings.profile?.date_of_birth;
    if (needsDob) {
      if (!dateOfBirth) {
        errors.dateOfBirth = "Enter your date of birth so Ahoya can check the minimum age.";
      } else if (dateOfBirth > latestEligibleBirthDate(settings.minimum_age_years)) {
        errors.dateOfBirth = `Ahoya accounts require a minimum age of ${settings.minimum_age_years}.`;
      }
      if (!dobConsent) {
        errors.dobConsent = "Agree to date-of-birth storage to finish, or sign out.";
      }
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setBusy(true);
    setFormError(null);
    try {
      if (!settings.terms_accepted) {
        await recordConsent("terms_of_service", settings.terms_of_service_notice_version);
      }
      if (!settings.privacy_accepted) {
        await recordConsent("privacy_notice", settings.privacy_notice_version);
      }
      if (needsDob) {
        await recordConsent(
          "self_declared_date_of_birth",
          settings.date_of_birth_consent_notice_version,
        );
      }
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: username.trim().toLowerCase(),
          display_name: displayName.trim(),
          bio: bio.trim(),
          cover_alt_text: settings.profile?.cover_alt_text ?? "",
          ...(needsDob
            ? { date_of_birth: dateOfBirth, date_of_birth_source: "self_declared" }
            : {}),
        }),
      });
      if (!response.ok) {
        const apiError = (await response.json().catch(() => null)) as { code?: string } | null;
        if (apiError?.code === "USERNAME_UNAVAILABLE") {
          setFieldErrors({ username: "That username is taken. Try another one." });
          goTo(1);
          return;
        }
        if (response.status === 403) {
          setFormError("Consent could not be confirmed. Review the checkboxes and try again.");
          return;
        }
        if (response.status === 422) {
          setFormError("Some details were not accepted. Check each step and try again.");
          return;
        }
        setFormError("Your profile could not be saved. Wait a minute and try again.");
        return;
      }
      // The photo uploads only after the profile exists; media storage may
      // be unavailable, and that must not block entering Ahoya.
      if (photo) {
        const upload = await fetch("/api/profile/media/avatar", {
          method: "PUT",
          headers: { "Content-Type": photo.type },
          body: photo,
        }).catch(() => null);
        if (!upload?.ok) {
          setPhotoWarning(
            "Your profile is saved, but the photo could not be uploaded right now. You can add it later from your profile.",
          );
          return;
        }
      }
      router.push("/feed");
      router.refresh();
    } catch {
      setFormError("Something went wrong. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "mt-1.5 w-full rounded-xl border border-line-cool-strong bg-surface-cream px-4 py-3 text-base text-ink outline-none focus:border-brand";
  const labelClass = "block text-sm font-medium text-ink";
  const primaryClass =
    "rounded-full bg-brand px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:cursor-wait disabled:opacity-60";
  const secondaryClass =
    "rounded-full border border-line-cool-strong px-6 py-3 text-sm font-semibold text-ink transition hover:border-brand hover:text-brand disabled:opacity-60";

  if (loadError) {
    return (
      <div className="mx-auto w-full max-w-xl px-5 py-16">
        <p role="alert" className="rounded-2xl bg-danger-surface p-5 text-sm text-danger">
          {loadError}
        </p>
      </div>
    );
  }
  if (!settings) {
    return (
      <p aria-live="polite" className="mx-auto w-full max-w-xl px-5 py-16 text-sm text-muted-soft">
        Loading your setup...
      </p>
    );
  }

  const needsDob =
    settings.date_of_birth_collection_enabled && !settings.profile?.date_of_birth;

  return (
    <div className="mx-auto w-full max-w-xl px-5 py-10 sm:px-8 sm:py-14">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
        Welcome to Ahoya
      </p>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="mt-3 text-4xl font-semibold tracking-tight text-ink outline-none"
      >
        {step === 1 ? "Set up your profile" : step === 2 ? "Add a little about you" : "Review and finish"}
      </h1>
      <nav aria-label="Onboarding progress" className="mt-6">
        <p className="text-sm text-muted-soft">
          Step {step} of {steps.length}: {steps[step - 1]}
        </p>
        <ol className="mt-3 flex gap-2">
          {steps.map((label, index) => (
            <li
              key={label}
              aria-current={index + 1 === step ? "step" : undefined}
              aria-label={`${label}${index + 1 < step ? " (done)" : ""}`}
              className={`h-2 flex-1 rounded-full ${index + 1 <= step ? "bg-brand" : "bg-line"}`}
            />
          ))}
        </ol>
      </nav>

      <div className="mt-8 rounded-3xl border border-line bg-surface-warm p-6 shadow-[0_18px_45px_-28px_rgba(92,36,19,0.45)] sm:p-8">
        {formError ? (
          <p role="alert" aria-live="assertive" className="mb-5 rounded-xl bg-danger-surface p-4 text-sm font-medium text-danger">
            {formError}
          </p>
        ) : null}
        {photoWarning ? (
          <div role="status" aria-live="polite" className="rounded-xl border border-warning-line bg-warning-surface p-4 text-sm leading-6 text-warning-ink">
            <p>{photoWarning}</p>
            <button
              type="button"
              className={`${primaryClass} mt-4`}
              onClick={() => {
                router.push("/feed");
                router.refresh();
              }}
            >
              Continue to your feed
            </button>
          </div>
        ) : step === 1 ? (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (validateStepOne()) goTo(2);
            }}
          >
            <div className="space-y-5">
              <div>
                <label className={labelClass} htmlFor="onboarding-display-name">
                  Display name
                </label>
                <input
                  id="onboarding-display-name"
                  className={inputClass}
                  autoComplete="name"
                  maxLength={80}
                  value={displayName}
                  aria-invalid={Boolean(fieldErrors.displayName)}
                  aria-describedby={fieldErrors.displayName ? "display-name-error" : undefined}
                  onChange={(event) => setDisplayName(event.target.value)}
                />
                {fieldErrors.displayName ? (
                  <p id="display-name-error" role="alert" className="mt-2 text-sm text-danger">
                    {fieldErrors.displayName}
                  </p>
                ) : null}
              </div>
              <div>
                <label className={labelClass} htmlFor="onboarding-username">
                  Username
                </label>
                <input
                  id="onboarding-username"
                  className={inputClass}
                  autoCapitalize="none"
                  autoComplete="username"
                  maxLength={24}
                  spellCheck={false}
                  value={username}
                  aria-invalid={Boolean(fieldErrors.username)}
                  aria-describedby={fieldErrors.username ? "username-error" : "username-hint"}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="your_username"
                />
                {fieldErrors.username ? (
                  <p id="username-error" role="alert" className="mt-2 text-sm text-danger">
                    {fieldErrors.username}
                  </p>
                ) : (
                  <p id="username-hint" className="mt-2 text-sm text-muted-soft">
                    3 to 24 lowercase letters, numbers, or underscores. This is how people find you.
                  </p>
                )}
              </div>
            </div>
            <button type="submit" className={`${primaryClass} mt-8 w-full sm:w-auto`}>
              Continue
            </button>
          </form>
        ) : step === 2 ? (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (validateStepTwo()) goTo(3);
            }}
          >
            <div className="space-y-5">
              <div>
                <label className={labelClass} htmlFor="onboarding-bio">
                  Bio <span className="font-normal text-muted-soft">(optional)</span>
                </label>
                <textarea
                  id="onboarding-bio"
                  className={`${inputClass} resize-y`}
                  maxLength={280}
                  rows={3}
                  value={bio}
                  aria-invalid={Boolean(fieldErrors.bio)}
                  aria-describedby={fieldErrors.bio ? "bio-error" : "bio-hint"}
                  onChange={(event) => setBio(event.target.value)}
                  placeholder="A line or two about you"
                />
                {fieldErrors.bio ? (
                  <p id="bio-error" role="alert" className="mt-2 text-sm text-danger">
                    {fieldErrors.bio}
                  </p>
                ) : (
                  <p id="bio-hint" className="mt-2 text-sm text-muted-soft">
                    {bio.length}/280. Shown on your public profile. No email addresses or phone numbers.
                  </p>
                )}
              </div>
              <div>
                <label className={labelClass} htmlFor="onboarding-photo">
                  Profile photo <span className="font-normal text-muted-soft">(optional)</span>
                </label>
                {photoPreview ? (
                  // Local preview of the file the member just picked.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    alt="Preview of your chosen profile photo"
                    className="mt-3 h-24 w-24 rounded-full object-cover"
                    src={photoPreview}
                  />
                ) : null}
                <input
                  id="onboarding-photo"
                  className="mt-2 block w-full text-sm text-ink"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-invalid={Boolean(fieldErrors.photo)}
                  aria-describedby={fieldErrors.photo ? "photo-error" : "photo-hint"}
                  onChange={(event) => choosePhoto(event.currentTarget.files?.[0] ?? null)}
                />
                {fieldErrors.photo ? (
                  <p id="photo-error" role="alert" className="mt-2 text-sm text-danger">
                    {fieldErrors.photo}
                  </p>
                ) : (
                  <p id="photo-hint" className="mt-2 text-sm text-muted-soft">
                    JPEG, PNG, or WebP up to 5 MB. It uploads when you finish; if photo storage is unavailable you can add it later.
                  </p>
                )}
                {photo ? (
                  <button
                    type="button"
                    className="mt-2 text-sm font-medium text-brand underline"
                    onClick={() => choosePhoto(null)}
                  >
                    Remove photo
                  </button>
                ) : null}
              </div>
            </div>
            <div className="mt-8 flex flex-wrap gap-3">
              <button type="button" className={secondaryClass} onClick={() => goTo(1)}>
                Back
              </button>
              <button
                type="button"
                className={secondaryClass}
                onClick={() => {
                  setBio("");
                  choosePhoto(null);
                  setFieldErrors({});
                  goTo(3);
                }}
              >
                Skip bio and photo
              </button>
              <button type="submit" className={primaryClass}>
                Continue
              </button>
            </div>
          </form>
        ) : (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void finish();
            }}
          >
            <dl className="space-y-3 text-sm leading-6">
              <div className="flex flex-wrap gap-x-3">
                <dt className="font-semibold text-ink">Display name</dt>
                <dd className="text-muted-soft">{displayName.trim()}</dd>
              </div>
              <div className="flex flex-wrap gap-x-3">
                <dt className="font-semibold text-ink">Username</dt>
                <dd className="text-muted-soft">@{username.trim().toLowerCase()}</dd>
              </div>
              <div className="flex flex-wrap gap-x-3">
                <dt className="font-semibold text-ink">Bio</dt>
                <dd className="whitespace-pre-wrap text-muted-soft">{bio.trim() || "Skipped"}</dd>
              </div>
              <div className="flex flex-wrap gap-x-3">
                <dt className="font-semibold text-ink">Photo</dt>
                <dd className="text-muted-soft">{photo ? photo.name : "Skipped"}</dd>
              </div>
            </dl>

            <div className="mt-7 space-y-4 border-t border-line pt-6">
              <h2 className="text-sm font-semibold text-ink">Consent</h2>
              {settings.terms_accepted ? (
                <p className="text-sm text-muted-soft">Terms of Service: accepted.</p>
              ) : (
                <div>
                  <label className="flex items-start gap-3 text-sm leading-6 text-ink">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 accent-brand"
                      checked={termsChecked}
                      aria-invalid={Boolean(fieldErrors.terms)}
                      aria-describedby={fieldErrors.terms ? "terms-error" : undefined}
                      onChange={(event) => setTermsChecked(event.target.checked)}
                    />
                    <span>
                      I accept the{" "}
                      <Link className="font-medium text-brand underline" href="/terms" target="_blank">
                        Terms of Service
                      </Link>
                      .
                    </span>
                  </label>
                  {fieldErrors.terms ? (
                    <p id="terms-error" role="alert" className="mt-2 text-sm text-danger">
                      {fieldErrors.terms}
                    </p>
                  ) : null}
                </div>
              )}
              {settings.privacy_accepted ? (
                <p className="text-sm text-muted-soft">Privacy Notice: accepted.</p>
              ) : (
                <div>
                  <label className="flex items-start gap-3 text-sm leading-6 text-ink">
                    <input
                      type="checkbox"
                      className="mt-1 size-4 accent-brand"
                      checked={privacyChecked}
                      aria-invalid={Boolean(fieldErrors.privacy)}
                      aria-describedby={fieldErrors.privacy ? "privacy-error" : undefined}
                      onChange={(event) => setPrivacyChecked(event.target.checked)}
                    />
                    <span>
                      I have read the{" "}
                      <Link className="font-medium text-brand underline" href="/privacy" target="_blank">
                        Privacy Notice
                      </Link>
                      .
                    </span>
                  </label>
                  {fieldErrors.privacy ? (
                    <p id="privacy-error" role="alert" className="mt-2 text-sm text-danger">
                      {fieldErrors.privacy}
                    </p>
                  ) : null}
                </div>
              )}
            </div>

            {settings.date_of_birth_collection_enabled ? (
              <div className="mt-7 space-y-4 border-t border-line pt-6">
                <h2 className="text-sm font-semibold text-ink">Age check</h2>
                {settings.profile?.date_of_birth ? (
                  <p className="text-sm leading-6 text-muted-soft">
                    Your date of birth is already saved and locked.
                  </p>
                ) : (
                  <>
                    <p className="text-sm leading-6 text-muted-soft">
                      Ahoya accounts require a minimum age of {settings.minimum_age_years}.
                      {settings.date_of_birth_consent_notice
                        ? ` ${settings.date_of_birth_consent_notice}`
                        : ""}
                    </p>
                    <div>
                      <label className={labelClass} htmlFor="onboarding-date-of-birth">
                        Date of birth
                      </label>
                      <input
                        id="onboarding-date-of-birth"
                        className={inputClass}
                        type="date"
                        max={latestEligibleBirthDate(settings.minimum_age_years)}
                        value={dateOfBirth}
                        aria-invalid={Boolean(fieldErrors.dateOfBirth)}
                        aria-describedby={
                          fieldErrors.dateOfBirth ? "date-of-birth-error" : undefined
                        }
                        onChange={(event) => setDateOfBirth(event.target.value)}
                      />
                      {fieldErrors.dateOfBirth ? (
                        <p id="date-of-birth-error" role="alert" className="mt-2 text-sm text-danger">
                          {fieldErrors.dateOfBirth}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <label className="flex items-start gap-3 text-sm leading-6 text-ink">
                        <input
                          type="checkbox"
                          className="mt-1 size-4 accent-brand"
                          checked={dobConsent}
                          aria-invalid={Boolean(fieldErrors.dobConsent)}
                          aria-describedby={fieldErrors.dobConsent ? "dob-consent-error" : undefined}
                          onChange={(event) => setDobConsent(event.target.checked)}
                        />
                        <span>
                          I agree that Ahoya may store my date of birth to check age eligibility.
                        </span>
                      </label>
                      {fieldErrors.dobConsent ? (
                        <p id="dob-consent-error" role="alert" className="mt-2 text-sm text-danger">
                          {fieldErrors.dobConsent}
                        </p>
                      ) : null}
                    </div>
                  </>
                )}
              </div>
            ) : null}

            <div className="mt-8 flex flex-wrap gap-3">
              <button type="button" className={secondaryClass} disabled={busy} onClick={() => goTo(2)}>
                Back
              </button>
              <button type="submit" className={primaryClass} disabled={busy}>
                {busy ? "Finishing..." : "Finish and open your feed"}
              </button>
            </div>
            {needsDob ? (
              <p className="mt-4 text-xs leading-5 text-muted-soft">
                Date of birth is locked after it is saved.
              </p>
            ) : null}
          </form>
        )}
      </div>
    </div>
  );
}
