"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const STEPS = [
  { n: "01", label: "Upload", href: "/" },
  { n: "02", label: "Questions", href: "/questions" },
  { n: "03", label: "Results", href: "/results" },
];

export function Shell({ step, children }: { step: 1 | 2 | 3; children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line">
        <div className="mx-auto flex h-14 w-full max-w-[1120px] items-center justify-between px-5 md:h-16 md:px-10">
          <Link href="/" className="text-[15px] font-semibold tracking-[-0.025em] text-ink">
            Verdict<span className="text-ink-3">.</span>
          </Link>

          <nav aria-label="Steps" className="hidden items-center gap-3.5 md:flex">
            {STEPS.map((item, index) => {
              const active = index + 1 === step;
              return (
                <div key={item.href} className="flex items-center gap-3.5">
                  {index > 0 && <span className="h-3 w-px bg-line-strong" aria-hidden="true" />}
                  <Link
                    href={item.href}
                    aria-current={active ? "step" : undefined}
                    className={cn(
                      "flex items-baseline gap-1.5 text-[11px] uppercase tracking-[0.1em] transition-colors",
                      active ? "text-ink" : "text-ink-3 hover:text-ink-2"
                    )}
                  >
                    <span className={cn("tnum text-[10px]", active ? "text-accent" : "text-ink-3")}>{item.n}</span>
                    {item.label}
                  </Link>
                </div>
              );
            })}
          </nav>

          <p className="text-[11px] uppercase tracking-[0.1em] text-ink-3 md:hidden">
            <span className="tnum text-accent">{STEPS[step - 1].n}</span> / 03 {STEPS[step - 1].label}
          </p>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="mt-20 border-t border-line">
        <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-1.5 px-5 py-7 text-[11.5px] leading-relaxed text-ink-3 md:flex-row md:items-center md:justify-between md:px-10">
          <p>Nothing is stored. One file, one request, one answer set.</p>
          <p className="tnum">gemini-decision-2 · 262,144 token context · 0 output tokens</p>
        </div>
      </footer>
    </div>
  );
}

export function PageIntro({
  step,
  title,
  lede,
  children,
}: {
  step: string;
  title: string;
  lede?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="pt-12 md:pt-16">
      <p className="label">{step}</p>
      <h1 className="mt-3 max-w-[26ch] text-[30px] font-medium leading-[1.1] tracking-[-0.028em] text-ink md:text-[38px]">
        {title}
      </h1>
      {lede && (
        <p className="mt-4 max-w-[54ch] text-[14px] leading-[1.65] text-ink-2 md:text-[14.5px]">{lede}</p>
      )}
      {children}
    </div>
  );
}
