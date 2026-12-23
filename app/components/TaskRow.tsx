"use client";

/**
 * TaskRow — ONE task on the /crm/tasks board, drawn as a thin row.
 *
 * It replaced the tall card in a grid: a day's list is now a column of rows the
 * eye can run down, grouped under headings by `TaskBoardSection`. Left to right:
 * the round tick box, the text (title + overdue/today marker, then one small
 * line of topic · date · days left, then the detail cut to ONE line, then the
 * link chips), and the edit / delete buttons.
 *
 * It owns no state and does no fetching: the board passes the task and says
 * what each button does. Colours are calm — the topic is a small dot, never a
 * tint, and red is kept for "late" (the alerts page's rule).
 */

import Link from "next/link";
import { SECONDARY_BUTTON } from "../crm/alerts/alertStyles";
import { formatDisplayDateTime } from "../lib/dateFormat";
import type { CrmTask, TaskTopic } from "../lib/types";
import {
  DELETED_TARGET_LABEL,
  NO_DUE_DATE_LABEL,
  dueMarkerOf,
  resolveTaskLinks,
  resolveTaskTopic,
  type LinkTargetIndex,
} from "../lib/taskBoard";
import { DELETE_ICON, EDIT_ICON, dotOf } from "./taskBoardStyles";

export interface TaskRowProps {
  task: CrmTask;
  /** Every topic, hidden ones included (see TaskBoardSection). */
  topics: TaskTopic[];
  /** Today's Asia/Bangkok calendar day — the one the bell counts by. */
  today: string;
  linkTargetIndex?: LinkTargetIndex | null;
  /** True while this task's status is being saved: the tick box waits. */
  isBusy: boolean;
  /** The tick box: closes a pending task, reopens a done one. */
  onToggle: (task: CrmTask) => void;
  onEdit: (task: CrmTask) => void;
  onDelete: (task: CrmTask) => void;
  /** Open a "customer" chip IN PLACE; when omitted the chip is a plain link. */
  onOpenCustomer?: (customerId: string) => void;
  /** The equipment twin of `onOpenCustomer`. */
  onOpenEquipment?: (equipmentId: string) => void;
}

const CHIP_CLASS =
  "inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-white text-gray-700 border border-gray-200 hover:border-gray-400 hover:bg-gray-50 transition-colors";

