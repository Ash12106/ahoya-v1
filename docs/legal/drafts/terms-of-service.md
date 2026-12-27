# Ahoya Terms of Service — Draft for review

**Status:** Alpha draft. Legal review required before public launch.
**Draft date:** 2026-12-27
**Operator name:** Aesthetica. Further company and contact details will be added in a future version.
**Proposed launch market:** India only.

This alpha draft is a starting point for review by qualified Indian counsel. It is not legal advice. The Operator has asked to publish only the company name in this version; the remaining company details will be added in a future version.

## 1. Who operates Ahoya

Ahoya is operated by **Aesthetica** (the “Operator”). Additional company and contact details are planned for a future version.

## 2. Eligibility and accounts

Ahoya is intended to launch for people in India. Users must provide accurate information, keep access credentials secure, and use only accounts they are authorised to use. The current alpha supports email/password accounts and, only when it is configured for the deployment, Google sign-in. Email verification and password-reset mail are not configured yet, so a forgotten password cannot currently be recovered by email; users must keep their password safe.

The requested guardian approval and account-controls flow is not implemented. The current profile API rejects a date of birth showing the person is under 16. Do not treat this alpha as supporting under-16 accounts or as having an implemented guardian process.

The future product direction requested for guardian-approved accounts belonging to users under 16 is: no direct messages; posts and group participation require guardian approval; the guardian can choose the content and visibility controls available for the account. These controls are not implemented. Rules for ages 16–17 and the full set of guardian controls need confirmation before launch.

## 3. Profiles and identity-assisted age screening

Users may choose an image from their device so English OCR running in the browser can suggest a labeled name and date of birth. The current implementation uses self-hosted Tesseract.js assets and does not send the image to the Ahoya API or FreeAI. Ahoya describes this as **ID-assisted age screening**. OCR does not authenticate a document, establish that it belongs to the uploader, or provide official identity verification. It does not extract address, contact details, document number, or full OCR text for saving.

Users must review the suggestions before choosing to save them. The date of birth is encrypted and locked after the first successful profile save. OCR results may be wrong; a user must not be treated as identity verified because of an OCR result. The correction and appeal path is still to be defined.

The image is processed in the browser and is not sent to the Ahoya API or FreeAI in this alpha. This describes the current code path and must be revised before using an external OCR provider or external asset host.

## 4. Acceptable use and safety

Users may not use Ahoya to threaten, harass, exploit, impersonate, unlawfully discriminate against, or expose private information about others; to share illegal content; to evade age or guardian controls; or to compromise the service. Users must respect other people's rights and only upload material they may lawfully share.

Ahoya may review reports, limit features, remove content, suspend an account, or close an account when reasonably necessary to protect people, comply with law, or enforce these Terms. The reporting, appeal, moderation, and emergency escalation processes must be published before public launch.

## 5. User content and service rights

Users keep rights they hold in content they create. They give Ahoya the limited permission needed to host, process, display, and transmit that content to operate features they use, subject to their audience and privacy settings. The final licence duration, deletion treatment, and treatment of backups must be reviewed and made consistent with the actual system.

Ahoya's name, logo, software, and service design belong to the Operator or its licensors. Users receive a limited, revocable permission to use the service in line with these Terms.

## 6. Availability, changes, and termination

Ahoya may change or discontinue features for safety, technical, or legal reasons. The Operator will explain material changes and provide any notice required by applicable law. Users may stop using Ahoya and may request account closure through the published process. The deletion and export processes, including backup expiry, must be implemented and documented before the Terms promise a specific timeframe.

## 7. Disclaimers and liability

To the extent permitted by applicable law, Ahoya is provided without a promise of uninterrupted availability, error-free OCR, identity authentication, or a particular outcome from age screening. Nothing in these Terms removes a right or remedy that cannot lawfully be limited. Any liability limits must be written and reviewed by Indian counsel before publication; this draft deliberately does not invent a cap.

## 8. Governing law and contact

These Terms are intended to be governed by the laws applicable in India, subject to mandatory consumer and other statutory rights. The exact dispute forum and jurisdiction need legal review and must not be inferred solely from the Operator's stated location.

**Operator contact:** Further details will be added in a future version.

## Decisions required before approval

- Add Aesthetica's remaining company, registered-address, and public contact details in a future version.
- Confirm whether all users under 18 require guardian approval in India and specify controls for ages 16–17.
- Define verified-guardian checks, consent withdrawal, guardian replacement, and the child's access if approval is withdrawn.
- Define moderation, reporting, appeal, account closure, export, deletion, and backup timelines.
- Approve the service licence, disputes, liability language, and any other mandatory India-specific clauses with counsel.
- Recheck that OCR remains local and its assets remain self-hosted; revise this draft before any external OCR provider or asset host is introduced.
