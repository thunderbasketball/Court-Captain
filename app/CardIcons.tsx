"use client";

import { useEffect, useState, type ReactNode } from "react";
import { MAX_GROUP_TEXT, openGroupText } from "./Contacts";

// Round icon buttons for a collapsible card's title line (Players, Staff, Practices on a team page), shown while the card
// is closed. Text opens the phone's group text, Email the mail app (Bcc), and a panel icon (Chat, Book practices) opens
// the card and its panel right inside it (no pop-up); tap again to close.
export const iconBtn =
  "flex size-8 shrink-0 items-center justify-center rounded-full text-thunder-blue ring-1 ring-thunder-blue/30 hover:bg-blue-50 disabled:opacity-40 dark:text-blue-400 dark:hover:bg-blue-500/10";
const EVENT = "card-panel";
// A panel asked for before it's on the page: a Home card's inside is loaded only once the card opens, so a tap on its
// title-line icon (📣, +) while it's closed waits here, and the panel opens as soon as it arrives.
const pending = new Set<string>();

export function TextIcon({ cells, label, body }: { cells: (string | null)[]; label: string; body?: string }) {
  const numbers = [...new Set(cells.filter((c): c is string => !!c && /^\d{10}$/.test(c)))].map((c) => `+1${c}`);
  const parts: string[][] = [];
  for (let i = 0; i < numbers.length; i += MAX_GROUP_TEXT) parts.push(numbers.slice(i, i + MAX_GROUP_TEXT));
  if (!parts.length) return null;
  return (
    <>
      {parts.map((part, i) => (
        <button
          key={i}
          type="button"
          aria-label={`${label} (${part.length})${parts.length > 1 ? `, group ${i + 1}` : ""}`}
          title={`${label} (${part.length})`}
          onClick={() => openGroupText(part, body)}
          className={iconBtn}
        >
          <span aria-hidden className="text-sm">
            💬{parts.length > 1 ? <sup>{i + 1}</sup> : null}
          </span>
        </button>
      ))}
    </>
  );
}

// ✉️ on a card's title line that opens, in the card, Email (the email app, Bcc) and 📋 Copy emails (EmailButtons, in an
// EmailPanel with the same id). Nothing when no one has an email.
export function EmailPanelIcon({ id, emails, label }: { id: string; emails: string[]; label: string }) {
  const n = new Set(emails.filter(Boolean).map((e) => e.toLowerCase())).size;
  if (!n) return null;
  return (
    <PanelIcon id={id} label={`${label} (${n})`}>
      <span aria-hidden className="text-sm">
        ✉️
      </span>
    </PanelIcon>
  );
}

// Opens the card (when closed) and toggles the panel with this id inside it.
export function PanelIcon({ id, label, children, className = iconBtn }: { id: string; label: string; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        // Inside a card's title (a summary), the tap opens the panel only; the card is opened here.
        e.preventDefault();
        const d = e.currentTarget.closest(".relative")?.querySelector("details") ?? e.currentTarget.closest("details");
        if (d) d.open = true;
        pending.add(id); // taken by the panel if it's already here (below), or when it arrives
        window.dispatchEvent(new CustomEvent(EVENT, { detail: id }));
      }}
      className={className}
    >
      {children}
    </button>
  );
}

// The standard way to add something (SPEC.md section 14, "Cards, not tabs"): a round + on the card's title line that
// opens the card and expands its form (a CardPanel with the same id) at the top of the card. Tap again to close.
export const ADD_BTN =
  "flex size-8 shrink-0 items-center justify-center rounded-full bg-thunder-blue text-white shadow-sm hover:bg-thunder-blue-dark";
// It turns into − while its form is open (tap to close).
export function AddIcon({ id, label, className = ADD_BTN }: { id: string; label: string; className?: string }) {
  const open = usePanelOpen(id);
  return (
    <PanelIcon id={id} label={open ? `Close: ${label}` : label} className={className}>
      <span aria-hidden className={`${className === ADD_BTN ? "text-xl" : "text-2xl"} leading-none font-light`}>
        {open ? "−" : "+"}
      </span>
    </PanelIcon>
  );
}

// Whether the panel with this id is open (each CardPanel says so when it opens or closes).
const STATE = "card-panel-state";
export function usePanelOpen(id: string): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ id: string; open: boolean }>).detail;
      if (d.id === id) setOpen(d.open);
    };
    window.addEventListener(STATE, on);
    return () => window.removeEventListener(STATE, on);
  }, [id]);
  return open;
}

// Close the panel with this id (e.g. once its form is saved).
export function closeCardPanel(id: string) {
  window.dispatchEvent(new CustomEvent(CLOSE, { detail: id }));
}
const CLOSE = "card-panel-close";

// The panel a PanelIcon opens, at the top of the card's inside.
export function CardPanel({ id, children, className = "border-b border-zinc-100 px-4 pb-3 dark:border-white/5" }: { id: string; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(() => pending.has(id)); // asked for before it arrived: open
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent).detail !== id) return;
      pending.delete(id);
      setOpen((o) => !o);
    };
    pending.delete(id);
    const off = (e: Event) => {
      if ((e as CustomEvent).detail === id) setOpen(false);
    };
    window.addEventListener(EVENT, on);
    window.addEventListener(CLOSE, off);
    return () => {
      window.removeEventListener(EVENT, on);
      window.removeEventListener(CLOSE, off);
      window.dispatchEvent(new CustomEvent(STATE, { detail: { id, open: false } }));
    };
  }, [id]);
  // Tell its + (AddIcon) whether to show − .
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(STATE, { detail: { id, open } }));
  }, [id, open]);
  return open ? <div className={className}>{children}</div> : null;
}

export function ChatIcon() {
  return (
    <span aria-hidden className="text-sm">
      🗨️
    </span>
  );
}

// A calendar with a plus: Book practices.
export function BookIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-4">
      <rect x="3" y="4.5" width="18" height="16" rx="2.5" />
      <path d="M8 2.5v4M16 2.5v4M3 9.5h18M12 12.5v5M9.5 15h5" />
    </svg>
  );
}

// A person with a plus: Add staff, Add coach.
export function AddPersonIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-4">
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M19 8v6M16 11h6" />
    </svg>
  );
}

// Two people with a plus: Add players.
export function AddPlayersIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-4">
      <circle cx="8" cy="8.5" r="3" />
      <circle cx="14.5" cy="7.5" r="2.5" />
      <path d="M2 19.5c.6-3 2.9-4.5 6-4.5s5.4 1.5 6 4.5M14 13.2c2.2-.2 4 .9 4.6 3M20 3v5M17.5 5.5h5" />
    </svg>
  );
}

// A tray with an arrow in: Import (paste or a CSV file).
export function ImportIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className="size-4">
      <path d="M12 3v11M7.5 9.5 12 14l4.5-4.5M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15" />
    </svg>
  );
}

// The filled blue round icon button used for a card's "add" action.
export const addIconBtn =
  "flex size-8 shrink-0 items-center justify-center rounded-full bg-thunder-blue text-white shadow-sm hover:bg-thunder-blue-dark";
