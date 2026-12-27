"use client";

import { useState, type ChangeEvent } from "react";
import { createWorker, OEM } from "tesseract.js";

import { extractDateOfBirth, extractName } from "../lib/id-ocr-parser.mjs";

type IdAssistedResult = {
  dateOfBirth: string;
  displayName: string | null;
};

type IdAssistedScreeningProps = {
  disabled: boolean;
  onBeforeProcess: () => Promise<boolean>;
  onExtracted: (result: IdAssistedResult) => void;
};

const maxImageBytes = 10 * 1024 * 1024;

export function IdAssistedScreening({ disabled, onBeforeProcess, onExtracted }: IdAssistedScreeningProps) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function recognizeImage(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setError(null);
    setMessage("");
    setProgress(0);
    if (!new Set(["image/jpeg", "image/png", "image/webp"]).has(file.type)) {
      setError("Choose a JPEG, PNG, or WebP image.");
      input.value = "";
      return;
    }
    if (file.size > maxImageBytes) {
      setError("Choose an image smaller than 10 MB.");
      input.value = "";
      return;
    }

    try {
      if (!(await onBeforeProcess())) {
        setError("Your ID processing consent could not be recorded. Try again before OCR starts.");
        input.value = "";
        return;
      }
    } catch {
      setError("Your ID processing consent could not be recorded. Try again before OCR starts.");
      input.value = "";
      return;
    }

    setBusy(true);
    setMessage("Preparing private, on-device text recognition.");
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
    try {
      worker = await createWorker("eng", OEM.LSTM_ONLY, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr/core",
        langPath: "/ocr/lang",
        gzip: true,
        logger: (event) => {
          if (typeof event.progress === "number") {
            setProgress(Math.max(0, Math.min(100, Math.round(event.progress * 100))));
          }
          if (event.status === "recognizing text") {
            setMessage("Reading text in this browser. The image is not uploaded.");
          }
        },
      });
      const result = await worker.recognize(file);
      const dateOfBirth = extractDateOfBirth(result.data.text);
      const displayName = extractName(result.data.text);
      if (!dateOfBirth) {
        setError(
          "Ahoya could not read one clear date next to a DOB label. Try a sharp, well-lit image with the English DOB text visible.",
        );
        return;
      }

      onExtracted({ dateOfBirth, displayName });
      setMessage("Text read in this browser. Review the suggested name and date of birth against your document.");
      setProgress(100);
    } catch {
      setError("On-device text recognition could not start. Check that the page assets loaded, then try again.");
    } finally {
      if (worker) await worker.terminate().catch(() => undefined);
      input.value = "";
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium" htmlFor="government-id-image">
        Government ID image for on-device OCR
      </label>
      <input
        accept="image/jpeg,image/png,image/webp"
        className="block w-full text-sm file:mr-3 file:rounded-sm file:border file:border-[#b9bbb7] file:bg-white file:px-4 file:py-2 file:font-medium"
        disabled={disabled || busy}
        id="government-id-image"
        onChange={(event) => void recognizeImage(event)}
        type="file"
      />
      {busy ? (
        <div aria-live="polite" className="space-y-2" role="status">
          <div className="h-1.5 overflow-hidden bg-[#e4e5e2]" aria-hidden="true">
            <div className="h-full bg-[#a90000] transition-[width]" style={{ width: `${progress}%` }} />
          </div>
          <p className="text-sm text-[#51534f]">{message} {progress > 0 ? `${progress}%` : ""}</p>
        </div>
      ) : message ? (
        <p aria-live="polite" className="text-sm text-[#245b30]" role="status">{message}</p>
      ) : null}
      {error ? <p className="text-sm text-[#8a1212]" role="alert">{error}</p> : null}
      <p className="text-sm leading-6 text-[#51534f]">
        Alpha OCR recognizes English text in the browser. Ahoya does not upload or save the ID image, ID number, or home address. OCR can be wrong and cannot prove that an ID is genuine or belongs to you.
      </p>
    </div>
  );
}
