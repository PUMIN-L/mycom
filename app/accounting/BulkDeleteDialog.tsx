"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import EmailCodeConfirmDialog, { type CodeAsked, type CodeRefused } from "./EmailCodeConfirmDialog";
import Spinner from "../components/Spinner";
import { useModalEscape } from "../components/useModalEscape";
import { errorMessageOf } from "../lib/apiErrorMessage";
import { retryAfterSecondsOf } from "../lib/otpWait";
import { docTypeLabel } from "../lib/accounting/exportRules";
import { formatSatang } from "../lib/accounting/money";

// "ลบที่เลือก" on the six accounting lists (Q8.2, the screen of Q8.1's three routes under
// /api/accounting/documents/bulk-delete). Opening the window asks for a PREVIEW — a dry run that changes nothing — and
// shows what will be deleted and what will be skipped, and why; it emails no one. Only when the owner presses
// "ส่งรหัสไปที่อีเมล" is ONE code sent for the whole batch (EmailCodeConfirmDialog, the Q6.2 window, carries the code
// stage). Drafts alone need no code.

const BASE = "/api/accounting/documents/bulk-delete";
const CONNECTION_MESSAGE = "ส่งข้อมูลไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่";
const PREVIEW_FAILED = "ตรวจสอบเอกสารที่เลือกไม่สำเร็จ";
const ORDER_NOTE = "ระบบจะลบตามลำดับนี้เอง (เช่น ลบใบเสร็จก่อนใบแจ้งหนี้ของมัน) และลบแล้วกู้คืนไม่ได้";
const CHANGED_NOTE = "รายการที่จะลบเปลี่ยนไปตั้งแต่เปิดหน้าต่างนี้ — ตรวจรายการอีกครั้งก่อนกดลบ";

/** A document in the server's answer (BulkDeleteItem in app/lib/accounting/bulkDelete.ts). */
export interface BulkItemView {
  id: string;
  docType: string;
  docNo: string | null;
  /** A customer PO's own number — the customer's. "" on every other document. */
  customerPoNo: string;
  buyerName: string;
  totalSatang: number;
  status: string;
}
export interface BulkSkippedView extends BulkItemView {
  /** Why it stays, in the server's Thai. */
  reason: string;
}
/** What a bulk delete did — the server's `{ deleted, skipped }`. */
export interface BulkResult {
  deleted: BulkItemView[];
  skipped: BulkSkippedView[];
}
interface BulkPreview extends BulkResult {
  needsCode: boolean;
}

const text = (v: unknown) => (typeof v === "string" ? v : "");
function readItem(raw: unknown): BulkItemView {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    id: text(r.id),
    docType: text(r.docType),
    docNo: typeof r.docNo === "string" ? r.docNo : null,
    customerPoNo: text(r.customerPoNo),
    buyerName: text(r.buyerName),
    totalSatang: typeof r.totalSatang === "number" ? r.totalSatang : 0,
    status: text(r.status),
  };
}
/** The two lists of an answer — null when the answer has no lists at all. */
function readResult(raw: unknown): BulkResult | null {
  const r = (raw && typeof raw === "object" ? raw : null) as { deleted?: unknown; skipped?: unknown } | null;
  if (!r || !Array.isArray(r.deleted) || !Array.isArray(r.skipped)) return null;
  return {
    deleted: r.deleted.map(readItem),
    skipped: r.skipped.map((s) => ({ ...readItem(s), reason: text((s as { reason?: unknown } | null)?.reason) })),
  };
}
function readPreview(raw: unknown): BulkPreview | null {
  const result = readResult(raw);
  const needsCode = (raw as { needsCode?: unknown } | null)?.needsCode;
  return result && typeof needsCode === "boolean" ? { ...result, needsCode } : null;
}

/** What the owner is told a document is: its type in Thai and its number — a customer PO has the customer's. */
export function bulkItemName(i: BulkItemView): string {
  if (!i.docType) return "เอกสารที่ไม่พบ";
  const draft = i.status === "draft";
  if (i.docType === "SO") return ["PO ลูกค้า", i.customerPoNo, draft && "(ร่าง)"].filter(Boolean).join(" ");
  const label = docTypeLabel(i.docType, false);
  if (i.docNo) return `${label} ${i.docNo}`;
  return draft ? `${label} (ร่าง)` : `${label} (ยังไม่มีเลขที่)`;
}

const signatureOf = (r: BulkResult) => JSON.stringify([r.deleted.map((d) => d.id), r.skipped.map((s) => s.id)]);

const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const outlineButton = "px-4 py-2.5 rounded-xl border border-gray-300 text-gray-700 font-semibold hover:bg-gray-50 disabled:opacity-60";

