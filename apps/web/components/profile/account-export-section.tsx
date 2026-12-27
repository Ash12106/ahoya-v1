"use client";

type Props = {
  exporting: boolean;
  onExport: () => void;
};

export function AccountExportSection({ exporting, onExport }: Props) {
  return (
    <section aria-labelledby="account-export-heading" className="mt-10 border-t border-line pt-8">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand">Your data</p>
        <h2
          className="mt-3 font-serif text-2xl font-medium tracking-[-0.03em] sm:text-3xl"
          id="account-export-heading"
        >
          Take a copy with you.
        </h2>
        <p className="mt-3 text-sm leading-6 text-muted" id="account-export-description">
          Download the account, profile, and consent records Ahoya stores for you. Any saved date
          of birth and private contact details are included. If you signed in with Google,
          your Google account data is managed by Google and is not part of this export.
        </p>
      </div>
      <button
        aria-describedby="account-export-description"
        className="mt-5 rounded-none border border-ink-strong px-6 py-3 text-sm font-semibold text-ink-strong transition-colors hover:bg-ink-strong hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-wait disabled:opacity-60"
        disabled={exporting}
        onClick={onExport}
        type="button"
      >
        {exporting ? "Preparing download…" : "Download account data (JSON)"}
      </button>
    </section>
  );
}
