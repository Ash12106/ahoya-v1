"use client";

import { useEffect, useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";

import { IdAssistedScreening } from "@/components/id-assisted-screening";

type Profile = {
  username: string | null;
  display_name: string;
  date_of_birth: string | null;
  cover_alt_text: string;
  contact_email: string | null;
  phone_number: string | null;
  updated_at: string | null;
  avatar_media_present: boolean;
  cover_media_present: boolean;
};

type ProfileResponse = {
  profile: Profile | null;
  contact_email_changes_remaining: number;
  date_of_birth_collection_enabled: boolean;
  minimum_age_years: number;
  date_of_birth_consent_notice: string | null;
  date_of_birth_consent_notice_version: string | null;
  terms_of_service_notice_version: string;
  privacy_notice_version: string;
  terms_accepted: boolean;
  privacy_accepted: boolean;
};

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
        if (data.profile) {
          setUsername(data.profile.username ?? "");
          setDisplayName(data.profile.display_name);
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
          contact_email: contactEmail.trim() || null,
          phone_number: phoneNumber.trim() || null,
          ...(collectionEnabled && dateOfBirth.length > 0 && !savedDateOfBirth
            ? { date_of_birth: dateOfBirth, date_of_birth_source: "on_device_ocr" }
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
      className="profile-enter w-full max-w-4xl border border-[#d4d4d1] bg-[#fcfaf6] p-5 sm:p-8 lg:p-11"
    >
      <div className="mb-9 border-b border-[#d4d4d1] pb-8 sm:mb-11 sm:pb-10">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#a90000]">
          02 / 02 <span className="mx-2 text-[#888986]">·</span> Profile setup
        </p>
        <h1
          className="mt-5 max-w-xl font-serif text-4xl font-medium leading-[1.02] tracking-[-0.045em] sm:text-6xl"
          id="profile-heading"
        >
          Make your profile yours.
        </h1>
        <p className="mt-5 max-w-xl text-base leading-7 text-[#51534f] sm:text-lg sm:leading-8">
          Choose your username and display name, then review the private details and notices below.
        </p>
      </div>

      <ol aria-label="Account setup progress" className="profile-progress">
        <li className="profile-progress-done"><span aria-hidden="true">✓</span><span>Account</span></li>
        <li aria-current="step" className="profile-progress-current"><span>02</span><span>Profile</span></li>
      </ol>

      <p aria-live="polite" className="sr-only" role="status">
        {status}
      </p>

      {status === "Your profile was saved." ? (
        <p
          aria-live="polite"
          className="mb-6 rounded-lg border border-[#b8d6bd] bg-[#f1f8f2] p-4 text-sm font-medium text-[#245b30]"
          role="status"
        >
          Your profile was saved. Your changes are now stored.
        </p>
      ) : null}

      {!settings && !error ? (
        <p className="text-sm text-[#59636a]">Loading profile settings…</p>
      ) : null}

      {error ? (
        <p className="mb-6 rounded-lg bg-[#fff1f0] p-4 text-sm text-[#8a1212]" role="alert">
          {error}
        </p>
      ) : null}

      {settings && !collectionEnabled ? (
        <div className="rounded-xl border border-[#e3d4b2] bg-[#fffaf0] p-5 text-sm leading-6 text-[#574625]" role="status">
          The 16+ age check is currently disabled. You can save the rest of your profile now; date of birth will be enabled after its privacy notice and encryption settings are configured.
        </div>
      ) : null}

      {settings ? (
        <>
          <form className="space-y-8" onSubmit={saveProfile}>
          <section aria-labelledby="identity-heading" className="profile-form-section">
            <div className="profile-section-heading">
              <span aria-hidden="true">01</span>
              <div><h2 id="identity-heading">The basics</h2><p>Your name and unique username</p></div>
            </div>
            <div className="grid gap-6 sm:grid-cols-2">
              <div>
                <label className="mb-2 block text-sm font-medium" htmlFor="username">Username</label>
                <input autoCapitalize="none" autoComplete="username" className="profile-input" id="username" maxLength={24} minLength={3} onChange={(event) => setUsername(event.target.value)} pattern="[A-Za-z0-9_]{3,24}" required spellCheck={false} value={username} />
                <p className="mt-2 text-sm leading-6 text-[#59636a]">Choose 3–24 letters, numbers, or underscores. Usernames are case-insensitive and must be unique.</p>
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium" htmlFor="display-name">Display name</label>
                <input autoComplete="name" className="profile-input" id="display-name" maxLength={80} onChange={(event) => setDisplayName(event.target.value)} required value={displayName} />
                <p className="mt-2 text-sm leading-6 text-[#59636a]">This is the name shown on your profile.</p>
              </div>
            </div>
          </section>

          <section aria-labelledby="photos-heading" className="profile-form-section">
            <div className="profile-section-heading">
              <span aria-hidden="true">+</span>
              <div><h2 id="photos-heading">Add a little character</h2><p>Photos are optional and stored privately</p></div>
            </div>
            <div className="grid gap-6 border-y border-[#d4d4d1] py-6 sm:grid-cols-2">
            {(["avatar", "cover"] as const).map((kind) => {
              const present = kind === "avatar" ? avatarPresent : coverPresent;
              const label = kind === "avatar" ? "Profile photo" : "Cover image";
              const limit = kind === "avatar" ? "5 MB" : "10 MB";
              return (
                <div key={kind}>
                  <label className="mb-2 block text-sm font-medium" htmlFor={`${kind}-upload`}>
                    {label}
                  </label>
                  {present ? (
                    <Image
                      alt={kind === "avatar" ? "Your profile photo" : "Your cover image"}
                      className="mb-3 max-h-48 w-full object-cover"
                      height={192}
                      key={`${kind}-${mediaVersion}`}
                      src={`/api/profile/media/${kind}?v=${mediaVersion}`}
                      unoptimized
                      width={480}
                    />
                  ) : null}
                  <input
                    accept="image/jpeg,image/png,image/webp"
                    className="block w-full text-sm"
                    disabled={mediaBusy}
                    id={`${kind}-upload`}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      if (file) void uploadMedia(kind, file);
                      event.currentTarget.value = "";
                    }}
                    type="file"
                  />
                  <p className="mt-2 text-sm leading-6 text-[#59636a]">
                    Private image storage. JPEG, PNG, or WebP up to {limit}; Ahoya converts it to WebP.
                  </p>
                  {present ? (
                    <button className="mt-2 text-sm font-medium text-[#a90000] underline" disabled={mediaBusy} onClick={() => void deleteMedia(kind)} type="button">
                      Remove {kind === "avatar" ? "photo" : "cover"}
                    </button>
                  ) : null}
                </div>
              );
            })}
            </div>
            <div className="mt-6">
              <label className="mb-2 block text-sm font-medium" htmlFor="cover-alt-text">Cover image description</label>
              <input className="profile-input" id="cover-alt-text" maxLength={250} onChange={(event) => setCoverAltText(event.target.value)} value={coverAltText} />
              <p className="mt-2 text-sm leading-6 text-[#59636a]">This description is saved with your private cover image.</p>
            </div>
          </section>

          {collectionEnabled ? (
            <section aria-labelledby="age-heading" className="profile-form-section">
              <div className="profile-section-heading">
                <span aria-hidden="true">02</span>
                <div><h2 id="age-heading">Age screening</h2><p>Review the age-screening details before continuing</p></div>
              </div>
              <div className="space-y-5 border-y border-[#d4d4d1] py-7">
                <div>
                  <h3 className="font-serif text-2xl font-medium tracking-[-0.03em] sm:text-3xl">
                    {savedDateOfBirth ? "Your date of birth is locked." : "Read your date of birth from an ID."}
                  </h3>
                  <p className="mt-3 max-w-2xl text-sm leading-6 text-[#51534f]">
                    Ahoya alpha reads English text on an Aadhaar card, voter ID, or driving licence in this browser. OCR can be wrong and cannot authenticate your ID or prove it belongs to you. Your home address and ID number are not saved.
                    {" "}<Link className="font-medium text-[#a90000] underline underline-offset-2" href="/id-processing">Read the ID processing notice.</Link>
                  </p>
                </div>
                {!savedDateOfBirth ? (
                  <>
                    <label className="flex items-start gap-3 text-sm leading-6 text-[#414a4f]">
                      <input
                        checked={idProcessingConsent}
                        className="mt-1 size-4 accent-[#a90000]"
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
                          className="block w-full border border-[#b9bbb7] bg-white px-4 py-3 text-base"
                          id="date-of-birth"
                        >
                          {dateOfBirth.split("-").reverse().join("-")}
                        </output>
                        {belowMinimumAge ? (
                          <p className="mt-3 rounded-lg border border-[#e3d4b2] bg-[#fffaf0] p-4 text-sm leading-6 text-[#574625]" role="alert">
                            This date indicates that you are under {minimumAgeYears}. The guardian approval flow is not available in this alpha, so you cannot complete profile setup yet. Do not change your date to bypass the age check.
                          </p>
                        ) : null}
                        <p className="mt-2 text-sm leading-6 text-[#59636a]">
                          Check this against your document. If the value is wrong, do not save it; select a clearer image and run OCR again. After saving, the date is locked.
                        </p>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p className="rounded-lg border border-[#d4d4d1] bg-white p-4 text-sm leading-6 text-[#51534f]">
                    Your saved date of birth is locked. Ahoya does not yet have an in-app correction or appeal route. Check the OCR result carefully before saving it.
                  </p>
                )}
              </div>
            </section>
          ) : null}

          <section aria-labelledby="contact-heading" className="profile-form-section">
            <div className="mb-6 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div className="profile-section-heading mb-0">
                <span aria-hidden="true">{collectionEnabled ? "03" : "02"}</span>
                <div><h2 id="contact-heading">Contact information</h2><p>Private details for your account</p></div>
              </div>
              <p className="text-sm text-[#51534f]">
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
                  className="w-full rounded-none border border-[#b9bbb7] bg-white px-4 py-3 text-base focus-visible:border-[#a90000]"
                  id="contact-email"
                  maxLength={254}
                  onChange={(event) => setContactEmail(event.target.value)}
                  type="email"
                  value={contactEmail}
                />
                <p className="mt-2 text-sm leading-6 text-[#51534f]">
                  Private to you. No verification email is sent.
                </p>
              </div>
              <div>
                <label className="mb-2 block text-sm font-medium" htmlFor="phone-number">
                  Phone number
                </label>
                <input
                  autoComplete="tel"
                  className="w-full rounded-none border border-[#b9bbb7] bg-white px-4 py-3 text-base focus-visible:border-[#a90000]"
                  id="phone-number"
                  inputMode="tel"
                  maxLength={32}
                  onChange={(event) => setPhoneNumber(event.target.value)}
                  type="tel"
                  value={phoneNumber}
                />
                <p className="mt-2 text-sm leading-6 text-[#51534f]">
                  Include + and your country code. It is private; no SMS is sent.
                </p>
              </div>
            </div>
            <p className="mt-5 text-xs leading-5 text-[#686a66]">
              Both fields are optional. Clear a field and save to remove it from your profile.
            </p>
            <p className="mt-5 border-l-2 border-[#a90000] pl-4 text-sm leading-6 text-[#51534f]">
              Ahoya uses Google sign-in. These contact details do not sign you in, link accounts,
              or recover a password.
            </p>
            <p className="mt-2 text-xs leading-5 text-[#686a66]">
              Contact email changes are limited to two in a rolling seven-day period.
            </p>
          </section>

          {collectionEnabled && notice && !savedDateOfBirth ? (
            <p className="text-xs leading-5 text-[#686a66]">Notice: {notice}</p>
          ) : null}

          <section aria-labelledby="consent-heading" className="profile-form-section space-y-4">
            <div className="profile-section-heading mb-0">
              <span aria-hidden="true">{collectionEnabled ? "04" : "03"}</span>
              <div><h2 id="consent-heading">Review and agree</h2><p>Current alpha notices are identified below</p></div>
            </div>
            <p className="rounded-lg border border-[#e3d4b2] bg-[#fffaf0] p-4 text-sm leading-6 text-[#574625]">
              These are alpha draft notices. Aesthetica’s remaining company and contact details and independent legal review will be added in a future version.
            </p>
            {!settings?.terms_accepted ? (
              <label className="flex items-start gap-3 text-sm leading-6 text-[#414a4f]">
                <input
                  checked={termsAccepted}
                  className="mt-1 size-4 accent-[#a90000]"
                  onChange={(event) => setTermsAccepted(event.target.checked)}
                  type="checkbox"
                />
                <span>I agree to Ahoya’s alpha draft <Link className="font-medium text-[#a90000] underline underline-offset-2" href="/terms">Terms of Service</Link>.</span>
              </label>
            ) : (
              <p className="text-sm text-[#51534f]">You accepted the current Terms of Service.</p>
            )}
            {!settings?.privacy_accepted ? (
              <label className="flex items-start gap-3 text-sm leading-6 text-[#414a4f]">
                <input
                  checked={privacyAccepted}
                  className="mt-1 size-4 accent-[#a90000]"
                  onChange={(event) => setPrivacyAccepted(event.target.checked)}
                  type="checkbox"
                />
                <span>I have read Ahoya’s alpha draft <Link className="font-medium text-[#a90000] underline underline-offset-2" href="/privacy">Privacy Notice</Link>.</span>
              </label>
            ) : (
              <p className="text-sm text-[#51534f]">You accepted the current Privacy Notice.</p>
            )}
          </section>

          <button
            className="rounded-none bg-[#a90000] px-7 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#850000] disabled:cursor-wait disabled:bg-[#8d9295]"
            disabled={saving || belowMinimumAge || (!settings?.terms_accepted && !termsAccepted) || (!settings?.privacy_accepted && !privacyAccepted) || (collectionEnabled && !savedDateOfBirth && !dateOfBirthFromOcr)}
            type="submit"
          >
            {saving ? "Saving…" : "Save profile"}
          </button>
          </form>
          <section
            aria-labelledby="account-export-heading"
            className="mt-10 border-t border-[#d4d4d1] pt-8"
          >
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#a90000]">
                Your data
              </p>
              <h2
                className="mt-3 font-serif text-2xl font-medium tracking-[-0.03em] sm:text-3xl"
                id="account-export-heading"
              >
                Take a copy with you.
              </h2>
              <p
                className="mt-3 text-sm leading-6 text-[#51534f]"
                id="account-export-description"
              >
                Download the account, profile, and consent records Ahoya stores for you. Any saved
                date of birth and private contact details are included. Google account data is
                managed by Google and is not part of this export.
              </p>
            </div>
            <button
              aria-describedby="account-export-description"
              className="mt-5 rounded-none border border-[#151515] px-6 py-3 text-sm font-semibold text-[#151515] transition-colors hover:bg-[#151515] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a90000] disabled:cursor-wait disabled:opacity-60"
              disabled={exporting}
              onClick={() => void downloadAccountExport()}
              type="button"
            >
              {exporting ? "Preparing download…" : "Download account data (JSON)"}
            </button>
          </section>
        </>
      ) : null}
    </section>
  );
}