/** The window's frame for every stage but the code stage (that one is EmailCodeConfirmDialog's own). */
function Shell({ title, busy = false, onClose, children }: { title: string; busy?: boolean; onClose: () => void; children: ReactNode }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalEscape(dialogRef, () => {
    if (!busy) onClose();
  });
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);
  return (
    <div className="fixed inset-0 z-110 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" data-testid="bulk-delete-backdrop" onClick={() => !busy && onClose()}></div>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-delete-title"
        tabIndex={-1}
        className="relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl outline-none"
      >
        <h2 id="bulk-delete-title" className="mb-3 text-lg font-bold text-gray-900">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function SkippedSection({ heading, items }: { heading: string; items: BulkSkippedView[] }) {
  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50 p-3">
      <h3 className="mb-1 font-semibold text-amber-900">{heading}</h3>
      <ul data-testid="bulk-skipped-list" className="max-h-32 divide-y divide-amber-100 overflow-y-auto">
        {items.map((s, i) => (
          <li key={`${s.id}-${i}`} className="py-1.5">
            <div className="font-semibold tabular-nums text-amber-900">{bulkItemName(s)}</div>
            <div className="text-xs text-amber-800">{s.reason}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The two lists: what goes (in the order it goes, with the sum) and what stays (with why). */
function Lists({ preview }: { preview: BulkResult }) {
  const total = preview.deleted.reduce((sum, d) => sum + d.totalSatang, 0);
  return (
    <div className="space-y-3 text-sm">
      {preview.deleted.length > 0 && (
        <>
          <p className="text-xs text-gray-500">{ORDER_NOTE}</p>
          <section>
            <h3 className="mb-1 font-semibold text-gray-900">{`จะลบ ${preview.deleted.length} ใบ`}</h3>
            <ul data-testid="bulk-delete-list" className="max-h-40 divide-y divide-gray-100 overflow-y-auto rounded-xl border border-gray-200">
              {preview.deleted.map((d, i) => (
                <li key={`${d.id}-${i}`} className="px-3 py-1.5">
                  <div className="font-semibold tabular-nums text-gray-900">{bulkItemName(d)}</div>
                  <div className="text-xs tabular-nums text-gray-500">{`${d.buyerName ? `${d.buyerName} · ` : ""}${formatSatang(d.totalSatang)} บาท`}</div>
                </li>
              ))}
            </ul>
            <p className="mt-1.5 text-right font-semibold tabular-nums text-gray-900">{`ยอดรวม ${formatSatang(total)} บาท`}</p>
          </section>
        </>
      )}
      {preview.skipped.length > 0 && <SkippedSection heading={`ลบไม่ได้ — จะข้ามไป ${preview.skipped.length} ใบ`} items={preview.skipped} />}
    </div>
  );
}

/**
 * The window "ลบที่เลือก" opens. `ids` is the selection as it was when the window opened (later changes to the prop are
 * ignored: what the owner reads and what is sent must be the same set). `onDone(result)` runs when the delete went
 * through and the result was closed — however it was closed — so the list behind it reloads; `onCancel` when the window
 * closes with nothing deleted.
 */
export default function BulkDeleteDialog({
  ids: idsProp,
  onCancel,
  onDone,
}: {
  ids: string[];
  onCancel: () => void;
  onDone: (result: BulkResult) => void;
}) {
  const [ids] = useState(idsProp);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** `first` is what the owner saw on opening; `current` follows the code answer's newer preview. */
  const [previews, setPreviews] = useState<{ first: BulkPreview; current: BulkPreview } | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  /** What the DELETE answered, kept until the code window reports it went through. */
  const answerRef = useRef<BulkResult | null>(null);

  // On open: the preview — a dry run on the server. No code is asked for, nothing is emailed or deleted.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${BASE}/preview`, post({ ids }));
        if (!res.ok) {
          const message = await errorMessageOf(res, PREVIEW_FAILED);
          if (!cancelled) setLoadError(message);
          return;
        }
        const preview = readPreview(await res.json().catch(() => null));
        if (cancelled) return;
        if (preview) setPreviews({ first: preview, current: preview });
        else setLoadError(PREVIEW_FAILED);
      } catch {
        if (!cancelled) setLoadError(CONNECTION_MESSAGE);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ids, attempt]);

  if (result) {
    const close = () => onDone(result);
    return (
      <Shell title="ลบเอกสารเสร็จแล้ว" onClose={close}>
        <div className="space-y-3 text-sm">
          <p className="text-lg font-semibold tabular-nums text-green-700">{`ลบแล้ว ${result.deleted.length} ใบ`}</p>
          {result.skipped.length > 0 && <SkippedSection heading={`ข้ามไป ${result.skipped.length} ใบ`} items={result.skipped} />}
        </div>
        <div className="mt-6 flex">
          <button type="button" onClick={close} className="flex-1 rounded-xl bg-sky-600 px-4 py-2.5 font-semibold text-white hover:bg-sky-700">
            ปิด
          </button>
        </div>
      </Shell>
    );
  }

  if (!previews) {
    if (loadError) {
      return (
        <Shell title="ลบเอกสารที่เลือก" onClose={onCancel}>
          <p role="alert" className="text-sm text-red-600">{loadError}</p>
          <div className="mt-6 flex gap-3">
            <button type="button" onClick={onCancel} className={`flex-1 ${outlineButton}`}>
              ปิด
            </button>
            <button
              type="button"
              onClick={() => {
                setLoadError(null);
                setAttempt((n) => n + 1);
              }}
              className="flex-1 rounded-xl bg-sky-600 px-4 py-2.5 font-semibold text-white hover:bg-sky-700"
            >
              ลองอีกครั้ง
            </button>
          </div>
        </Shell>
      );
    }
    return (
      <Shell title="ลบเอกสารที่เลือก" onClose={onCancel}>
        <div className="flex items-center gap-3 text-sm text-gray-600" aria-live="polite">
          <Spinner className="h-5 w-5 text-sky-600" />
          <span>กำลังตรวจสอบเอกสารที่เลือก…</span>
        </div>
        <div className="mt-6 flex">
          <button type="button" onClick={onCancel} className={`flex-1 ${outlineButton}`}>
            ยกเลิก
          </button>
        </div>
      </Shell>
    );
  }

  const preview = previews.current;
  const count = preview.deleted.length;

  if (count === 0) {
    return (
      <Shell title="ลบเอกสารที่เลือกไม่ได้" onClose={onCancel}>
        <p className="mb-3 text-sm font-semibold text-red-700">ไม่มีเอกสารที่ลบได้ในรายการที่เลือก</p>
        <Lists preview={preview} />
        <div className="mt-6 flex">
          <button type="button" onClick={onCancel} className={`flex-1 ${outlineButton}`}>
            ปิด
          </button>
        </div>
      </Shell>
    );
  }

  if (!preview.needsCode) {
    const deleteDrafts = async () => {
      if (busy) return;
      setBusy(true);
      setDeleteError(null);
      try {
        const res = await fetch(BASE, post({ ids }));
        if (!res.ok) {
          setDeleteError(await errorMessageOf(res, "ลบเอกสารไม่สำเร็จ"));
        } else {
          setResult(readResult(await res.json().catch(() => null)) ?? { deleted: [], skipped: [] });
        }
      } catch {
        setDeleteError(CONNECTION_MESSAGE);
      }
      setBusy(false);
    };
    return (
      <Shell title={`ลบเอกสาร ${count} ใบ?`} busy={busy} onClose={onCancel}>
        <Lists preview={preview} />
        {deleteError && <p role="alert" className="mt-3 text-sm text-red-600">{deleteError}</p>}
        <div className="mt-6 flex gap-3">
          <button type="button" onClick={onCancel} disabled={busy} className={outlineButton}>
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={() => void deleteDrafts()}
            disabled={busy}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 font-semibold text-white hover:bg-red-700 disabled:opacity-60"
          >
            {busy && <Spinner className="h-4 w-4 text-white" />}
            {busy ? "กำลังลบ…" : `ลบ ${count} ใบ`}
          </button>
        </div>
      </Shell>
    );
  }

  /** Emails the owner ONE code for the batch — only when the button is pressed. The answer carries a fresh preview. */
  const requestCode = async (): Promise<CodeAsked | CodeRefused> => {
    const res = await fetch(`${BASE}/code`, post({ ids }));
    if (!res.ok) return { error: await errorMessageOf(res, "ส่งรหัสยืนยันไม่สำเร็จ"), retryAfterSeconds: retryAfterSecondsOf(res) };
    const body = (await res.json().catch(() => null)) as { email?: unknown; minutes?: unknown; preview?: unknown } | null;
    const fresh = readResult(body?.preview);
    if (fresh) setPreviews((p) => (p ? { first: p.first, current: { ...fresh, needsCode: true } } : p));
    return {
      email: typeof body?.email === "string" ? body.email : "อีเมลของเจ้าของ",
      minutes: typeof body?.minutes === "number" ? body.minutes : 10,
    };
  };
  /** The delete with the typed code: null when it went through, else the server's reason. */
  const submitCode = async (code: string): Promise<string | null> => {
    const res = await fetch(BASE, post({ ids, code }));
    if (!res.ok) return errorMessageOf(res, "ลบเอกสารไม่สำเร็จ");
    answerRef.current = readResult(await res.json().catch(() => null)) ?? { deleted: [], skipped: [] };
    return null;
  };
  const changed = signatureOf(previews.first) !== signatureOf(preview);

  return (
    <EmailCodeConfirmDialog
      title={`ลบเอกสาร ${count} ใบ?`}
      confirmText={`ลบ ${count} ใบ`}
      danger
      onRequestCode={requestCode}
      onSubmit={submitCode}
      onCancel={onCancel}
      onDone={() => setResult(answerRef.current ?? { deleted: [], skipped: [] })}
    >
      {changed && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800">
          {CHANGED_NOTE}
        </p>
      )}
      <Lists preview={preview} />
    </EmailCodeConfirmDialog>
  );
}
