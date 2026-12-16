"use client";

import { useRef, useState } from "react";
import { MAX_LOGO_NAME_LENGTH, type QuotationLogoChoice } from "../../lib/quotationLogo";

// One logo of the library, as a card: its picture (click it to see it in the paper preview), its name, a badge when
// it is the default for a new quotation, and the buttons — make it the default, rename it, delete it. The built-in
// PROFINLAB logo has no rename and no delete: it is always there.

const BUTTON = "px-3 py-1.5 text-sm font-semibold rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
const NAME_REQUIRED = "กรุณากรอกชื่อโลโก้";

export default function LogoCard({
  logo,
  isDefault,
  isPreviewed,
  busy,
  onPreview,
  onMakeDefault,
  onRename,
  onDelete,
}: {
  logo: QuotationLogoChoice;
  /** The default for a new quotation: an orange ring and a badge. */
  isDefault: boolean;
  /** Its picture is the one in the paper preview. */
  isPreviewed: boolean;
  /** A request for this card is running: its buttons wait. */
  busy: boolean;
  onPreview: () => void;
  onMakeDefault: () => void;
  /** Resolves true when the new name was saved (the input then closes), false when it was not (it stays open). */
  onRename: (name: string) => Promise<boolean>;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function startRename() {
    setDraft(logo.name);
    setNameError(null);
    setEditing(true);
  }

  function cancelRename() {
    setEditing(false);
    setNameError(null);
  }

  async function saveRename() {
    const name = draft.trim();
    if (!name) {
      setNameError(NAME_REQUIRED);
      return;
    }
    // The same name: nothing to send.
    if (name === logo.name) {
      cancelRename();
      return;
    }
    if (await onRename(name)) cancelRename();
    // Not saved: the input stays, and — it was disabled while the request ran — takes the keyboard back.
    else inputRef.current?.focus();
  }

  // The default has the orange ring; a logo that is only being previewed has a blue one, so the card whose
  // picture is in the preview can be told from the rest.
  const ring = isDefault
    ? "ring-2 ring-orange-400 border-orange-200"
    : isPreviewed
      ? "ring-2 ring-blue-300 border-blue-200"
      : "border-gray-100";

  return (
    <article data-testid="logo-card" className={`relative flex flex-col gap-3 rounded-2xl border bg-white p-4 shadow-sm ${ring}`}>
      {/* In the card's top-right corner, over the edge of the picture box — not beside the name, where it squeezed
          the name onto two lines. It is no target of its own: a click on it goes to the picture below. */}
      {isDefault && (
        <span className="pointer-events-none absolute right-2 top-2 z-10 rounded-full bg-orange-500 px-2.5 py-0.5 text-xs font-semibold text-white shadow-sm">
          ค่าเริ่มต้น
        </span>
      )}
      <button
        type="button"
        onClick={onPreview}
        aria-pressed={isPreviewed}
        aria-label={`ดูตัวอย่างบนใบเสนอราคา: ${logo.name}`}
        title="ดูตัวอย่างบนใบเสนอราคา"
        className="flex h-24 w-full items-center justify-center rounded-xl border border-gray-100 bg-white p-2 hover:border-orange-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo.url} alt={logo.name} className="max-h-full max-w-full object-contain" />
      </button>

      <div className="min-w-0 flex-1">
        {editing ? (
          <div>
            <input
              ref={inputRef}
              type="text"
              aria-label="ชื่อโลโก้"
              autoFocus
              maxLength={MAX_LOGO_NAME_LENGTH}
              value={draft}
              disabled={busy}
              onChange={(event) => {
                setDraft(event.target.value);
                setNameError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void saveRename();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  cancelRename();
                }
              }}
              className={`w-full rounded-lg border bg-gray-50 px-3 py-1.5 text-sm outline-none focus:bg-white focus:ring-2 ${nameError ? "border-red-400 focus:ring-red-400" : "border-gray-200 focus:ring-orange-500"}`}
            />
            {nameError && (
              <p role="alert" className="mt-1 text-xs text-red-600">
                {nameError}
              </p>
            )}
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => void saveRename()}
                disabled={busy}
                className={`${BUTTON} bg-orange-500 text-white hover:bg-orange-600`}
              >
                บันทึก
              </button>
              <button
                type="button"
                onClick={cancelRename}
                disabled={busy}
                className={`${BUTTON} border border-gray-200 bg-white text-gray-700 hover:bg-gray-50`}
              >
                ยกเลิก
              </button>
            </div>
          </div>
        ) : (
          <>
            <p data-testid="logo-name" className="min-w-0 wrap-break-word font-semibold text-gray-900">
              {logo.name}
            </p>
            {logo.builtin && <p className="mt-0.5 text-xs text-gray-500">โลโก้เดิมของระบบ ลบไม่ได้</p>}
          </>
        )}
      </div>

      {!editing && (
        <div className="flex flex-wrap gap-2">
          {!isDefault && (
            <button
              type="button"
              onClick={onMakeDefault}
              disabled={busy}
              aria-label={`ตั้งเป็นค่าเริ่มต้น ${logo.name}`}
              className={`${BUTTON} bg-orange-50 text-orange-700 hover:bg-orange-100`}
            >
              ตั้งเป็นค่าเริ่มต้น
            </button>
          )}
          {!logo.builtin && (
            <>
              <button
                type="button"
                onClick={startRename}
                disabled={busy}
                aria-label={`เปลี่ยนชื่อ ${logo.name}`}
                className={`${BUTTON} border border-gray-200 bg-white text-gray-700 hover:bg-gray-50`}
              >
                เปลี่ยนชื่อ
              </button>
              <button
                type="button"
                onClick={onDelete}
                disabled={busy}
                aria-label={`ลบ ${logo.name}`}
                className={`${BUTTON} bg-red-50 text-red-600 hover:bg-red-100`}
              >
                ลบ
              </button>
            </>
          )}
        </div>
      )}
    </article>
  );
}
