"use client";
import React, { useState, useEffect, useRef } from "react";
import DatePicker from "../DatePicker";
import { useModalEscape } from "../useModalEscape";
import type { ServiceSchedule } from "../../lib/types";
import { toLocalDateString, formatDisplayDate } from "../../lib/dateFormat";
import { splitCallSchedules, isOverdueCall } from "../../lib/callScheduleList";

interface CustomerCallScheduleSectionProps {
  customerId: string;
}

/** "YYYY-MM-DD" -> a LOCAL Date for the picker, and the exact inverse of
 *  `toLocalDateString` above.
 *
 *  `new Date("2026-09-05")` is parsed as UTC MIDNIGHT, so on any machine west
 *  of Greenwich the picker opens on the 4th: the card says 5 ก.ย., the edit
 *  modal highlights 4 ก.ย., and clicking the highlighted day writes 2026-09-04
 *  back — the appointment silently moves a day earlier just for being opened.
 *
 *  This is the fourth copy of this function (AlertDateSearchPanel.tsx,
 *  TaskFormModal.tsx, app/crm/alerts/page.tsx). It belongs beside
 *  `toLocalDateString` in app/lib/dateFormat.ts; that file is owned elsewhere
 *  in this change, so the consolidation is left as a follow-up rather than a
 *  conflicting edit. */
function parseDateValue(value: string | null | undefined): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

