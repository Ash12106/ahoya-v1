# Ahoya ID-assisted age screening and prefill notice — Draft

**Status:** Alpha draft. Must be separately accepted before OCR runs; legal review required before public launch.
**Draft date:** 2026-12-27
**Operator name:** Aesthetica. Further company and contact details will be added in a future version.

## What this feature does

Ahoya alpha lets a signed-in person choose a JPEG, PNG, or WebP image from their device. Tesseract.js English OCR runs in the browser using worker and language assets served by Ahoya. The current parser only suggests a name when it sees a supported English name label and a date of birth when it sees a supported English DOB label. It does not extract an address, contact details, document number, or other fields. OCR may not recognize every Indian ID layout or language. OCR is **ID-assisted age screening**, not official identity verification; it cannot establish that a document is genuine or belongs to the person who uploaded it.

## What Ahoya intends to save

- The user reviews suggestions. The name may be saved to the profile; the date of birth is encrypted and, after the first successful save, locked against ordinary editing.
- No address, contact detail, document number, or full OCR text is saved by this feature.
- The image is processed locally in the browser. Ahoya's OCR flow does not upload it to the Ahoya API or to FreeAI. The input is cleared and the OCR worker is terminated when processing finishes.
- The image remains under the browser and device's local handling while the user selects and processes it. Ahoya cannot describe the browser, operating system, or device's local temporary-memory behavior as a server-side deletion guarantee.

## What is sent to an OCR provider

No external OCR provider receives the image in the current alpha implementation. OCR worker, core, and English language assets are served from Ahoya's own web origin. This describes the current code path and must be rechecked if OCR is changed or deployed through a third-party asset host.

## Choices and alternatives

The user must be able to decline ID upload. If ID-assisted screening is required to complete a particular age-restricted flow, Ahoya must explain that before upload and provide an appropriate alternative/manual review path if one is approved. Users must be able to edit OCR suggestions before a DOB is saved and locked; OCR mistakes must not silently become permanent profile data.

## Under-18 accounts

The requested guardian flow is not implemented in this alpha. If a recognized DOB is below 16, the API rejects profile completion; the user cannot continue through this OCR age-screening path yet. The requested future flow is a guardian email and approval, guardian-approved posts and groups, and no direct messages. Guardian identity checks, permission settings, withdrawal, appeal, and age 16–17 behavior remain to be designed and reviewed. Do not treat this alpha as supporting under-16 accounts.

## Consent checkbox text — current alpha wording

> I agree to use English OCR in this browser to suggest my name and date of birth from the image I select. OCR can be wrong and does not verify my identity or document. I will review the result before saving. Ahoya does not upload the image to its API or send it to FreeAI, and this feature does not save an address or ID number.

This checkbox is separate, unchecked by default, and required before OCR starts. The Alpha draft status and limitations must remain visible.

## Operator contact

Further company, privacy-contact, and grievance details will be added in a future version.
