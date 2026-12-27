# Ahoya Privacy Notice — Draft for review

**Status:** Alpha draft. Legal review required before public launch.
**Draft date:** 2026-12-27
**Operator name:** Aesthetica. Further company and contact details will be added in a future version.
**Proposed launch market:** India only.

This alpha draft must be reviewed by qualified Indian privacy counsel and reconciled with the actual deployed architecture, vendors, retention jobs, and user rights flow before public launch. It is not legal advice. The Operator has asked to publish only the company name in this version; the remaining company details will be added in a future version.

## 1. Who is responsible

Ahoya is operated by Aesthetica. Further company, registered-address, privacy-contact, and grievance-contact details will be added in a future version.

## 2. Information Ahoya may process

The planned account and social features may process:

- Account details needed to create and secure an account. The current alpha supports email/password accounts and, only when it is configured for the deployment, Google sign-in. It stores application session records and security events, plus a hashed password for email/password accounts. Email verification and password-reset mail are not configured yet, so no verification or reset email is sent and a forgotten password cannot currently be recovered by email. Contact email and phone number are optional private profile fields and are not used to sign in or recover an account.
- Profile information the user chooses to provide, such as username, display name, bio, profile media, and private contact fields.
- For ID-assisted age screening, the user selects a JPEG, PNG, or WebP image and English OCR runs in the browser using assets served by Ahoya. The parser may suggest a labeled name and a date of birth; it does not extract an address, contact detail, document number, or full OCR text for saving.
- Posts, group activity, reports, and guardian settings that users choose to use.
- Essential cookies and technical data needed for sign-in, session security, abuse prevention, and service operation.

Only data necessary for a feature should be collected. The final field list and whether profile name is prefilled or saved must match the user experience and API.

## 3. Purposes

Ahoya currently processes information to create and secure email/password accounts (and Google sign-in accounts where Google sign-in is configured), provide profile settings, store optional private contact fields, perform on-device ID-assisted age screening and prefill, prevent abuse, and provide the current account export and sign-out functions. Guardian approval, email verification mail, password-reset mail, and guardian or security email delivery are not configured in this alpha. Information must not be repurposed for advertising or unrelated profiling without a separate, clear basis and notice.

## 4. ID-assisted age screening and OCR provider

The current OCR feature uses Tesseract.js in the browser with self-hosted English worker/core/language assets. It may return a name only from a supported name label and a date of birth only from a supported DOB label. The user reviews the result. OCR is not official verification and does not authenticate the document or its holder. The date of birth is encrypted and locked after its first successful profile save. The feature does not extract or save an address, contact detail, document number, or full OCR text.

The current OCR path does not send the image to the Ahoya API or to FreeAI. The image is selected and processed by the browser and is not saved by this feature to Ahoya's persistent storage. This statement applies to the current code path only; it must be revised before using an external OCR provider or external asset host. Local browser or device temporary-memory behavior is outside Ahoya's server-side storage.

The intended India ID types are Aadhaar card, voter ID, and driving licence. The alpha accepts common image formats, but it has not been validated against each ID type or language and does not promise recognition for any specific layout. Aadhaar numbers and other identifiers are not saved by this feature.

## 5. Children and guardian controls

The requested guardian email and approval flow is not implemented. The current profile API rejects a date of birth showing the account holder is under 16, so this alpha does not support under-16 account completion. The requested future direction is guardian-approved posts and groups and no direct messages; guardian identity checks and other controls still need design, implementation, and review.

The future direction requested for an approved user under 16 is: no direct messages; guardian-approved posts and group participation; guardian-configured content and visibility controls. These controls are not implemented. The product owner must confirm whether guardian approval applies to every user under 18 in India, and define age 16–17 controls, guardian identity checks, withdrawal, dispute, and retention behavior before launch.

## 6. Sharing and service providers

Ahoya may share limited information with providers that operate authentication (Google authentication only where Google sign-in is configured), MongoDB hosting, Cloudflare R2 media storage, and security infrastructure. The current OCR path is local in the browser. The final notice must name the actual provider legal entities, processing locations, purposes, and retention terms. No provider may be described as having a particular retention or training practice without verified contractual or official documentation.

Ahoya may disclose information when legally required or necessary to address a credible safety or security emergency, subject to applicable law. It does not plan to sell personal data.

## 7. Storage, security, and retention

Ahoya plans to use access controls, encryption for selected sensitive fields, protected sessions, and security monitoring. These controls reduce risk but do not eliminate it. The final description must reflect deployed controls rather than plans.

The exact retention period for account data, DOB, consent receipts, security logs, guardian records, email delivery metadata, OCR requests/results, deleted content, and backups is not yet established in this draft. A documented schedule and tested deletion behavior are required before publication. ID images must be excluded from persistent Ahoya storage; provider-side handling remains an unresolved launch gate.

## 8. Cookies

Ahoya currently documents essential cookies needed for sessions and security. No optional analytics or advertising cookies are described as active. If the site later adds optional cookies or similar tracking, the notice, choice controls, and consent flow must be updated before they are used.

## 9. User choices and requests

Users should be able to request access, correction, export, deletion, and withdrawal of consent through a published privacy contact and in-product process, subject to applicable law and necessary security checks. The exact process, response periods, exceptions, and effects on guardian-approved accounts must be confirmed with counsel and implemented before the notice promises them.

## 10. Contact and changes

**Privacy/grievance contact:** Further details will be added in a future version.

The Operator will publish a version and effective date when this notice is approved. Material changes to purposes, recipients, or sensitive-data processing require an appropriate advance notice and consent flow where required.

## Launch blockers

- Add remaining operator and contact/grievance details in a future version.
- Confirm the current India privacy-law requirements and applicable commencement/rules with counsel, especially for children's data and consent.
- Recheck the OCR data path and self-hosted assets before each release; update this notice before any external OCR provider is introduced.
- Set and implement retention/deletion periods for every listed data class and backup.
- Confirm guardian scope, verification, controls, and withdrawal behavior.
- Publish accurate data-subject request procedures and actual provider list.
