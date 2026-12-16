"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import DatePicker from "../components/DatePicker";
import SearchableDropdown from "../components/SearchableDropdown";
import { errorMessageOf } from "../lib/apiErrorMessage";
import { bangkokDateString, isValidDateString, toLocalDateString } from "../lib/dateFormat";
import { thCompare } from "../lib/thCompare";
import { signatureOf } from "../quotation/signatures";
import { signatureFieldsOf, type PaperSignatureFields } from "./paperSignature";

const NONE_LABEL = "ไม่ใส่ลายเซ็น (เซ็นมือ)";
const STORED_NOTE = "ลายเซ็นที่บันทึกไว้ — ไม่อยู่ในรายชื่อแล้ว";

/** A salesperson as the picker needs them — the rows of GET /api/salespeople. */
interface Person {
  id: string;
  name: string;
  signatureUrl?: unknown;
}

/** The salespeople's list: still on its way, taken in, or not obtainable (an error answer, the network, something that is not a list). */
type ListState = "loading" | "ready" | "failed";

/**
 * Our side's signature picture and date on an accounting document's page, right above its print button (the owner, 2026-12-16): which
 * salesperson's signature PICTURE stands on OUR sign line (`role` is that line's words — the paper's own constant), and, ticked, the date on
 * OUR วันที่ line. A document starts with neither; every change is saved at once (`PATCH /api/accounting/documents/{id}/signature`, the whole
 * wanted state) and handed to `onSaved`, which the page merges into the document it holds — the paper on screen follows, with no reload.
 *
 *  • Only people WITH a picture of ours can be picked (`signatureOf`) — no name is ever printed, so a person without one would print nothing.
 *  • A signer already saved who can no longer be picked (deleted, or the picture removed since) stays on the list as ONE row, by the name saved.
 *  • The date field is saved when its CALENDAR CLOSES, never on a keystroke: react-datepicker calls `onChange` on every typed prefix that
 *    parses (2026-12-1 is already a day), so `onChange` only keeps a draft. A click on a day closes the calendar (one save); typing saves once,
 *    when the field is left (Tab, Enter, a click outside). A draft is kept per saved day and document, so a saved day that changed (a save,
 *    another document) leaves it behind.
 *  • The controls sit in a `<fieldset disabled>` while a save is on its way; a refusal shows the server's words, in red, and leaves the old
 *    state on screen (the props are the truth — nothing here is kept apart from them but the list, the saving flag and the message).
 *
 * `issueDate` is where the tick starts the date (the document's own day; a day that is not real falls back to today, Bangkok).
 */
