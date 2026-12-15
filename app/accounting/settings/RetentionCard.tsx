"use client";

import { useEffect, useState } from "react";
import PasswordConfirmDialog from "../PasswordConfirmDialog";
import Spinner from "../../components/Spinner";
import { errorMessageOf } from "../../lib/apiErrorMessage";
import { addDaysToDateString, formatDisplayDate, formatDisplayDateTime } from "../../lib/dateFormat";
import { downloadExcel, type ExcelSheet } from "../../lib/xlsxExport";
import { NOTICE_DAYS } from "../../lib/accounting/retentionRules";
import type { RetentionStatus } from "../../lib/accounting/retentionStatus";

const LOAD_FAILED = "โหลดสถานะการลบเอกสารอัตโนมัติไม่สำเร็จ";
const CHECK_CONNECTION = "ตรวจสอบการเชื่อมต่อแล้วลองใหม่";

const COUNT_KEYS = ["totalSets", "totalDocs", "roundSets", "roundDocs", "notifiedSets", "neverDueSets"] as const;
const TEXT_OR_NULL_KEYS = ["pausedAt", "pausedBy", "nextDueDate", "earliestDeleteOn"] as const;

/** Whether what the server answered really is a status — a damaged answer is a failed load, never a card with holes in it. */
function isRetentionStatus(value: unknown): value is RetentionStatus {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.paused === "boolean" &&
    typeof s.today === "string" &&
    COUNT_KEYS.every((k) => typeof s[k] === "number" && Number.isFinite(s[k])) &&
    TEXT_OR_NULL_KEYS.every((k) => s[k] === null || typeof s[k] === "string")
  );
}

type Phase = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ok"; status: RetentionStatus };

const count = (n: number) => n.toLocaleString("th-TH");

/**
 * The 6-year delete at a glance (Q7 step 7.4b): whether it is running or paused, how many accounting documents there are, when
 * the first set is due, what the next round is and how much of it the owner was already told about, the Excel list of that round,
 * and the switch that pauses / resumes it (behind the password, like every other change on this page).
 *
 * It loads its own status and a failure here only shows in the card — the rest of the settings page never depends on it.
 */
