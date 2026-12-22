"use client";

import type React from "react";
import type { ReactNode } from "react";
import SearchableDropdown, { type SearchableDropdownOption } from "../components/SearchableDropdown";
import { openOnKey } from "../components/RowActions";
import { callHref, formatThaiPhone, mailtoHref, phoneParts } from "../lib/phone";
import { ROW_FOCUS } from "./listStyles";

// The pieces every card list on /customers is made of. Below 1,024 px each tab
// shows cards instead of its wide table (the page asks `useMinWidth`): a card
// opens its record like a table row does, and carries the buttons a finger
// needs — a call link, a mail link, edit and delete — at 40 px.

/** The cards: one column on a phone, two from 640 px. */
export function CardList({ label, children }: { label: string; children: ReactNode }) {
  // role="list" is spelled out: Safari / VoiceOver stop reading a <ul> as a list
  // once its bullets are gone, and Tailwind's reset takes them away.
  return (
    <ul role="list" aria-label={label} className="grid sm:grid-cols-2 gap-3">
      {children}
    </ul>
  );
}

/**
 * One card — clickable like a table row: Tab reaches it, Enter / Space opens
 * it, the same "ดูข้อมูล …" label, the same focus ring. `highlighted` is the
 * green of a customer whose note changed in the last 12 hours.
 */
export function ListCard({
  label,
  onOpen,
  highlighted = false,
  children,
}: {
  label: string;
  onOpen: () => void;
  highlighted?: boolean;
  children: ReactNode;
}) {
  return (
    <li
      tabIndex={0}
      aria-label={label}
      onClick={onOpen}
      onKeyDown={openOnKey(onOpen)}
      className={`group flex flex-col gap-3 rounded-2xl border p-4 shadow-sm cursor-pointer transition-colors ${
        highlighted ? "bg-green-100 border-green-200 hover:bg-green-200/60" : "bg-white border-gray-100 hover:bg-gray-50"
      } ${ROW_FOCUS}`}
    >
      {children}
    </li>
  );
}

/** The card's bottom row: what to do with it, `actions` (edit, delete) on the right. */
export function CardFooter({ actions, children }: { actions: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
      {children}
      <div className="ml-auto">{actions}</div>
    </div>
  );
}

/** At least 40 px tall: a finger, not a mouse pointer. */
const LINK_BASE =
  "inline-flex items-center justify-center gap-1.5 min-h-10 px-3 rounded-xl border text-sm font-semibold whitespace-nowrap transition-colors";

// A link inside a card must not open the card: stop the click — and Enter /
// Space, as CopyText does (not every key: Esc must still reach a window).
const stopClick = (e: React.SyntheticEvent) => e.stopPropagation();
const stopActivation = (e: React.KeyboardEvent) => {
  if (e.key === "Enter" || e.key === " ") e.stopPropagation();
};

const ICON = { "aria-hidden": true, className: "w-4 h-4 shrink-0", fill: "none", stroke: "currentColor", viewBox: "0 0 24 24" } as const;

/**
 * A phone field as a card's call button: the first number that can really be
 * dialled becomes "โทร 081-234-5678" (tel:), tapped to call. The rest of the
 * field stays on screen as it was typed — a second number, a label, "/8" — so
 * nothing is lost to the card. A field with no diallable number (words, a
 * number of the wrong shape) is shown as plain text, and an empty one not at all.
 */
export function CallLink({ phone }: { phone: string | null | undefined }) {
  const text = (phone || "").trim();
  if (!text) return null;
  const href = callHref(text);
  if (!href) return <span className="text-sm text-gray-600 tabular-nums">{formatThaiPhone(text)}</span>;

  const parts = phoneParts(text);
  const at = parts.findIndex((part) => part.href === href);
  const before = parts.slice(0, at).map((part) => part.text).join("");
  const after = parts.slice(at + 1).map((part) => part.text).join("");
  return (
    <>
      {before && <span className="text-sm text-gray-500">{before}</span>}
      <a
        href={href}
        onClick={stopClick}
        onKeyDown={stopActivation}
        className={`${LINK_BASE} border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100`}
      >
        <svg {...ICON}><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"></path></svg>
        โทร{" "}
        <span className="tabular-nums">{formatThaiPhone(parts[at].text.trim())}</span>
      </a>
      {after && <span className="text-sm text-gray-500">{after}</span>}
    </>
  );
}

/** An e-mail field as a card's mail button — only for one plain address (`mailtoHref`). */
export function MailLink({ email }: { email: string | null | undefined }) {
  const href = mailtoHref(email);
  if (!href) return null;
  const address = (email || "").trim();
  return (
    <a
      href={href}
      onClick={stopClick}
      onKeyDown={stopActivation}
      // The address is the name: "อีเมล" alone, said once per card, tells a
      // screen reader's list of links nothing. The visible word stays inside it.
      aria-label={`อีเมล ${address}`}
      title={address}
      className={`${LINK_BASE} border-gray-200 bg-white text-gray-700 hover:bg-gray-50`}
    >
      <svg {...ICON}><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"></path></svg>
      อีเมล
    </a>
  );
}

/**
 * "เรียงตาม" over the cards. A card has no header to click, so this sets the
 * same sort the table's headers set (see cardSort.ts). Five fixed choices, so
 * no search box in it.
 */
export function CardSortSelect({
  id,
  options,
  value,
  onChange,
}: {
  id: string;
  options: SearchableDropdownOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="mb-3 flex items-center gap-2">
      <label htmlFor={id} className="shrink-0 text-sm font-medium text-gray-600">
        เรียงตาม
      </label>
      <div className="relative z-[5] w-full sm:max-w-xs">
        <SearchableDropdown
          id={id}
          options={options}
          value={value}
          onChange={onChange}
          searchable={false}
          buttonClassName="min-h-[44px] border-gray-200 bg-white"
        />
      </div>
    </div>
  );
}
