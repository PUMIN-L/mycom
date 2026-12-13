"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import SearchableDropdown, { type SearchableDropdownOption } from "../components/SearchableDropdown";
import { errorMessageOf } from "../lib/apiErrorMessage";
import { thCompare } from "../lib/thCompare";
import type { Salesperson } from "./types";

// "ผู้อนุมัติใบเสนอราคา (ค่าเริ่มต้น)" on the salespeople tab: the salesperson a
// NEW quotation names as its ผู้อนุมัติ until it is changed on that quotation —
// one at a time (picking another replaces the old), or none. Saved the moment
// it is picked, so there is no form and nothing to forget to press.

const ENDPOINT = "/api/salespeople/default-approver";
const FIELD_ID = "default-approver-select";
const SAVE_FAILED = "บันทึกผู้อนุมัติไม่สำเร็จ";
/** Matches no option, so the dropdown shows its placeholder instead of a value it does not know yet. */
const NO_VALUE = "__none__";

type Status = "loading" | "ok" | "error";
/** How the page's salespeople list is doing — the same three words as the picker's own load. */
export type ListStatus = Status;

/** The id out of the route's `{ salespersonId }`: a non-empty string, or null (also for a body that is not that). */
function idOf(body: unknown): string | null {
  const id = body && typeof body === "object" ? (body as { salespersonId?: unknown }).salespersonId : null;
  return typeof id === "string" && id !== "" ? id : null;
}

/** The orange pill that marks the default approver in the list and in the salesperson's window. */
export function DefaultApproverPill() {
  return (
    <span className="inline-flex items-center rounded-full bg-orange-100 px-2 py-0.5 text-xs font-semibold text-orange-700">
      ผู้อนุมัติค่าเริ่มต้น
    </span>
  );
}

/** The small pill that says a salesperson has a signature picture. */
export function SignaturePill() {
  return (
    <span className="inline-flex items-center rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-700">
      มีรูปลายเซ็น
    </span>
  );
}

export function DefaultApproverPicker({
  salespeople,
  listStatus,
  value,
  onChange,
  showToast,
}: {
  /** Who can be picked — the page's own list. */
  salespeople: readonly Salesperson[];
  /**
   * Whether that list has loaded. A deep link to the tab shows the picker
   * before the list has answered, and the picker's own load can come first: the
   * stored default would then look like nobody on an empty list.
   */
  listStatus: ListStatus;
  /** The current default's id, null for none: held by the page, which also marks the row and the window. */
  value: string | null;
  /** Said after the default is loaded and after a save, so the page's copy is the stored one. */
  onChange: (id: string | null) => void;
  showToast: (message: string, type: "success" | "error") => void;
}) {
  const [status, setStatus] = useState<Status>("loading");
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  /** What is being saved, shown meanwhile; a refusal drops it, which is how the dropdown goes back. */
  const [pending, setPending] = useState<{ id: string | null } | null>(null);

  // The page passes its state setter, but a load must never start again just
  // because a parent re-rendered with a new function.
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Loaded when the picker is shown (the tab is opened) and on ลองใหม่ — not
  // again when the salespeople list changes: the page keeps `value` right
  // itself when it deletes the default.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(ENDPOINT);
        if (!res.ok) throw new Error(String(res.status));
        const id = idOf(await res.json());
        if (cancelled) return;
        onChangeRef.current(id);
        setStatus("ok");
      } catch {
        if (!cancelled) setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setStatus("loading");
    setAttempt((n) => n + 1);
  }, []);

  const options: SearchableDropdownOption[] = [
    { value: "", label: "ไม่ตั้ง" },
    ...[...salespeople]
      .sort((a, b) => thCompare(a.name, b.name))
      .map((s) => ({
        value: s.id,
        label: s.name,
        subLabel: s.signatureUrl ? "มีรูปลายเซ็น" : "ยังไม่มีรูปลายเซ็น — จะเว้นเส้นให้เซ็นมือ",
      })),
  ];
  // The dropdown shows a value, and works, only when the default AND the list
  // have both loaded; until then it is off and shows its placeholder.
  const ready = status === "ok" && listStatus === "ok";
  const failed = status === "error" || listStatus === "error";
  // The stored default is not on the LOADED list (a direct database edit):
  // kept, named as unknown, so the dropdown does not claim "ไม่ตั้ง" over a
  // setting that is there. Never before the list has loaded — then it is only
  // not here yet.
  if (listStatus === "ok" && value && !salespeople.some((s) => s.id === value)) {
    options.push({ value, label: "(ไม่พบในรายชื่อพนักงานขาย)" });
  }

  const shown = !ready ? NO_VALUE : pending ? (pending.id ?? "") : (value ?? "");

  async function pick(next: string) {
    const id = next === "" ? null : next;
    if (saving || id === value) return;
    setSaving(true);
    setPending({ id });
    try {
      const res = await fetch(ENDPOINT, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ salespersonId: id }),
      });
      if (!res.ok) {
        showToast(await errorMessageOf(res, SAVE_FAILED), "error");
        return;
      }
      const saved = idOf(await res.json().catch(() => null));
      onChange(saved);
      const name = salespeople.find((s) => s.id === saved)?.name ?? "";
      showToast(saved ? `ตั้ง ${name} เป็นผู้อนุมัติค่าเริ่มต้นแล้ว` : "ยกเลิกผู้อนุมัติค่าเริ่มต้นแล้ว", "success");
    } catch {
      showToast(SAVE_FAILED, "error");
    } finally {
      setPending(null);
      setSaving(false);
    }
  }

  return (
    <div data-testid="default-approver" className="mb-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <label htmlFor={FIELD_ID} className="mb-1.5 block text-sm font-semibold text-gray-700">
        ผู้อนุมัติใบเสนอราคา (ค่าเริ่มต้น)
      </label>
      {/* SearchableDropdown has no `disabled`: a disabled fieldset turns off its trigger. */}
      <fieldset disabled={saving || !ready} className="min-w-0 md:max-w-sm">
        <SearchableDropdown
          id={FIELD_ID}
          options={options}
          value={shown}
          onChange={pick}
          placeholder={failed ? "—" : "กำลังโหลด…"}
        />
      </fieldset>
      {status === "error" && (
        <p role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-sm text-red-700">
          โหลดค่าผู้อนุมัติไม่สำเร็จ
          <button
            type="button"
            onClick={retry}
            className="rounded-lg bg-red-50 px-3 py-1 text-sm font-semibold text-red-700 hover:bg-red-100"
          >
            ลองใหม่
          </button>
        </p>
      )}
      <p className="mt-2 text-xs text-gray-500">
        ใบเสนอราคาใบใหม่จะเลือกคนนี้ไว้ในช่อง &quot;ผู้อนุมัติ&quot; ให้ก่อน เปลี่ยนได้ในแต่ละใบ
      </p>
    </div>
  );
}