export default function TaskRow({
  task,
  topics,
  today,
  linkTargetIndex = null,
  isBusy,
  onToggle,
  onEdit,
  onDelete,
  onOpenCustomer,
  onOpenEquipment,
}: TaskRowProps) {
  const topic = resolveTaskTopic(task, topics);
  const marker = dueMarkerOf(task.dueDate, today);
  const links = resolveTaskLinks(task.links, linkTargetIndex);
  const isDone = task.status === "done";
  // Red is for "late" only — the alerts page's rule.
  const isLate = !isDone && marker.tone === "overdue";
  const editLabel = topic.isKnown ? "แก้ไขงาน" : "แก้ไขงาน / ย้ายไปหัวข้ออื่น";

  return (
    <li
      data-testid="task-row"
      className={`flex items-start gap-3 bg-white border rounded-xl px-3 py-2.5 shadow-sm hover:shadow-md transition-all ${
        isLate ? "border-red-200" : "border-gray-100"
      } ${isDone ? "opacity-75" : ""}`}
    >
      {/* The tick box. Its button is padded out to 40x40 (p-2 -m-2) around the
          24px circle so a finger can hit it. A pending task is closed here (an
          undo bar follows); a done task is reopened here. */}
      <button
        type="button"
        role="checkbox"
        aria-checked={isDone}
        aria-label={isDone ? `เปิดงานกลับมา: ${task.title}` : `ติ๊กว่าเสร็จ: ${task.title}`}
        disabled={isBusy}
        onClick={() => onToggle(task)}
        className="group shrink-0 p-2 -m-2 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-60"
      >
        <span
          aria-hidden
          className={`flex items-center justify-center w-6 h-6 rounded-full border-2 transition-colors ${
            isDone
              ? "bg-emerald-500 border-emerald-500 text-white"
              : "border-gray-300 bg-white hover:border-emerald-500 group-hover:border-emerald-500"
          }`}
        >
          {isDone && <span className="text-sm font-bold leading-none">✓</span>}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        {/* Line 1: the title, and beside it (wrapping) the overdue / due-today
            marker. */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h4
            className={`font-semibold leading-snug break-words ${
              isDone ? "line-through text-gray-500" : "text-gray-900"
            }`}
          >
            {task.title}
          </h4>
          {!isDone && marker.isUrgent && (
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold ${
                marker.tone === "overdue" ? "bg-red-50 text-red-700" : "bg-amber-100 text-amber-800"
              }`}
            >
              {marker.tone === "overdue" ? "⏰" : "📌"} {marker.label}
            </span>
          )}
        </div>

        {/* Line 2: topic · due date · days left (or when it was closed). The due
            date always says something — never a blank or Invalid Date. */}
        <div className="mt-0.5 text-xs text-gray-500 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className={`w-2 h-2 rounded-full shrink-0 ${dotOf(topic.color)}`} />
            <span aria-hidden>{topic.icon}</span>
            {topic.name}
            {!topic.isActive && topic.isKnown && (
              <span className="font-semibold opacity-70">(ซ่อนอยู่)</span>
            )}
          </span>
          <span className="font-semibold">
            📅{" "}
            <span
              className={
                !isDone && marker.tone === "overdue"
                  ? "text-red-600"
                  : !isDone && marker.tone === "today"
                    ? "text-amber-700"
                    : "text-gray-700"
              }
            >
              {marker.dateLabel}
            </span>
          </span>
          {marker.dateLabel !== NO_DUE_DATE_LABEL && !isDone && marker.tone === "future" && (
            <span className="text-gray-400 font-medium">· {marker.label}</span>
          )}
          {isDone && task.completedAt && (
            <span className="font-semibold text-green-700">
              ✅ ปิดงานเมื่อ {formatDisplayDateTime(task.completedAt)}
            </span>
          )}
        </div>

        {/* Line 3: the detail, cut to one line. */}
        {task.detail && <p className="mt-1 text-sm text-gray-600 line-clamp-1">{task.detail}</p>}

        {/* Line 4: link chips */}
        {links.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {links.map((link) => {
              const key = `${link.targetType}-${link.targetId}`;
              const chipBody = (
                <>
                  <span aria-hidden>{link.icon}</span>
                  {link.label}
                </>
              );

              if (link.isDead || !link.href) {
                return (
                  <span
                    key={key}
                    title={`${link.typeLabel} นี้ถูกลบไปแล้ว`}
                    aria-disabled="true"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-white/60 text-gray-400 border border-gray-200 line-through decoration-gray-300 cursor-not-allowed"
                  >
                    <span aria-hidden>{link.icon}</span>
                    {link.label} ({DELETED_TARGET_LABEL})
                  </span>
                );
              }

              // "customer"/"equipment" open the shared details modal IN PLACE
              // instead of navigating there (spec: open-task-chip-targets-in-place)
              // — but ONLY when the host actually gave us a way to do that. No
              // handler ⇒ fall through to the old `<Link href>`, never a button
              // that silently does nothing.
              if (link.targetType === "customer" && onOpenCustomer) {
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onOpenCustomer(link.targetId)}
                    title={`เปิด${link.typeLabel}: ${link.label}`}
                    className={CHIP_CLASS}
                  >
                    {chipBody}
                  </button>
                );
              }
              if (link.targetType === "equipment" && onOpenEquipment) {
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onOpenEquipment(link.targetId)}
                    title={`เปิด${link.typeLabel}: ${link.label}`}
                    className={CHIP_CLASS}
                  >
                    {chipBody}
                  </button>
                );
              }

              return (
                <Link
                  key={key}
                  href={link.href}
                  title={`เปิด${link.typeLabel}: ${link.label}`}
                  className={CHIP_CLASS}
                >
                  {chipBody}
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit and delete — small, on the right. Note there is deliberately NO
          snooze button here. */}
      <div className="shrink-0 flex gap-1.5">
        <button
          type="button"
          onClick={() => onEdit(task)}
          className={`px-2.5 py-1.5 text-xs transition-colors ${SECONDARY_BUTTON}`}
          title={editLabel}
          aria-label={editLabel}
        >
          {topic.isKnown ? EDIT_ICON : `${EDIT_ICON} ย้ายหัวข้อ`}
        </button>
        <button
          type="button"
          onClick={() => onDelete(task)}
          className={`px-2.5 py-1.5 text-xs transition-colors ${SECONDARY_BUTTON}`}
          title="ลบงาน"
          aria-label="ลบงาน"
        >
          {DELETE_ICON}
        </button>
      </div>
    </li>
  );
}
