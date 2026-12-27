"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";

import { IdAssistedScreening } from "@/components/id-assisted-screening";
import { AccountExportSection } from "@/components/profile/account-export-section";
import { ProfileMediaSection } from "@/components/profile/media-section";
import type { Profile, ProfileResponse } from "@/components/profile/types";

function latestEligibleBirthDate(minimumAgeYears: number): string {
  const now = new Date();
  const year = now.getUTCFullYear() - minimumAgeYears;
  const month = now.getUTCMonth();
  const cutoff = new Date(Date.UTC(year, month, now.getUTCDate()));
  if (cutoff.getUTCMonth() !== month) cutoff.setUTCDate(0);
  return cutoff.toISOString().slice(0, 10);
}

export function ProfileForm() {
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [savedDateOfBirth, setSavedDateOfBirth] = useState("");
  const [coverAltText, setCoverAltText] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [idProcessingConsent, setIdProcessingConsent] = useState(false);
  const [dateOfBirthFromOcr, setDateOfBirthFromOcr] = useState(false);
  const [settings, setSettings] = useState<ProfileResponse | null>(null);
  const [status, setStatus] = useState("Loading your profile settings.");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [avatarPresent, setAvatarPresent] = useState(false);
  const [coverPresent, setCoverPresent] = useState(false);
  const [mediaVersion, setMediaVersion] = useState(0);

  async function uploadMedia(kind: "avatar" | "cover", file: File) {
    setError(null);
    setMediaBusy(true);
    try {
      const response = await fetch(`/api/profile/media/${kind}`, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!response.ok) throw new Error("Upload failed");
      if (kind === "avatar") setAvatarPresent(true);
      else setCoverPresent(true);
      setMediaVersion((version) => version + 1);
      setStatus(`${kind === "avatar" ? "Profile photo" : "Cover image"} saved privately.`);
    } catch {
      setError("Image upload failed. Check the image type and size, then try again.");
    } finally {
      setMediaBusy(false);
    }
  }

  async function deleteMedia(kind: "avatar" | "cover") {
    setError(null);
    setMediaBusy(true);
    try {
      const response = await fetch(`/api/profile/media/${kind}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Delete failed");
      if (kind === "avatar") setAvatarPresent(false);
      else setCoverPresent(false);
      setMediaVersion((version) => version + 1);
      setStatus(`${kind === "avatar" ? "Profile photo" : "Cover image"} removed.`);
    } catch {
      setError("That image could not be removed. Try again later.");
    } finally {
      setMediaBusy(false);
    }
  }

  useEffect(() => {
    let active = true;
    void fetch("/api/profile", { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json()) as ProfileResponse;
        if (!response.ok) throw new Error("Your profile could not be loaded. Try again later.");
        return data;
      })
      .then((data) => {
        if (!active) return;
        setSettings(data);
        setTermsAccepted(data.terms_accepted);
        setPrivacyAccepted(data.privacy_accepted);
        if (!data.profile && data.pending_display_name) {
          setDisplayName(data.pending_display_name);
        }
        if (data.profile) {
          setUsername(data.profile.username ?? "");
          setDisplayName(data.profile.display_name);
          setBio(data.profile.bio ?? "");
          setContactEmail(data.profile.contact_email ?? "");
          setPhoneNumber(data.profile.phone_number ?? "");
          const storedDate = data.profile.date_of_birth ?? "";
          setDateOfBirth(storedDate);
          setSavedDateOfBirth(storedDate);
          setDateOfBirthFromOcr(storedDate.length > 0);
          setCoverAltText(data.profile.cover_alt_text);
          setAvatarPresent(data.profile.avatar_media_present);
          setCoverPresent(data.profile.cover_media_present);
        }
        setStatus(
          data.date_of_birth_collection_enabled
            ? "Your profile settings are ready."
            : "The age check is unavailable while its privacy notice and encryption settings are pending.",
        );
      })
      .catch(() => {
        if (!active) return;
        setError("Your profile settings could not be loaded. Try again later.");
        setStatus("Profile settings unavailable.");
      });
    return () => {
      active = false;
    };
  }, []);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setStatus("");
    setSaving(true);
    try {
      if (!settings?.terms_accepted && !termsAccepted) {
        throw new Error("Read and accept Ahoya's Terms of Service to continue.");
      }
      if (!settings?.privacy_accepted && !privacyAccepted) {
        throw new Error("Read and accept Ahoya's Privacy Notice to continue.");
      }
      const dateOfBirthChanged = dateOfBirth.length > 0 && dateOfBirth !== savedDateOfBirth;
      if (dateOfBirthChanged) {
        if (!collectionEnabled || !dateOfBirthFromOcr) {
          throw new Error("Use on-device OCR and review the date of birth before saving it.");
        }
      }
      for (const item of [
        ...(!settings?.terms_accepted
          ? [{ purpose: "terms_of_service", notice_version: settings?.terms_of_service_notice_version }]
          : []),
        ...(!settings?.privacy_accepted
          ? [{ purpose: "privacy_notice", notice_version: settings?.privacy_notice_version }]
          : []),
      ]) {
        const consentResponse = await fetch("/api/consents", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...item, consented: true }),
        });
        if (!consentResponse.ok) throw new Error("Consent could not be recorded.");
      }
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          display_name: displayName,
          bio: bio.trim(),
          contact_email: contactEmail.trim() || null,
          phone_number: phoneNumber.trim() || null,
          ...(collectionEnabled && dateOfBirth.length > 0 && !savedDateOfBirth
            ? { date_of_birth: dateOfBirth, date_of_birth_source: "self_declared" }
            : {}),
          cover_alt_text: coverAltText,
        }),
      });
      if (!response.ok) {
        if (response.status === 409 || response.status === 429) {
          const apiError = (await response.json().catch(() => null)) as
            | { code?: string }
            | null;
          if (apiError?.code === "USERNAME_UNAVAILABLE") {
            setError("That username is unavailable. Try another one.");
            return;
          }
          if (apiError?.code === "DATE_OF_BIRTH_LOCKED") {
            setError("Your date of birth is locked and cannot be changed.");
            return;
          }
          if (apiError?.code === "USERNAME_CHANGE_LIMIT") {
            setError("You can change your username twice in seven days. Try again later.");
            return;
          }
          if (apiError?.code === "CONTACT_EMAIL_CHANGE_LIMIT") {
            setError("You can change your contact email twice in seven days. Try again later.");
            return;
          }
        }
        throw new Error("Your profile could not be saved. Check the fields and try again.");
      }
      const data = (await response.json()) as {
        profile: Profile;
        contact_email_changes_remaining: number;
      };
      setSettings((current) =>
        current
          ? {
              ...current,
              profile: data.profile,
              contact_email_changes_remaining: data.contact_email_changes_remaining,
              terms_accepted: true,
              privacy_accepted: true,
            }
          : current,
      );
      setUsername(data.profile.username ?? "");
      setDisplayName(data.profile.display_name);
      setBio(data.profile.bio ?? "");
      setContactEmail(data.profile.contact_email ?? "");
      setPhoneNumber(data.profile.phone_number ?? "");
      const storedDate = data.profile.date_of_birth ?? "";
      setDateOfBirth(storedDate);
      setSavedDateOfBirth(storedDate);
      setCoverAltText(data.profile.cover_alt_text);
      setStatus("Your profile was saved.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Your profile could not be saved. Check the fields and try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function downloadAccountExport() {
    setError(null);
    setStatus("Preparing your account data download.");
    setExporting(true);
    try {
      const response = await fetch("/api/account/export", { cache: "no-store" });
      if (!response.ok) throw new Error("Export unavailable");
      const blob = await response.blob();
      const exportedData: unknown = JSON.parse(await blob.text());
      if (typeof exportedData !== "object" || exportedData === null) {
        throw new Error("Invalid export");
      }
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = "ahoya-account-export.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setStatus("Your account data download is ready.");
    } catch {
      setError("Your account data could not be exported. Try again later.");
      setStatus("Account data export failed.");
    } finally {
      setExporting(false);
    }
  }

  const collectionEnabled = settings?.date_of_birth_collection_enabled === true;
  const minimumAgeYears = settings?.minimum_age_years ?? 16;
  const notice = settings?.date_of_birth_consent_notice;
  const belowMinimumAge =
    dateOfBirth.length > 0 && dateOfBirth > latestEligibleBirthDate(minimumAgeYears);

  async function recordIdProcessingConsent(): Promise<boolean> {
    const noticeVersion = settings?.date_of_birth_consent_notice_version;
    if (!collectionEnabled || !noticeVersion) return false;
    const response = await fetch("/api/consents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        purpose: "id_assisted_age_screening",
        notice_version: noticeVersion,
        consented: true,
      }),
    });
    return response.ok;
  }

  return (
    <section
      aria-labelledby="profile-heading"
      className="profile-enter w-full max-w-3xl border border-line bg-surface-warm p-6 shadow-[0_24px_80px_-52px_rgba(0,0,0,0.45)] sm:p-10 lg:p-12"
    >
      <div className="mb-9 border-b border-line pb-8 sm:mb-11 sm:pb-10">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand">
          Your space <span className="mx-2 text-muted-ghost">/</span> Profile settings
        </p>
        <h1
          className="mt-5 max-w-xl font-serif text-4xl font-medium leading-[1.02] tracking-[-0.045em] sm:text-6xl"
          id="profile-heading"
        >
          Make your profile yours.
        </h1>
        <p className="mt-5 max-w-xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
          Your profile settings are private and saved to Ahoya’s MongoDB database.
        </p>
      </div>

      <p aria-live="polite" className="sr-only" role="status">
        {status}
      </p>

      {status === "Your profile was saved." ? (
        <p
          aria-live="polite"
          className="mb-6 rounded-lg border border-success-line bg-success-surface p-4 text-sm font-medium text-success"
          role="status"
        >
          Your profile was saved. Your changes are now stored.
        </p>
      ) : null}

      {!settings && !error ? (
        <p className="text-sm text-muted-soft">Loading profile settings…</p>
      ) : null}

      {error ? (
        <p className="mb-6 rounded-lg bg-danger-surface p-4 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}

      {settings && !collectionEnabled ? (
        <div className="rounded-xl border border-warning-line bg-warning-surface p-5 text-sm leading-6 text-warning-ink" role="status">
          The 16+ age check is currently disabled. You can save the rest of your profile now; date of birth will be enabled after its privacy notice and encryption settings are configured.
        </div>
      ) : null}

      {settings ? (
        <>
          <form className="space-y-8" method="post" onSubmit={saveProfile}>
          <div className="grid gap-6 sm:grid-cols-2">
          <ProfileMediaSection
            avatarPresent={avatarPresent}
            coverPresent={coverPresent}
            mediaBusy={mediaBusy}
            mediaVersion={mediaVersion}
            onDelete={(kind) => void deleteMedia(kind)}
            onUpload={(kind, file) => void uploadMedia(kind, file)}
          />

          <div>
            <label className="mb-2 block text-sm font-medium" htmlFor="username">
              Username
            </label>
            <input
              autoCapitalize="none"
              autoComplete="username"
              className="w-full rounded-none border border-line-strong bg-surface-warm px-4 py-3 text-base focus-visible:border-brand"
              id="username"
              maxLength={24}
              minLength={3}
              onChange={(event) => setUsername(event.target.value)}
              pattern="[A-Za-z0-9_]{3,24}"
              required
              spellCheck={false}
              value={username}
            />
            <p className="mt-2 text-sm leading-6 text-muted-soft">
              Choose 3–24 letters, numbers, or underscores. Usernames are case-insensitive and
              must be unique.
            </p>
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium" htmlFor="display-name">
              Display name
            </label>
            <input
              autoComplete="name"
              className="w-full rounded-none border border-line-strong bg-surface-warm px-4 py-3 text-base focus-visible:border-brand"
              id="display-name"
              maxLength={80}
              onChange={(event) => setDisplayName(event.target.value)}
              required
              value={displayName}
            />
          </div>
          </div>

          <div>
            <label className="mb-2 block text-sm font-medium" htmlFor="bio">
              Bio <span className="font-normal text-muted-soft">(optional, shown on your public profile)</span>
            </label>
            <textarea
              className="w-full resize-y rounded-none border border-line-strong bg-surface-warm px-4 py-3 text-base focus-visible:border-brand"
              id="bio"
              maxLength={280}
              onChange={(event) => setBio(event.target.value)}
              placeholder="A line or two about you"
              rows={3}
              value={bio}
            />
            <p className="mt-2 text-sm leading-6 text-muted-soft">{bio.length}/280. No email addresses or phone numbers.</p>
          </div>

          {collectionEnabled ? (
            <div>
              <div className="space-y-5 border-y border-line py-7">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">Age screening</p>
                  <h2 className="mt-2 font-serif text-2xl font-medium tracking-[-0.03em] sm:text-3xl">
                    {savedDateOfBirth ? "Your date of birth is locked." : "Read your date of birth from an ID."}
                  </h2>
                  <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">
                    Ahoya alpha reads English text on an Aadhaar card, voter ID, or driving licence in this browser. OCR can be wrong and cannot authenticate your ID or prove it belongs to you. Your home address and ID number are not saved.
                    {" "}<Link className="font-medium text-brand underline underline-offset-2" href="/id-processing">Read the ID processing notice.</Link>
                  </p>
                </div>
                {!savedDateOfBirth ? (
                  <>
                    <label className="flex items-start gap-3 text-sm leading-6 text-ink-soft">
                      <input
                        checked={idProcessingConsent}
                        className="mt-1 size-4 accent-brand"
                        onChange={(event) => setIdProcessingConsent(event.target.checked)}
                        type="checkbox"
                      />
                      <span>
                        I agree to on-device OCR for age screening and profile prefill. After I review the result, Ahoya may save my date of birth. The image stays in this browser and is not sent to FreeAI or uploaded to Ahoya.
                      </span>
                    </label>
                    <IdAssistedScreening
                      disabled={!idProcessingConsent || saving}
                      onBeforeProcess={recordIdProcessingConsent}
                      onExtracted={({ dateOfBirth: extractedDate, displayName: extractedName }) => {
                        setDateOfBirth(extractedDate);
                        setDateOfBirthFromOcr(true);
                        if (extractedName) setDisplayName(extractedName);
                      }}
                    />
                    {dateOfBirth ? (
                      <div>
                        <label className="mb-2 block text-sm font-medium" htmlFor="date-of-birth">
                          Date of birth read from your ID
                        </label>
                        <output
                          aria-live="polite"
                          className="block w-full border border-line-strong bg-surface-warm px-4 py-3 text-base"
                          id="date-of-birth"
                        >
                          {dateOfBirth.split("-").reverse().join("-")}
                        </output>
                        {belowMinimumAge ? (
                          <p className="mt-3 rounded-lg border border-warning-line bg-warning-surface p-4 text-sm leading-6 text-warning-ink" role="alert">
                            This date indicates that you are under {minimumAgeYears}. The guardian approval flow is not available in this alpha, so you cannot complete profile setup yet. Do not change your date to bypass the age check.
                          </p>
                        ) : null}
                        <p className="mt-2 text-sm leading-6 text-muted-soft">
                          Check this against your document. If the value is wrong, do not save it; select a clearer image and run OCR again. After saving, the date is locked.
                        </p>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p className="rounded-lg border border-line bg-surface-warm p-4 text-sm leading-6 text-muted">
                    Your saved date of birth is locked. Ahoya does not yet have an in-app correction or appeal route. Check the OCR result carefully before saving it.
                  </p>
                )}
              </div>
            </div>
          ) : null}

          <div>
            <label className="mb-2 block text-sm font-medium" htmlFor="cover-alt-text">
              Cover image description
            </label>
            <input
              className="w-full rounded-none border border-line-strong bg-surface-warm px-4 py-3 text-base focus-visible:border-brand"
              id="cover-alt-text"
              maxLength={250}
              onChange={(event) => setCoverAltText(event.target.value)}
              value={coverAltText}
            />
            <p className="mt-2 text-sm leading-6 text-muted-soft">
              This description is saved with your private cover image.
            </p>
          </div>

          <div className="border-t border-line pt-7">
            <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">
                  Private details
                </p>
                <h2 className="mt-2 font-serif text-2xl font-medium tracking-[-0.03em] sm:text-3xl">
                  Contact information
                </h2>
              </div>
              <p className="text-sm text-muted">
                {settings?.contact_email_changes_remaining ?? 2} of 2 email changes available
              </p>
            </div>
            <div className="grid gap-6 sm:grid-cols-2">
              <div>
                <label className="mb-2 block text-sm font-medium" htmlFor="contact-email">
                  Contact email
                </label>
                <input
                  autoComplete="email"
                  className="w-full rounded-none border border-line-strong bg-surface-warm px-4 py-3 text-base focus-visible:border-brand"
                  id="contact-email"
                  maxLength={254}
                  onChange={(event) => setContactEmail(event.target.value)}
                  type="email"
                  value={contactEmail}
                />
                <p className="mt-2 text-sm leading-6 text-muted">
                  Private to you. No verification email is sent.
                </p>
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium" htmlFor="phone-number">
                  Phone number
                </label>
                <input
                  autoComplete="tel"
                  className="w-full rounded-none border border-line-strong bg-surface-warm px-4 py-3 text-base focus-visible:border-brand"
                  id="phone-number"
                  inputMode="tel"
                  maxLength={32}
                  onChange={(event) => setPhoneNumber(event.target.value)}
                  type="tel"
                  value={phoneNumber}
                />
                <p className="mt-2 text-sm leading-6 text-muted">
                  Include + and your country code. It is private; no SMS is sent.
                </p>
              </div>
            </div>
            <p className="mt-5 text-xs leading-5 text-muted-faint">
              Both fields are optional. Clear a field and save to remove it from your profile.
            </p>
            <p className="mt-5 border-l-2 border-brand pl-4 text-sm leading-6 text-muted">
              You sign in with the email and password you registered with, or with Google
              when Google sign-in is configured. These private contact details do not sign
              you in, link accounts, or recover a password, and no verification or
              password-reset email is sent yet.
            </p>
            <p className="mt-2 text-xs leading-5 text-muted-faint">
              Contact email changes are limited to two in a rolling seven-day period.
            </p>
          </div>

          {collectionEnabled && notice && !savedDateOfBirth ? (
            <p className="text-xs leading-5 text-muted-faint">Notice: {notice}</p>
          ) : null}

          <div className="space-y-4 border-t border-line pt-6">
            <h2 className="text-sm font-semibold">Before you continue</h2>
            <p className="rounded-lg border border-warning-line bg-warning-surface p-4 text-sm leading-6 text-warning-ink">
              These are alpha draft notices. Aesthetica’s remaining company and contact details and independent legal review will be added in a future version.
            </p>
            {!settings?.terms_accepted ? (
              <label className="flex items-start gap-3 text-sm leading-6 text-ink-soft">
                <input
                  checked={termsAccepted}
                  className="mt-1 size-4 accent-brand"
                  onChange={(event) => setTermsAccepted(event.target.checked)}
                  type="checkbox"
                />
                <span>I agree to Ahoya’s alpha draft <Link className="font-medium text-brand underline underline-offset-2" href="/terms">Terms of Service</Link>.</span>
              </label>
            ) : (
              <p className="text-sm text-muted">You accepted the current Terms of Service.</p>
            )}
            {!settings?.privacy_accepted ? (
              <label className="flex items-start gap-3 text-sm leading-6 text-ink-soft">
                <input
                  checked={privacyAccepted}
                  className="mt-1 size-4 accent-brand"
                  onChange={(event) => setPrivacyAccepted(event.target.checked)}
                  type="checkbox"
                />
                <span>I have read Ahoya’s alpha draft <Link className="font-medium text-brand underline underline-offset-2" href="/privacy">Privacy Notice</Link>.</span>
              </label>
            ) : (
              <p className="text-sm text-muted">You accepted the current Privacy Notice.</p>
            )}
          </div>

          <button
            className="rounded-none bg-brand px-7 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-brand-hover disabled:cursor-wait disabled:bg-disabled"
            disabled={saving || belowMinimumAge || (!settings?.terms_accepted && !termsAccepted) || (!settings?.privacy_accepted && !privacyAccepted) || (collectionEnabled && !savedDateOfBirth && !dateOfBirthFromOcr)}
            type="submit"
          >
            {saving ? "Saving…" : "Save profile"}
          </button>
          </form>
          <AccountExportSection exporting={exporting} onExport={() => void downloadAccountExport()} />
        </>
      ) : null}
    </section>
  );
}
