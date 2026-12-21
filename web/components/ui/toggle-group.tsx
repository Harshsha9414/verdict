"use client";

import { createContext, useContext, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const ToggleGroupContext = createContext<{
  value: string;
  onValueChange?: (value: string) => void;
} | null>(null);

export function ToggleGroup({
  value,
  onValueChange,
  className,
  children,
  "aria-label": ariaLabel,
}: {
  type?: "single";
  value: string;
  onValueChange?: (value: string) => void;
  className?: string;
  children: ReactNode;
  "aria-label"?: string;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    const buttons = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    );
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (current === -1) return;
    event.preventDefault();
    const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
    const next = buttons[(current + (forward ? 1 : -1) + buttons.length) % buttons.length];
    next.focus();
    next.click();
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full border border-line bg-card p-0.5",
        className
      )}
      onKeyDown={onKeyDown}
    >
      <ToggleGroupContext.Provider value={{ value, onValueChange }}>
        {children}
      </ToggleGroupContext.Provider>
    </div>
  );
}

export function ToggleGroupItem({
  value,
  className,
  children,
}: {
  value: string;
  className?: string;
  children: ReactNode;
}) {
  const context = useContext(ToggleGroupContext);
  if (!context) throw new Error("ToggleGroupItem must be used inside ToggleGroup");
  const selected = context.value === value;

  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      data-state={selected ? "on" : "off"}
      tabIndex={selected ? 0 : -1}
      onClick={() => context.onValueChange?.(value)}
      className={cn(
        "inline-flex h-6 items-center rounded-full px-2.5 text-[11.5px] leading-none text-mute outline-none transition-colors hover:text-ink data-[state=on]:bg-ink data-[state=on]:text-paper",
        className
      )}
    >
      {children}
    </button>
  );
}