export default function RetentionCard() {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  // Bumped by ลองใหม่. "loading" is set by whoever bumps it (and is the first state), never synchronously inside the effect.
  const [loadKey, setLoadKey] = useState(0);
  // Which way the open password dialog switches it. Kept here, not read off the status, so the dialog does not flip its own
  // wording the moment the answer arrives and before it closes.
  const [asking, setAsking] = useState<"pause" | "resume" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/accounting/retention", { cache: "no-store" });
        if (!res.ok) {
          const message = await errorMessageOf(res, LOAD_FAILED);
          if (!cancelled) setPhase({ kind: "error", message });
          return;
        }
        const body: unknown = await res.json().catch(() => null);
        if (cancelled) return;
        setPhase(isRetentionStatus(body) ? { kind: "ok", status: body } : { kind: "error", message: LOAD_FAILED });
      } catch {
        if (!cancelled) setPhase({ kind: "error", message: `${LOAD_FAILED} ${CHECK_CONNECTION}` });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadKey]);

  const download = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/accounting/retention/export", { cache: "no-store" });
      if (!res.ok) {
        setDownloadError(await errorMessageOf(res, "ดาวน์โหลดไม่สำเร็จ"));
        return;
      }
      const file = (await res.json().catch(() => null)) as { filename?: unknown; sheets?: unknown } | null;
      if (!file || typeof file.filename !== "string" || !Array.isArray(file.sheets)) {
        setDownloadError("ดาวน์โหลดไม่สำเร็จ");
        return;
      }
      await downloadExcel(file.filename, file.sheets as ExcelSheet[]);
    } catch {
      setDownloadError(`ดาวน์โหลดไม่สำเร็จ ${CHECK_CONNECTION}`);
    } finally {
      setDownloading(false);
    }
  };

  const submitSwitch = async (password: string): Promise<string | null> => {
    if (!asking) return "บันทึกไม่สำเร็จ";
    const res = await fetch("/api/accounting/retention", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paused: asking === "pause", password }),
    });
    if (!res.ok) return errorMessageOf(res, "บันทึกไม่สำเร็จ");
    const body: unknown = await res.json().catch(() => null);
    if (!isRetentionStatus(body)) return "บันทึกไม่สำเร็จ";
    setPhase({ kind: "ok", status: body });
    return null;
  };

  const openDialog = (way: "pause" | "resume") => {
    setNotice(null);
    setAsking(way);
  };

  return (
    <>
      <section className="bg-white rounded-2xl border border-gray-200 p-6 space-y-4" aria-labelledby="acc-retention-title">
        <div className="space-y-1">
          <h2 id="acc-retention-title" className="text-lg font-bold text-gray-900">ลบเอกสารบัญชีอัตโนมัติ (เก็บ 6 ปี)</h2>
          <p className="text-sm text-gray-500">
            ใบแจ้งหนี้/ใบกำกับภาษี ใบเสร็จ ใบวางบิล ใบลดหนี้ และใบเพิ่มหนี้ เก็บไว้ 6 ปีนับจากสิ้นปีของเอกสาร แล้วระบบลบให้อัตโนมัติ — เอกสารที่ผูกกันลบพร้อมกันเป็นชุด และระบบส่งอีเมลพร้อมไฟล์ Excel แจ้งล่วงหน้า {NOTICE_DAYS} วัน
          </p>
        </div>

        {phase.kind === "loading" && (
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <Spinner className="h-4 w-4 text-sky-600" />
            <span>กำลังโหลด…</span>
          </div>
        )}

        {phase.kind === "error" && (
          <div role="alert" className="rounded-xl border border-red-100 bg-red-50/50 px-4 py-3 space-y-2">
            <p className="text-sm text-red-700">{phase.message}</p>
            <button
              type="button"
              onClick={() => {
                setPhase({ kind: "loading" });
                setLoadKey((n) => n + 1);
              }}
              className="px-4 py-2 rounded-xl border border-gray-300 font-semibold hover:bg-gray-50"
            >
              ลองใหม่
            </button>
          </div>
        )}

        {phase.kind === "ok" && (
          <Loaded
            status={phase.status}
            downloading={downloading}
            onDownload={() => void download()}
            onSwitch={() => openDialog(phase.status.paused ? "resume" : "pause")}
          />
        )}

        {downloadError && <p role="alert" className="text-sm text-red-600">{downloadError}</p>}
        {notice && <p role="status" className="text-sm font-semibold text-green-700">{notice}</p>}
      </section>

      {asking && phase.kind === "ok" && (
        // In a wrapper of its own: the page spaces its direct children with `space-y-*`, and a margin on the
        // `fixed` overlay itself would push it off the top-left corner of the screen.
        <div>
          <PasswordConfirmDialog
            title={asking === "pause" ? "หยุดลบเอกสารบัญชีอัตโนมัติ" : "เปิดลบเอกสารบัญชีอัตโนมัติอีกครั้ง"}
            confirmText={asking === "pause" ? "หยุดลบ" : "เปิดอีกครั้ง"}
            onSubmit={submitSwitch}
            onCancel={() => setAsking(null)}
            onDone={() => {
              setNotice(asking === "pause" ? "หยุดลบอัตโนมัติแล้ว" : "เปิดลบอัตโนมัติแล้ว");
              setAsking(null);
            }}
          >
            {asking === "pause" ? (
              <p>ระหว่างที่หยุด ระบบจะไม่ส่งอีเมลแจ้งและไม่ลบเอกสารใดเลย จนกว่าจะกลับมาเปิดอีกครั้ง</p>
            ) : (
              <>
                <p>{`ชุดที่แจ้งทางอีเมลไว้แล้วจะลบได้ไม่ก่อนวันที่ ${formatDisplayDate(addDaysToDateString(phase.status.today, NOTICE_DAYS))} (${NOTICE_DAYS} วันหลังจากเปิด)`}</p>
                <p>{`ชุดที่ยังไม่ได้แจ้ง ระบบจะส่งอีเมลพร้อมไฟล์ Excel แจ้งก่อน ${NOTICE_DAYS} วันเหมือนเดิม`}</p>
              </>
            )}
          </PasswordConfirmDialog>
        </div>
      )}
    </>
  );
}

