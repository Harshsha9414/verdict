"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { useVerdict } from "@/lib/store";

const STEPS = [
  { n: "01", label: "Document", href: "/" },
  { n: "02", label: "Questions", href: "/questions" },
  { n: "03", label: "Answers", href: "/results" },
];

export function Shell({ step, children }: { step: 1 | 2 | 3; children: React.ReactNode }) {
  const { run } = useVerdict();
  // Answers stay locked until a run exists, as the redesign asks.
  const answersLocked = !run;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-10 border-b border-line bg-[rgba(246,242,234,0.86)] backdrop-blur-[14px]">
        <div className="mx-auto flex h-[68px] w-full max-w-[1120px] items-center justify-between gap-2 px-[22px] wide:px-10">
          <Link
            href="/"
            className="shrink-0 font-serif text-[20px] font-medium italic leading-none tracking-[-0.01em] text-ink sm:text-[24px]"
          >
            Verdict<span className="not-italic text-accent">.</span>
          </Link>

          <nav
            aria-label="Steps"
            className="flex items-center gap-0.5 rounded-full border border-line bg-card p-0.5 sm:gap-1 sm:p-1"
          >
            {STEPS.map((item, index) => {
              const active = index + 1 === step;
              const locked = index === 2 && answersLocked && !active;
              const className = cn(
                "flex items-center gap-1.5 rounded-full px-2 py-1.5 text-[11px] leading-none transition-colors sm:gap-2 sm:px-4 sm:text-[13px]",
                active
                  ? "bg-ink text-paper"
                  : locked
                    ? "cursor-not-allowed text-mute opacity-45"
                    : "text-mute hover:text-ink"
              );

              if (locked) {
                return (
                  <button
                    key={item.href}
                    type="button"
                    disabled
                    title="Run the checklist first"
                    className={className}
                  >
                    <span className="hidden font-mono text-[11px] opacity-70 sm:inline">{item.n}</span>
                    {item.label}
                  </button>
                );
              }

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "step" : undefined}
                  className={className}
                >
                  <span className="hidden font-mono text-[11px] opacity-70 sm:inline">{item.n}</span>
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2 text-[12px] text-mute wide:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden="true" />
            Nothing is stored
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="mt-16 border-t border-line py-[22px]">
        <div className="mx-auto flex w-full max-w-[1120px] flex-wrap justify-between gap-5 px-[22px] text-[12px] text-mute wide:px-10">
          <p>Nothing is stored. One file, one request, one answer set.</p>
          <p className="font-mono">gemini-decision-2 · 262k context</p>
        </div>
      </footer>
    </div>
  );
}
