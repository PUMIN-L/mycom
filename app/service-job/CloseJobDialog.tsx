"use client";

import { useEffect, useId, useRef, useState } from "react";
import ConfirmDialog from "../components/ConfirmDialog";
import Spinner from "../components/Spinner";
import { displayText } from "../lib/stripHtml";
import { normalizeWorkNote, workNoteProblem } from "../lib/serviceJobNote";
import type { ServiceJobEquipment, ServiceJobSummary } from "../lib/types";
import WorkTextBox from "./WorkTextBox";

// ปิดงาน: the signed paper is back, and the office types what was done on each machine — it is written into that machine's history
// (service_logs.resultDetails). The boxes start with what was typed before issuing (`workNote`), which closing never changes. Mount it with
// `key={job.id}`: one dialog belongs to one sheet. A backdrop click does not close it — typed text must not go that easily.
// "เรียบร้อย" is said only when what was typed is in the history: a sheet closed or cancelled elsewhere is told as such.

interface Machine {
  equipmentId: string;
  productName: string;
  serialNumber: string;
  prefill: string;
}

export default function CloseJobDialog({
  job,
  pdfBusy,
  pdfMaking,
  onSavePdf,
  onClosed,
  onClose,
}: {
  job: ServiceJobSummary;
  /** Some PDF is being made: only one at a time. */
  pdfBusy: boolean;
  /** THIS sheet's PDF is being made. */
  pdfMaking: boolean;
  onSavePdf: () => void;
  /** The sheet is closed now (the list behind is out of date). */
  onClosed: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  /** "completed" / "cancelled": the sheet was not open any more when it was loaded. */
  const [load, setLoad] = useState<"loading" | "failed" | "ready" | "completed" | "cancelled">("loading");
  const [attempt, setAttempt] = useState(0);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [texts, setTexts] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  /** How many machines were recorded — null until the sheet is closed. */
  const [recorded, setRecorded] = useState<number | null>(null);
  /** Someone else closed the sheet before the press: the typed texts are nowhere but here. */
  const [lost, setLost] = useState(false);
  const [asking, setAsking] = useState(false);
  const sendingRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const pdfButtonRef = useRef<HTMLButtonElement>(null);
  const onClosedRef = useRef(onClosed);
  useEffect(() => {
    onClosedRef.current = onClosed;
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/service-jobs/${encodeURIComponent(job.id)}`);
        const data = await res.json();
        if (!res.ok || data?.id !== job.id || !Array.isArray(data.equipments)) throw new Error("load");
        if (cancelled) return;
        if (data.status === "completed" || data.status === "cancelled") {
          setLoad(data.status);
          onClosedRef.current();
          return;
        }
        // No status = not a sheet to close.
        if (data.status !== "issued") throw new Error("load");
        const rows: Machine[] = (data.equipments as ServiceJobEquipment[]).map((e) => ({
          equipmentId: e.equipmentId,
          productName: displayText(e.productName || ""),
          serialNumber: e.serialNumber || "",
          prefill: normalizeWorkNote(displayText(e.workNote || "")),
        }));
        setMachines(rows);
        setTexts(rows.map((r) => r.prefill));
        setLoad("ready");
      } catch {
        if (!cancelled) setLoad("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [job.id, attempt]);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);
  useEffect(() => {
    if (recorded !== null) pdfButtonRef.current?.focus();
  }, [recorded]);

  const problems = texts.map((t, i) => workNoteProblem(t, i + 1));
  const changed = machines.some((m, i) => texts[i] !== m.prefill);
  const notOpen = load === "completed" || load === "cancelled";
  /** There is still something to send. */
  const editing = recorded === null && !lost && !notOpen;

  function requestClose() {
    if (sending) return;
    if (editing && changed) setAsking(true);
    else onClose();
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.preventDefault();
      if (asking) setAsking(false);
      else requestClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  async function submit() {
    if (sendingRef.current || load === "loading" || problems.some(Boolean)) return;
    sendingRef.current = true;
    setSending(true);
    setError("");
    const sent = load === "ready" ? Object.fromEntries(machines.map((m, i) => [m.equipmentId, texts[i]])) : null;
    try {
      // With no machines loaded nothing is said about the texts: the server records each machine's own workNote.
      const res = await fetch(
        `/api/service-jobs/${encodeURIComponent(job.id)}/complete`,
        sent
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ results: sent }),
            }
          : { method: "POST" }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        // The store's Thai sentence explains itself.
        setError(data?.error || "ปิดงานไม่สำเร็จ กรุณาลองใหม่");
        return;
      }
      const equipments: ServiceJobEquipment[] | null = Array.isArray(data?.equipments) ? data.equipments : null;
      // Closed before this request: fine when the history holds exactly what was typed (our own retry), not otherwise.
      const notSaved =
        data?.alreadyClosed === true &&
        sent !== null &&
        Object.entries(sent).some(
          ([id, text]) => equipments?.find((e) => e.equipmentId === id)?.workDone !== normalizeWorkNote(text)
        );
      if (notSaved) setLost(true);
      else setRecorded(equipments ? equipments.length : job.equipmentCount);
      onClosed();
    } catch {
      setError("เกิดข้อผิดพลาด กรุณาลองใหม่");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  const secondary =
    "flex-1 px-4 py-2.5 rounded-lg border border-gray-300 text-gray-700 font-semibold hover:bg-gray-50 transition disabled:opacity-60";
  const primary =
    "flex-1 px-4 py-2.5 rounded-lg bg-green-600 text-white font-semibold hover:bg-green-700 transition flex justify-center items-center gap-2 disabled:opacity-60";

  return (
    <>
      <div
        data-testid="close-job-backdrop"
        className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-3"
      >
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-full flex flex-col outline-none animate-fadeIn"
        >
          <h3 id={titleId} className="shrink-0 px-6 pt-6 pb-3 text-xl font-bold text-gray-900 break-words">
            {recorded !== null
              ? `ปิดงาน ${job.jobNo} เรียบร้อย`
              : load === "completed"
                ? "ใบนี้ถูกปิดงานไปก่อนแล้ว"
                : load === "cancelled"
                  ? "ใบนี้ถูกยกเลิกไปแล้ว"
                  : lost
                    ? "ไม่ได้บันทึกข้อความ"
                    : "ยืนยันการปิดงาน"}
          </h3>

          <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-3">
            {recorded !== null ? (
              <p className="text-gray-600">บันทึกลงประวัติเครื่อง {recorded} เครื่อง และใบนี้ปิดแล้ว</p>
            ) : notOpen ? (
              <p className="text-gray-600">เลขที่ใบ {job.jobNo} — ครั้งนี้ไม่มีการบันทึกอะไรเพิ่ม</p>
            ) : (
              <>
                {lost ? (
                  <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-800">
                    ใบนี้ถูกปิดงานไปก่อนแล้ว ข้อความที่พิมพ์ครั้งนี้ไม่ได้ถูกบันทึก
                  </p>
                ) : (
                  <p className="text-sm text-gray-600 whitespace-pre-wrap">
                    {`กระดาษที่เซ็นแล้วของใบ ${job.jobNo} กลับมาถึงออฟฟิศแล้วใช่หรือไม่?\n\nเมื่อปิดงาน ระบบจะบันทึกการเข้าบริการครั้งนี้ลงในประวัติของเครื่องทั้ง ${job.equipmentCount} เครื่อง ในใบนี้ (อ้างอิงเลขที่ใบ ${job.jobNo}) และปิดนัดหมายที่ผูกไว้ให้ด้วย\n\nใบที่ปิดแล้วจะแก้ไข ยกเลิก หรือลบไม่ได้อีก`}
                  </p>
                )}

                {load === "loading" && (
                  <div role="status" className="flex items-center gap-2 py-4 text-sm text-gray-500">
                    <Spinner className="h-4 w-4 text-orange-500" />
                    กำลังโหลดรายการเครื่อง...
                  </div>
                )}
                {load === "failed" && (
                  <div className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                    <p>โหลดรายการเครื่องไม่สำเร็จ — ปิดงานได้โดยไม่ต้องพิมพ์สรุป หรือลองโหลดอีกครั้ง</p>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => {
                        setLoad("loading");
                        setAttempt((n) => n + 1);
                      }}
                      className="mt-2 px-3 py-1.5 rounded-lg bg-white border border-amber-300 font-semibold disabled:opacity-60"
                    >
                      ลองใหม่
                    </button>
                  </div>
                )}
                {load === "ready" && (
                  <ul className="mt-3 space-y-3">
                    {machines.map((m, i) => (
                      <li key={m.equipmentId} className="border border-gray-200 rounded-lg p-3 bg-gray-50/60">
                        <div className="text-sm font-semibold text-gray-800 break-words">
                          {i + 1}. {m.productName || "(ไม่ทราบชื่อเครื่อง)"}
                        </div>
                        <div className="text-xs text-gray-500 font-mono mt-0.5">หมายเลขเครื่อง: {m.serialNumber || "—"}</div>
                        <WorkTextBox
                          id={`close-work-${m.equipmentId}`}
                          label="สรุปงานที่ทำ (ไม่ใส่ก็ได้)"
                          value={texts[i] ?? ""}
                          onChange={(value) => setTexts((prev) => prev.map((t, at) => (at === i ? value : t)))}
                          hint={lost ? "ยังไม่ได้บันทึก — คัดลอกเก็บไว้ได้" : "บันทึกลงประวัติของเครื่องนี้"}
                          readOnly={lost}
                          problem={problems[i] ?? null}
                          errorTestId={`close-work-error-${m.equipmentId}`}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>

          <div className="shrink-0 border-t border-gray-100 px-6 py-4">
            {error && (
              <p role="alert" className="mb-3 text-sm font-semibold text-red-600">
                {error}
              </p>
            )}
            <div className="flex gap-3">
              {editing ? (
                <>
                  <button type="button" onClick={requestClose} disabled={sending} className={secondary}>
                    ยกเลิก
                  </button>
                  <button type="button" onClick={submit} disabled={sending || load === "loading"} className={primary}>
                    {sending && <Spinner className="h-4 w-4 text-white" />}
                    {sending ? "กำลังปิดงาน..." : "ปิดงาน"}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={onClose} className={secondary}>
                    ปิดหน้าต่าง
                  </button>
                  {load !== "cancelled" && (
                    <button ref={pdfButtonRef} type="button" onClick={onSavePdf} disabled={pdfBusy} className={primary}>
                      {pdfMaking ? "กำลังสร้าง PDF..." : "⬇️ บันทึก PDF"}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {asking && (
        <ConfirmDialog
          title="ทิ้งข้อความที่พิมพ์ไว้?"
          message="ข้อความสรุปงานที่พิมพ์ไว้จะหายไป และใบงานยังไม่ถูกปิด"
          confirmText="ทิ้งข้อความ"
          cancelText="กลับไปพิมพ์ต่อ"
          onConfirm={onClose}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}
