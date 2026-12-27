"use client";

import Image from "next/image";

type MediaKind = "avatar" | "cover";

type Props = {
  avatarPresent: boolean;
  coverPresent: boolean;
  mediaBusy: boolean;
  mediaVersion: number;
  onUpload: (kind: MediaKind, file: File) => void;
  onDelete: (kind: MediaKind) => void;
};

export function ProfileMediaSection({
  avatarPresent,
  coverPresent,
  mediaBusy,
  mediaVersion,
  onUpload,
  onDelete,
}: Props) {
  return (
    <div className="grid gap-6 border-y border-line py-6 sm:grid-cols-2">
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
                if (file) onUpload(kind, file);
                event.currentTarget.value = "";
              }}
              type="file"
            />
            <p className="mt-2 text-sm leading-6 text-muted-soft">
              Private image storage. JPEG, PNG, or WebP up to {limit}; Ahoya converts it to WebP.
            </p>
            {present ? (
              <button
                className="mt-2 text-sm font-medium text-brand underline"
                disabled={mediaBusy}
                onClick={() => onDelete(kind)}
                type="button"
              >
                Remove {kind === "avatar" ? "photo" : "cover"}
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