// Customer-scoped call-follow-up schedules — the same service_schedules
// records/API as equipment schedules (see EquipmentDetailsModal.tsx), but
// scoped to customerId instead of equipmentId and always scheduleType
// "phone_call" (a general follow-up call, not tied to any specific
// equipment sold). Kept as a separate component rather than reusing/editing
// EquipmentDetailsModal.tsx to avoid any regression risk to that
// already-working, heavily-used equipment flow.
//
// It sits ABOVE บันทึกลูกค้า in the customer window, so only a few rows show
// at first (lib/callScheduleList.ts); the older ones are behind a button.
// The heading counts what is still waiting and what is overdue. Rows, loading
// state and opened histories belong to one customer: switching clears them,
// and a late answer for the previous one is ignored. Below `sm` a row stacks.
export default function CustomerCallScheduleSection({
  customerId,
}: CustomerCallScheduleSectionProps) {
  const [schedules, setSchedules] = useState<ServiceSchedule[]>([]);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<Partial<ServiceSchedule> | null>(null);

  const [completingScheduleId, setCompletingScheduleId] = useState<string | null>(null);
  const [completeForm, setCompleteForm] = useState({
    serviceReportNumber: "",
    actionDate: toLocalDateString(new Date()),
    resultDetails: "",
    customerFeedback: "",
  });

  const [completeDateError, setCompleteDateError] = useState(false);

  const [logs, setLogs] = useState<{ [scheduleId: string]: any[] }>({});

  const [deleteScheduleConfirm, setDeleteScheduleConfirm] = useState<ServiceSchedule | null>(null);
  const [deleteCompletedSchedule, setDeleteCompletedSchedule] = useState<ServiceSchedule | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [scheduleFormError, setScheduleFormError] = useState(false);
  // Whether the appointments could not be loaded. Said as that, with a retry:
  // a failed load used to read "ยังไม่มีนัดหมายโทรติดตาม", as if there were none.
  const [loadFailed, setLoadFailed] = useState(false);

  // False until this customer's first answer: "loading", not "there are none".
  const [hasAnswer, setHasAnswer] = useState(false);

  // The older appointments, unfolded. Folded again for another customer, but
  // not by a refetch after adding, editing, finishing or deleting one.
  const [showOlder, setShowOlder] = useState(false);
  // Another customer: drop everything of the previous one before painting.
  const [shownCustomerId, setShownCustomerId] = useState(customerId);
  if (shownCustomerId !== customerId) {
    setShownCustomerId(customerId);
    setShowOlder(false);
    setSchedules([]);
    setLogs({});
    setLoadFailed(false);
    setHasAnswer(false);
  }
  const { shown, hidden } = splitCallSchedules(schedules);
  const rows = showOlder ? [...shown, ...hidden] : shown;

  const today = toLocalDateString(new Date());
  const pendingCount = schedules.filter((s) => s.status === "pending").length;
  const overdueCount = schedules.filter((s) => isOverdueCall(s.status, s.scheduledDate, today)).length;

  // The customer on screen, and the number of the latest list request: only
  // that request's answer is used.
  const customerIdRef = useRef(customerId);
  const listRequestRef = useRef(0);

  useEffect(() => {
    customerIdRef.current = customerId;
    fetchSchedules(customerId);
  }, [customerId]);

  const fetchSchedules = async (custId: string) => {
    // A save that finished after the switch asks for the previous customer.
    if (custId !== customerIdRef.current) return;
    const request = ++listRequestRef.current;
    const isStale = () => request !== listRequestRef.current;
    try {
      const res = await fetch(`/api/admin/schedules?customerId=${custId}`);
      if (res.ok) {
        const data = await res.json();
        if (isStale()) return;
        setSchedules(Array.isArray(data) ? data : data.schedules || []);
        setLoadFailed(false);
      } else {
        if (isStale()) return;
        setLoadFailed(true);
      }
    } catch (err) {
      console.error("Failed to fetch schedules", err);
      if (isStale()) return;
      setLoadFailed(true);
    }
    setHasAnswer(true);
  };

  // The windows this section opens, each a dialog of its own: Esc closes the
  // one on top (and not the customer window under it) — as its backdrop
  // does, and never under a save.
  const scheduleFormRef = useRef<HTMLDivElement>(null);
  const completeFormRef = useRef<HTMLDivElement>(null);
  const deleteConfirmRef = useRef<HTMLDivElement>(null);
  const deleteCompletedRef = useRef<HTMLDivElement>(null);
  const closeScheduleForm = () => {
    if (isSaving) return;
    setIsScheduleModalOpen(false);
    setScheduleFormError(false);
  };
  useModalEscape(scheduleFormRef, closeScheduleForm, isScheduleModalOpen);
  useModalEscape(completeFormRef, () => { if (!isSaving) setCompletingScheduleId(null); }, !!completingScheduleId);
  useModalEscape(deleteConfirmRef, () => { if (!isSaving) setDeleteScheduleConfirm(null); }, !!deleteScheduleConfirm);
  useModalEscape(deleteCompletedRef, () => { if (!isSaving) setDeleteCompletedSchedule(null); }, !!deleteCompletedSchedule);

  const fetchLogs = async (scheduleId: string) => {
    const custId = customerIdRef.current;
    try {
      const res = await fetch(`/api/admin/schedules/${scheduleId}/logs`);
      if (res.ok) {
        const data = await res.json();
        if (custId !== customerIdRef.current) return;
        setLogs((prev) => ({ ...prev, [scheduleId]: Array.isArray(data) ? data : data.logs || [] }));
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    if (!editingSchedule?.scheduledDate) {
      setScheduleFormError(true);
      alert("กรุณาระบุวันที่นัดหมาย");
      return;
    }
    setScheduleFormError(false);
    setIsSaving(true);
    try {
      const method = editingSchedule.id ? "PUT" : "POST";
      const url = editingSchedule.id
        ? `/api/admin/schedules/${editingSchedule.id}`
        : "/api/admin/schedules";
      const body = {
        ...editingSchedule,
        customerId: editingSchedule.customerId || customerId,
        scheduleType: "phone_call",
      };
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error("Failed to save schedule");
      setIsScheduleModalOpen(false);
      setEditingSchedule(null);
      fetchSchedules(customerId);
    } catch (err) {
      console.error(err);
      alert("บันทึกนัดหมายไม่สำเร็จ");
    } finally {
      setIsSaving(false);
    }
  };

  const executeDeleteSchedule = async () => {
    if (!deleteScheduleConfirm || isSaving) return;
    setIsSaving(true);
    try {
      const res = await fetch(`/api/admin/schedules/${deleteScheduleConfirm.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
      setDeleteScheduleConfirm(null);
      fetchSchedules(customerId);
    } catch (err) {
      console.error(err);
      alert("ลบนัดหมายไม่สำเร็จ");
    } finally {
      setIsSaving(false);
    }
  };

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingScheduleId || isSaving) return;
    if (!completeForm.actionDate) {
      setCompleteDateError(true);
      alert("กรุณาระบุวันที่ดำเนินการ");
      return;
    }
    setIsSaving(true);
    try {
      const res = await fetch(`/api/admin/schedules/${completingScheduleId}/logs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(completeForm),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed");
      }
      setCompletingScheduleId(null);
      setCompleteForm({
        serviceReportNumber: "",
        actionDate: toLocalDateString(new Date()),
        resultDetails: "",
        customerFeedback: "",
      });
      fetchSchedules(customerId);
    } catch (err) {
      console.error(err);
      alert(err instanceof Error ? err.message : "บันทึกผลงานไม่สำเร็จ");
    } finally {
      setIsSaving(false);
    }
  };

  const executeDeleteCompletedSchedule = async () => {
    if (!deleteCompletedSchedule || isSaving) return;
    setIsSaving(true);
    try {
      const res = await fetch(`/api/admin/schedules/${deleteCompletedSchedule.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete schedule");
      setDeleteCompletedSchedule(null);
      fetchSchedules(customerId);
    } catch (err) {
      console.error(err);
      alert("ลบนัดหมายไม่สำเร็จ");
    } finally {
      setIsSaving(false);
    }
  };

  const scheduleStatusBadge = (status: string, date: string) => {
    if (status === "completed")
      return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-green-100 text-green-700">✅ เสร็จแล้ว</span>;
    if (status === "cancelled")
      return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-gray-100 text-gray-500">ยกเลิก</span>;
    if (isOverdueCall(status, date, today))
      return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-red-100 text-red-700">⚠️ เกินกำหนด</span>;
    return <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-yellow-100 text-yellow-700">รอดำเนินการ</span>;
  };

  // One element, the windows inside it: the customer window spaces its direct
  // children (`space-y-4`), and a margin on a `fixed inset-0` backdrop would
  // leave a strip of the page uncovered.
  return (
    <div>
      <div>
        <div className="flex justify-between items-center gap-3 mb-4">
          <div className="flex flex-wrap items-baseline gap-x-2 min-w-0">
            <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider">📞 นัดหมายโทรติดตาม</h3>
            {pendingCount > 0 && <span className="text-xs text-gray-500">ยังไม่ได้โทร {pendingCount}</span>}
            {overdueCount > 0 && <span className="text-xs font-semibold text-red-600">เกินกำหนด {overdueCount}</span>}
          </div>
          <button
            onClick={() => { setEditingSchedule({ scheduledDate: "", notes: "" }); setIsScheduleModalOpen(true); }}
            className="shrink-0 px-3 py-1.5 bg-orange-500 text-white font-semibold rounded-xl hover:bg-orange-600 transition-all text-xs flex items-center gap-1"
          >
            + เพิ่มนัดหมาย
          </button>
        </div>

        {!hasAnswer && schedules.length === 0 ? (
          <p role="status" className="text-gray-400 text-center py-6 text-sm bg-gray-50 rounded-2xl border border-gray-100">กำลังโหลดนัดหมาย…</p>
        ) : loadFailed && schedules.length === 0 ? (
          <div role="alert" className="flex flex-col items-center gap-2 py-6 text-sm bg-gray-50 rounded-2xl border border-gray-100">
            <p className="text-gray-700 font-semibold">โหลดนัดหมายโทรติดตามไม่สำเร็จ</p>
            <button
              type="button"
              onClick={() => fetchSchedules(customerId)}
              className="px-3 py-1.5 bg-white border border-gray-200 text-gray-700 font-semibold rounded-lg hover:bg-gray-50 transition-all text-xs"
            >
              ลองใหม่
            </button>
          </div>
        ) : schedules.length === 0 ? (
          <p className="text-gray-400 text-center py-6 text-sm bg-gray-50 rounded-2xl border border-gray-100">ยังไม่มีนัดหมายโทรติดตาม</p>
        ) : (
          <div className="space-y-3">
            {rows.map((s) => (
              <div key={s.id} className="border border-gray-100 rounded-xl p-4 hover:bg-gray-50/50 transition-colors">
                <div className="flex flex-col gap-2 sm:flex-row sm:gap-0 sm:justify-between sm:items-start">
                  <div className="min-w-0 break-words">
                    <div className="font-semibold text-gray-800 text-sm">{formatDisplayDate(s.scheduledDate)}</div>
                    {s.notes && <div className="text-xs text-gray-400 mt-0.5 line-clamp-2 sm:line-clamp-1">{s.notes}</div>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:shrink-0">
                    {scheduleStatusBadge(s.status, s.scheduledDate)}
                    {s.status === "pending" && (
                      <>
                        <button
                          onClick={(e) => { e.stopPropagation(); setEditingSchedule(s); setIsScheduleModalOpen(true); }}
                          className="min-h-10 sm:min-h-0 px-2.5 py-1.5 bg-orange-50 text-orange-700 hover:bg-orange-100 text-xs font-semibold rounded-lg transition-all flex items-center gap-1"
                          title="แก้ไขนัดหมาย"
                        >
                          ✏️ แก้ไข
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); setCompletingScheduleId(s.id); setCompleteDateError(false); setCompleteForm({ serviceReportNumber: "", actionDate: toLocalDateString(new Date()), resultDetails: "", customerFeedback: "" }); }}
                          className="min-h-10 sm:min-h-0 px-3 py-1.5 bg-green-500 text-white text-xs font-semibold rounded-lg hover:bg-green-600 transition-all"
                        >
                          ✅ จบงาน
                        </button>
                      </>
                    )}
                    {s.status === "completed" && !logs[s.id] && (
                      <button
                        onClick={(e) => { e.stopPropagation(); fetchLogs(s.id); }}
                        className="min-h-10 sm:min-h-0 px-3 py-1.5 bg-gray-100 text-gray-600 text-xs font-semibold rounded-lg hover:bg-gray-200 transition-all"
                      >
                        📋 ดูประวัติ
                      </button>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (s.status === "completed") {
                          setDeleteCompletedSchedule(s);
                        } else {
                          setDeleteScheduleConfirm(s);
                        }
                      }}
                      className="inline-flex items-center justify-center min-h-10 min-w-10 sm:min-h-0 sm:min-w-0 p-1.5 text-gray-400 hover:text-red-500 transition-colors rounded-lg hover:bg-red-50"
                      title="ลบนัดหมาย"
                      aria-label="ลบนัดหมาย"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
                    </button>
                  </div>
                </div>
                {logs[s.id] && logs[s.id].length > 0 && (
                  <div className="mt-3 pt-3 border-t border-gray-100 space-y-2">
                    {logs[s.id].map((log) => (
                      <div key={log.id} className="bg-gray-50 rounded-lg p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="font-semibold text-gray-700">เลขที่รายงาน:</span>
                          <span className="text-gray-600">{log.serviceReportNumber || "—"}</span>
                          <span className="text-gray-300">|</span>
                          <span className="text-gray-500">{log.actionDate}</span>
                        </div>
                        {log.resultDetails && <p className="text-gray-600">{log.resultDetails}</p>}
                        {log.customerFeedback && (
                          <p className="text-blue-600 mt-1">💡 ความเห็นลูกค้า: {log.customerFeedback}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {(hidden.length > 0 || showOlder) && (
              <button
                type="button"
                aria-expanded={showOlder}
                onClick={() => setShowOlder((open) => !open)}
                className="w-full min-h-11 px-3 py-2 bg-white border border-gray-200 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 transition-all text-xs"
              >
                {showOlder ? "ย่อนัดที่ผ่านมา" : `ดูนัดที่ผ่านมาอีก ${hidden.length} นัด`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── Schedule Add/Edit Modal ───────────────────────────────────────── */}
      {isScheduleModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[160] flex items-center justify-center p-4" onClick={closeScheduleForm}>
          <div ref={scheduleFormRef} role="dialog" aria-modal="true" aria-labelledby="call-schedule-form-title" className="bg-white rounded-2xl shadow-2xl w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="p-6 border-b border-gray-100">
              <h3 id="call-schedule-form-title" className="text-xl font-bold text-gray-800">{editingSchedule?.id ? "แก้ไขนัดหมายโทรติดตาม" : "เพิ่มนัดหมายโทรติดตาม"}</h3>
            </div>
            <form onSubmit={handleSaveSchedule} className="p-6 space-y-5">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">วันที่นัดหมาย <span className="text-red-500">*</span></label>
                <DatePicker
                  selected={parseDateValue(editingSchedule?.scheduledDate)}
                  onChange={(date) => {
                    setScheduleFormError(false);
                    setEditingSchedule((prev) => ({ ...prev, scheduledDate: date ? toLocalDateString(date) : "" }));
                  }}
                  className={scheduleFormError && !editingSchedule?.scheduledDate ? "!border-red-500 !bg-red-50 !ring-red-200" : ""}
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">หมายเหตุ</label>
                <textarea
                  value={editingSchedule?.notes || ""}
                  onChange={(e) => setEditingSchedule((prev) => ({ ...prev, notes: e.target.value }))}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500/20 focus:border-orange-400"
                  rows={3}
                  placeholder="รายละเอียดนัดหมาย"
                />
              </div>

              {editingSchedule?.id && (
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">สถานะ</label>
                  <div className="flex gap-4">
                    {["pending", "cancelled"].map((s) => (
                      <label key={s} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          name="status"
                          checked={(editingSchedule?.status || "pending") === s}
                          onChange={() => setEditingSchedule((prev) => ({ ...prev, status: s as any }))}
                          className="accent-orange-500"
                        />
                        <span className="text-sm text-gray-700">
                          {s === "pending" ? "รอดำเนินการ" : "ยกเลิก"}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
                <button type="button" onClick={closeScheduleForm} className="px-5 py-2.5 text-sm font-semibold text-gray-700 bg-white border border-gray-300 rounded-xl hover:bg-gray-50 transition-all">ยกเลิก</button>
                <button type="submit" disabled={isSaving} className="px-5 py-2.5 bg-orange-500 text-white font-semibold rounded-xl hover:bg-orange-600 transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed text-sm">
                  {isSaving ? "กำลังบันทึก..." : "บันทึกข้อมูล"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Complete Schedule Modal ───────────────────────────────────────── */}
      {completingScheduleId && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[160] flex items-center justify-center p-4 animate-fade-in" onClick={() => setCompletingScheduleId(null)}>
          <div ref={completeFormRef} role="dialog" aria-modal="true" aria-labelledby="call-complete-form-title" className="bg-white rounded-2xl shadow-2xl w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="p-6 border-b border-gray-100">
              <h3 id="call-complete-form-title" className="text-xl font-bold text-gray-800">✅ บันทึกผลการโทรติดตาม</h3>
            </div>
            <form onSubmit={handleComplete} className="p-6 space-y-5">
              <div>
                <label htmlFor="call-complete-action-date" className="block text-sm font-semibold text-gray-700 mb-1.5">วันที่ดำเนินการ <span className="text-red-500">*</span></label>
                <DatePicker
                  id="call-complete-action-date"
                  selected={parseDateValue(completeForm.actionDate)}
                  onChange={(date) => {
                    setCompleteDateError(false);
                    setCompleteForm((prev) => ({ ...prev, actionDate: date ? toLocalDateString(date) : "" }));
                  }}
                  className={completeDateError && !completeForm.actionDate ? "!border-red-500 !bg-red-50 !ring-red-200" : ""}
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">เลขที่ใบแจ้ง / อ้างอิง</label>
                <input
                  type="text"
                  value={completeForm.serviceReportNumber}
                  onChange={(e) => setCompleteForm((prev) => ({ ...prev, serviceReportNumber: e.target.value }))}
                  className="w-full px-4 py-2.5 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-400 font-mono"
                  placeholder="ถ้ามี"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">รายละเอียดผลการโทรติดตาม</label>
                <textarea
                  value={completeForm.resultDetails}
                  onChange={(e) => setCompleteForm((prev) => ({ ...prev, resultDetails: e.target.value }))}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-green-500/20 focus:border-green-400"
                  rows={3}
                  placeholder="บันทึกสิ่งที่คุยกับลูกค้า..."
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">ความเห็นจากลูกค้า</label>
                <textarea
                  value={completeForm.customerFeedback}
                  onChange={(e) => setCompleteForm((prev) => ({ ...prev, customerFeedback: e.target.value }))}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 bg-blue-50/30"
                  rows={2}
                  placeholder="ความเห็นลูกค้า (ถ้ามี)"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
                <button type="button" onClick={() => setCompletingScheduleId(null)} className="px-5 py-2.5 text-sm font-semibold text-gray-700 bg-white border border-gray-300 rounded-xl hover:bg-gray-50 transition-all">ยกเลิก</button>
                <button type="submit" disabled={isSaving} className="px-5 py-2.5 bg-green-600 text-white font-semibold rounded-xl hover:bg-green-700 transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed text-sm">
                  {isSaving ? "กำลังบันทึก..." : "บันทึกผลงาน"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Delete Confirm (pending) ─────────────────────────────────────── */}
      {deleteScheduleConfirm && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[160] flex items-center justify-center p-4" onClick={() => setDeleteScheduleConfirm(null)}>
          <div ref={deleteConfirmRef} role="alertdialog" aria-modal="true" aria-labelledby="call-delete-title" className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 text-center" onClick={(e) => e.stopPropagation()}>
            <div className="text-5xl mb-4">🗑️</div>
            <h3 id="call-delete-title" className="text-lg font-bold text-gray-800 mb-2">ลบนัดหมายนี้?</h3>
            <p className="text-gray-500 text-sm mb-6">{formatDisplayDate(deleteScheduleConfirm.scheduledDate)}</p>
            <div className="flex gap-3 justify-center">
              <button onClick={() => setDeleteScheduleConfirm(null)} className="px-5 py-2.5 border border-gray-200 text-gray-600 font-semibold rounded-xl hover:bg-gray-50 transition-all">ยกเลิก</button>
              <button onClick={executeDeleteSchedule} className="px-5 py-2.5 bg-red-600 text-white font-semibold rounded-xl hover:bg-red-700 transition-all">ลบ</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Delete Completed Schedule with OTP ──────────────────────────── */}
      {deleteCompletedSchedule && (
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[170] flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => {
            if (!isSaving) setDeleteCompletedSchedule(null);
          }}
        >
          <div
            ref={deleteCompletedRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="call-delete-completed-title"
            className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-5xl mb-4">🗑️</div>
            <h3 id="call-delete-completed-title" className="text-lg font-bold text-gray-800 mb-2">ลบนัดหมายที่เสร็จแล้วนี้?</h3>
            <p className="text-gray-500 text-sm mb-6">
              นัดหมายวันที่ {formatDisplayDate(deleteCompletedSchedule.scheduledDate)} ดำเนินการเสร็จแล้ว
            </p>
            <div className="flex gap-3 justify-center">
              <button
                type="button"
                onClick={() => setDeleteCompletedSchedule(null)}
                className="px-5 py-2.5 border border-gray-200 text-gray-600 font-semibold rounded-xl hover:bg-gray-50 transition-all"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={executeDeleteCompletedSchedule}
                disabled={isSaving}
                className="px-5 py-2.5 bg-red-600 text-white font-semibold rounded-xl hover:bg-red-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSaving ? "กำลังลบ..." : "ลบ"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