export default function PaperSignaturePicker({
  documentId,
  role,
  issueDate,
  signerId,
  signerName,
  signDate,
  onSaved,
}: {
  documentId: string;
  role: string;
  issueDate: string;
  signerId?: string | null;
  signerName?: string | null;
  signDate?: string | null;
  onSaved: (fields: PaperSignatureFields) => void;
}) {
  const [people, setPeople] = useState<Person[]>([]);
  const [list, setList] = useState<ListState>("loading");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The day typed or clicked in the date field and not saved yet, tied to the saved day and the document it was made against (so it can never be
  // saved on top of another). The ref is what the calendar's close reads — set at the moment of the change, so it is never a render behind.
  const [draft, setDraft] = useState<{ base: string; day: string } | null>(null);
  const draftRef = useRef<{ base: string; day: string } | null>(null);

  // The salespeople once — a page that opens the picker again (another document) is a new mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/salespeople", { cache: "no-store" });
        const body: unknown = res.ok ? await res.json() : null;
        if (cancelled) return;
        if (Array.isArray(body)) {
          setPeople(body.filter((p): p is Person => p !== null && typeof p === "object" && typeof (p as Person).id === "string" && typeof (p as Person).name === "string"));
          setList("ready");
        } else {
          setList("failed");
        }
      } catch {
        if (!cancelled) setList("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const current = signerId ?? "";
  // A date that is not a real day is no date (a saved one always is).
  const day = typeof signDate === "string" && isValidDateString(signDate) ? signDate : null;
  const base = `${documentId}|${day ?? ""}`;
  const draftDay = draft !== null && draft.base === base ? draft.day : null;

  /** Who can be picked: those with a signature picture of ours, ก to ฮ. */
  const pickable = useMemo(() => people.filter((p) => signatureOf(p) !== undefined).sort((a, b) => thCompare(a.name, b.name)), [people]);
  const storedGone = current !== "" && !pickable.some((p) => p.id === current);

  const options = useMemo(() => {
    const rows = [{ value: "", label: NONE_LABEL, subLabel: undefined as string | undefined }];
    // Kept after "none": the signer saved on the document, whom the list can no longer offer. The note that says they are gone is shown only
    // once the list has really been read: while it is on its way, or when it could not be loaded, nothing is known about them.
    if (storedGone) rows.push({ value: current, label: signerName || "—", subLabel: list === "ready" ? STORED_NOTE : undefined });
    for (const p of pickable) rows.push({ value: p.id, label: p.name, subLabel: undefined });
    return rows;
  }, [pickable, storedGone, current, signerName, list]);

  /** Saves the whole wanted state. Answers whether it was saved (a refusal shows its message and answers false). */
  const save = async (next: { signerId: string | null; signDate: string | null }): Promise<boolean> => {
    if (saving) return false;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/accounting/documents/${encodeURIComponent(documentId)}/signature`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!res.ok) {
        setError(await errorMessageOf(res, "บันทึกลายเซ็นไม่สำเร็จ"));
        return false;
      }
      const fields = signatureFieldsOf(await res.json());
      setError(null);
      onSaved(fields);
      return true;
    } catch {
      setError("บันทึกลายเซ็นไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const pickSigner = (next: string) => {
    // The same choice again: a person on the list is sent anyway (the server takes their NEW picture when it changed, and does nothing when
    // it did not); "none" when none is chosen, and the stored row (the same signer as saved), change nothing — nothing is sent.
    if (next === current && (next === "" || storedGone)) return;
    void save({ signerId: next === "" ? null : next, signDate: day });
  };

  const toggleDate = (on: boolean) => {
    void save({ signerId: current === "" ? null : current, signDate: on ? (isValidDateString(issueDate) ? issueDate : bangkokDateString(new Date())) : null });
  };

  // The field's onChange only keeps a draft (a date that parses; anything else is no draft) — nothing is sent while a date is being typed.
  const changeDate = (date: Date | null) => {
    const next = date ? { base, day: toLocalDateString(date) } : null;
    draftRef.current = next;
    setDraft(next);
  };

  // The calendar closed (a click on a day, Tab, Enter, a click outside): save the draft once — when it is a real day other than the saved one.
  // Whatever the answer, the draft is let go afterwards, so a refusal puts the field back on the saved day.
  const closeCalendar = () => {
    const pending = draftRef.current;
    if (pending === null || pending.base !== base || pending.day === day || !isValidDateString(pending.day)) {
      draftRef.current = null;
      setDraft(null);
      return;
    }
    void save({ signerId: current === "" ? null : current, signDate: pending.day }).then(() => {
      draftRef.current = null;
      setDraft(null);
    });
  };

  return (
    <div data-testid="paper-signature-picker" data-list={list} className="space-y-2 border-t border-gray-100 pt-3 text-sm">
      <fieldset disabled={saving} className="min-w-0 space-y-2">
        <div>
          <label htmlFor="paper-signer" className="mb-1 block text-xs font-semibold text-gray-600">
            ลายเซ็นช่อง “{role}”
          </label>
          <SearchableDropdown id="paper-signer" options={options} value={current} onChange={pickSigner} placeholder={NONE_LABEL} searchable={options.length > 6} />
        </div>
        {list === "failed" && (
          <p className="text-xs text-gray-500" data-testid="paper-signature-load-failed">
            โหลดรายชื่อพนักงานขายไม่สำเร็จ
          </p>
        )}
        {list === "ready" && pickable.length === 0 && (
          <p className="text-xs text-gray-500" data-testid="paper-signature-nobody">
            ยังไม่มีพนักงานขายที่มีรูปลายเซ็น — เพิ่มรูปได้ที่หน้า{" "}
            <Link href="/customers?tab=salespeople" className="font-semibold text-sky-700 underline">
              ลูกค้า › พนักงานขาย
            </Link>
          </p>
        )}
        <div className="flex items-center gap-2">
          <input id="paper-sign-date-on" type="checkbox" checked={day !== null} onChange={(e) => toggleDate(e.target.checked)} className="h-4 w-4 rounded border-gray-300" />
          <label htmlFor="paper-sign-date-on" className="text-sm font-medium text-gray-700">
            ใส่วันที่
          </label>
        </div>
        {day !== null && (
          <div>
            <label htmlFor="paper-sign-date" className="sr-only">
              วันที่ข้างลายเซ็น
            </label>
            <DatePicker
              id="paper-sign-date"
              selected={new Date(`${draftDay ?? day}T00:00:00`)}
              onChange={changeDate}
              onCalendarClose={closeCalendar}
              placeholderText="เลือกวันที่"
            />
          </div>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      <p className="text-xs text-gray-500" data-testid="paper-signature-note">
        รูปลายเซ็นพิมพ์บนเส้น “{role}” · วันที่พิมพ์บนเส้น “วันที่” ข้างกัน — ไม่พิมพ์ชื่อ
      </p>
    </div>
  );
}
