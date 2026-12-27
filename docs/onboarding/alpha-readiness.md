# Ahoya alpha onboarding readiness

This file records what the current branch implements and which account flows are still unavailable. It is not a production launch checklist or a legal approval.

## Implemented in the alpha branch

- Email/password sign-up and sign-in with MongoDB-backed application sessions, auto sign-in after sign-up into onboarding, and Google sign-in only when it is configured for the deployment.
- A private profile form backed by the live API, including a unique username, display name, optional contact email and phone, private profile media, and account export.
- Separate, versioned consent receipts for the alpha Terms draft, Privacy draft, and ID-assisted age-screening notice.
- English OCR using self-hosted Tesseract.js worker, core, and language assets in the browser. The image is not posted to the Ahoya API or FreeAI. The current parser only suggests a labeled name and DOB. Users review the suggestion; DOB is encrypted and locked after its first successful save.
- Draft Terms, Privacy, and ID-processing pages. They name Aesthetica and intentionally leave other company/contact details for a future version.
- An explicit under-16 message. The current profile API rejects a DOB under 16; this branch does not create under-16 accounts.

## Not implemented

- Email verification mail and password-reset mail. No mail sender is configured, so a forgotten password cannot currently be recovered by email.
- Guardian email, guardian verification/approval, guardian controls, guardian-approved posts/groups, or restricted under-16 access. Do not describe the alpha as supporting these flows.
- Email delivery through Cloudflare Email Service. No email sender is configured in the application. Cloudflare's free Email Service plan only sends to already verified destinations in the same Cloudflare account; arbitrary user and guardian recipients need an eligible sending setup.
- OCR correction/appeal support after DOB is saved. A user should check OCR output before saving; the UI does not let the user manually change the extracted DOB.
- Recognition validation for each Indian ID layout or language. OCR may fail and does not authenticate an ID or its holder.
- Approved legal terms, final operator/contact/grievance details, and a complete retention/deletion schedule.

## Local configuration

The root `.env.example` is a template. The actual ignored `.env` is in the Ahoya-v2 repository root, alongside `docker-compose.yml`. DOB collection stays disabled by default. The API only accepts DOB after its notice text/version and a valid 32-byte PII encryption key are configured. Do not paste secrets into chat, documentation, or Git.

## Alpha release boundary

Use this branch for local alpha review only until authentication recovery, guardian flows, legal review, actual mail delivery, and ID-layout testing are implemented and reviewed. The Terms and Privacy versions are `terms-alpha-v1` and `privacy-alpha-v1`; changing the copy requires a new version identifier and corresponding consent behavior.