/** What the card says once the status is in: the on / off state, the numbers, and the two buttons. */
function Loaded({
  status: s,
  downloading,
  onDownload,
  onSwitch,
}: {
  status: RetentionStatus;
  downloading: boolean;
  onDownload: () => void;
  onSwitch: () => void;
}) {
  const resumeDay = addDaysToDateString(s.today, NOTICE_DAYS);
  // While paused the stored earliest day may be long past; turning it on today would push it to at least today + 30 days.
  const ifResumedOn = s.earliestDeleteOn && s.earliestDeleteOn > resumeDay ? s.earliestDeleteOn : resumeDay;
  const pausedLine = [
    "หยุดอยู่",
    s.pausedAt && formatDisplayDateTime(s.pausedAt) ? `ตั้งแต่ ${formatDisplayDateTime(s.pausedAt)}` : "",
    s.pausedBy ? `โดย ${s.pausedBy}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      {s.paused ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 space-y-1">
          <p className="font-semibold">{pausedLine}</p>
          <p>ระหว่างนี้ระบบไม่ส่งอีเมลแจ้งและไม่ลบเอกสารใดเลย จนกว่าจะเปิดอีกครั้ง</p>
        </div>
      ) : (
        <p className="rounded-xl border border-green-200 bg-green-50 px-4 py-2 text-sm font-semibold text-green-800">
          เปิดอยู่ — ระบบลบเอกสารที่ครบ 6 ปีให้อัตโนมัติ
        </p>
      )}

      {s.totalSets === 0 ? (
        <p className="text-sm text-gray-600">ยังไม่มีเอกสารบัญชีในระบบ</p>
      ) : (
        <div className="space-y-1 text-sm text-gray-700 tabular-nums">
          <p>{`เอกสารบัญชีทั้งหมด ${count(s.totalDocs)} ใบ (${count(s.totalSets)} ชุด)`}</p>
          <p>
            {s.nextDueDate
              ? `ชุดแรกครบ 6 ปีวันที่ ${formatDisplayDate(s.nextDueDate)}${s.nextDueDate <= s.today ? " (เลยกำหนดแล้ว)" : ""}`
              : "ยังไม่มีชุดใดที่จะครบ 6 ปี"}
          </p>
          {s.roundSets > 0 && (
            <>
              <p>{`รอบถัดไป ${count(s.roundDocs)} ใบ (${count(s.roundSets)} ชุด) · แจ้งทางอีเมลแล้ว ${count(s.notifiedSets)} จาก ${count(s.roundSets)} ชุด`}</p>
              {s.paused ? (
                <p>{`ถ้าเปิดอีกครั้งวันนี้ จะลบได้ไม่ก่อนวันที่ ${formatDisplayDate(ifResumedOn)}`}</p>
              ) : (
                s.earliestDeleteOn && <p>{`ลบได้เร็วที่สุดวันที่ ${formatDisplayDate(s.earliestDeleteOn)}`}</p>
              )}
            </>
          )}
          {s.neverDueSets > 0 && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
              {`มี ${count(s.neverDueSets)} ชุดที่อ่านวันที่ของเอกสารไม่ได้ — ระบบจะไม่ลบชุดเหล่านี้`}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onDownload}
          disabled={s.roundSets === 0 || downloading}
          className="px-4 py-2 rounded-xl border border-sky-200 text-sky-700 font-semibold hover:bg-sky-50 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2"
        >
          {downloading && <Spinner className="h-4 w-4 text-sky-600" />}
          {downloading ? "กำลังเตรียมไฟล์…" : "ดาวน์โหลดรายการที่จะลบ (Excel)"}
        </button>
        {s.paused ? (
          <button
            type="button"
            onClick={onSwitch}
            className="px-4 py-2 rounded-xl bg-sky-600 text-white font-semibold hover:bg-sky-700"
          >
            เปิดลบอัตโนมัติอีกครั้ง
          </button>
        ) : (
          <button
            type="button"
            onClick={onSwitch}
            className="px-4 py-2 rounded-xl border border-amber-300 text-amber-800 font-semibold hover:bg-amber-50"
          >
            หยุดลบอัตโนมัติ
          </button>
        )}
      </div>
    </>
  );
}
