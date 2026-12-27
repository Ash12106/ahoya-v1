import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Image from "next/image";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

function legalFilePath(fileName: string): string {
  const containerPath = resolve(process.cwd(), "legal-content", fileName);
  try {
    readFileSync(containerPath, "utf8");
    return containerPath;
  } catch {
    return resolve(process.cwd(), "../../docs/legal/drafts", fileName);
  }
}

function inlineText(value: string): ReactNode[] {
  return value.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g).map((part, index) => {
    const key = `${index}-${part.slice(0, 12)}`;
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link) {
      const href = link[2];
      if (href.startsWith("/") || href.startsWith("https://")) {
        return <a className="text-[#a90000] underline underline-offset-2" href={href} key={key}>{link[1]}</a>;
      }
    }
    return <Fragment key={key}>{part.replaceAll("**", "")}</Fragment>;
  });
}

function renderMarkdown(markdown: string): ReactNode[] {
  const blocks: ReactNode[] = [];
  const lines = markdown.split("\n");
  let paragraph: string[] = [];
  let list: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push(<p className="mt-4 text-sm leading-7 text-[#414a4f]" key={`p-${blocks.length}`}>{inlineText(paragraph.join(" "))}</p>);
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list.length) {
      blocks.push(
        <ul className="mt-4 list-disc space-y-2 pl-6 text-sm leading-7 text-[#414a4f]" key={`ul-${blocks.length}`}>
          {list.map((item) => <li key={`${blocks.length}-${item.slice(0, 24)}`}>{inlineText(item)}</li>)}
        </ul>,
      );
      list = [];
    }
  };

  for (const sourceLine of lines) {
    const line = sourceLine.trim();
    if (!line || line === "---") {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length;
      blocks.push(
        level === 1 ? (
          <h1 className="mt-7 font-serif text-4xl leading-tight tracking-[-0.04em] sm:text-5xl" key={`h-${blocks.length}`}>{inlineText(heading[2])}</h1>
        ) : (
          <h2 className="mt-8 font-serif text-2xl leading-tight tracking-[-0.025em] sm:text-3xl" key={`h-${blocks.length}`}>{inlineText(heading[2])}</h2>
        ),
      );
      continue;
    }
    if (line.startsWith("- ")) {
      flushParagraph();
      list.push(line.slice(2));
      continue;
    }
    flushList();
    paragraph.push(line.startsWith("> ") ? line.slice(2) : line);
  }
  flushParagraph();
  flushList();
  return blocks;
}

export function LegalDocumentPage({ fileName }: { fileName: string }) {
  const document = readFileSync(legalFilePath(fileName), "utf8");
  return (
    <main className="min-h-screen bg-[#e7e7e4] px-5 py-8 text-[#151515] sm:px-10 sm:py-14">
      <div className="mx-auto w-full max-w-4xl">
        <header className="mb-8 flex items-center justify-between">
          <Link aria-label="Ahoya home" className="rounded-sm" href="/">
            <Image alt="" className="h-10 w-auto" height={130} src="/ahoya-logo.png" unoptimized width={254} />
          </Link>
          <Link className="text-sm font-medium text-[#51534f] underline underline-offset-4" href="/profile">Back to onboarding</Link>
        </header>
        <article className="border border-[#d4d4d1] bg-[#f9f9f7] px-6 py-8 shadow-[0_24px_80px_-52px_rgba(0,0,0,0.45)] sm:px-12 sm:py-12">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#a90000]">Aesthetica · Ahoya alpha</p>
          <div className="mt-7">{renderMarkdown(document)}</div>
        </article>
      </div>
    </main>
  );
}
