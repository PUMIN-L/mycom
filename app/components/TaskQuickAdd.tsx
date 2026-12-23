"use client";

/**
 * TaskQuickAdd — the one-line "add a task" form at the top of /crm/tasks.
 *
 * Type, press Enter: the task is saved under the chosen topic and the line
 * empties, ready for the next one. The full create window (due date, detail,
 * links) is still one click away — this is only for the quick note.
 *
 * WHICH TOPIC: the topic of the chip the board has open, when that is a real
 * active topic; otherwise the first active topic. The picker follows the chip
 * whenever the chip changes to a real topic, and the admin can still choose
 * another one by hand.
 *
 * IT OWNS the text, the picked topic and the save. It leaves everything else to
 * the board (`onAdded`): reloading the list, putting the open chip and the
 * search box right so the new task shows, and the bell count.
 */

import { useId, useRef, useState, type FormEvent } from "react";
import { PRIMARY_BUTTON } from "../crm/alerts/alertStyles";
import type { TaskTopic } from "../lib/types";
import SearchableDropdown from "./SearchableDropdown";

/** The same cut-off as the create window (`TaskFormModal`) and the store. */
const MAX_TITLE = 255;

const DEFAULT_PLACEHOLDER = "พิมพ์งานใหม่ แล้วกด Enter";
const NO_TOPIC_PLACEHOLDER = "ยังไม่มีหัวข้อ — เพิ่มหัวข้อที่ “จัดการหัวข้อ” ก่อน";

export interface TaskQuickAddProps {
  /** Every topic, hidden ones included; only the active ones are offered. */
  topics: TaskTopic[];
  topicsLoading: boolean;
  topicsError: string | null;
  /** The real, active topic the board's chip has open, else null. */
  chipTopicId: number | null;
  /** Shows a toast (the page's own, or the board's). */
  notify: (message: string, type: "success" | "error") => void;
  /** Called on a 401 so the page can send the admin to the login page. */
  onUnauthorized?: () => void;
  /** Called once the task is saved. */
  onAdded: (added: { topicId: number; title: string }) => void;
  className?: string;
}

export default function TaskQuickAdd({
  topics,
  topicsLoading,
  topicsError,
  chipTopicId,
  notify,
  onUnauthorized,
  onAdded,
  className = "",
}: TaskQuickAddProps) {
  const pickerId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [isAdding, setIsAdding] = useState(false);

  // The topic the admin chose by hand ("" = not chosen). It follows the board's
  // chip whenever the chip moves to a real topic; this is the "adjust state
  // while rendering" pattern, so there is no frame with the old topic.
  const [picked, setPicked] = useState(chipTopicId !== null ? String(chipTopicId) : "");
  const [seenChipTopicId, setSeenChipTopicId] = useState(chipTopicId);
  if (chipTopicId !== seenChipTopicId) {
    setSeenChipTopicId(chipTopicId);
    if (chipTopicId !== null) setPicked(String(chipTopicId));
  }

  const options = topics
    .filter((topic) => topic.isActive !== false)
    .map((topic) => ({
      value: String(topic.id),
      label: [topic.icon, topic.name].filter(Boolean).join(" "),
    }));
  // A topic that was hidden (or is gone) since it was picked falls back to the first.
  const topicId = options.some((option) => option.value === picked) ? picked : (options[0]?.value ?? "");

  const noTopics = !topicsLoading && !topicsError && options.length === 0;
  const isReady = !topicsLoading && !topicsError && options.length > 0;
  const trimmed = title.trim();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isAdding || !isReady || !trimmed || !topicId) return;

    setIsAdding(true);
    try {
      const res = await fetch("/api/admin/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topicId: Number(topicId), title: trimmed }),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        notify("เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่", "error");
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        notify(data?.error || "เพิ่มงานไม่สำเร็จ", "error");
        return; // the text stays, so nothing typed is lost
      }
      // Empty the line only if nothing newer was typed while the save ran.
      setTitle((current) => (current.trim() === trimmed ? "" : current));
      notify(`เพิ่มงาน “${trimmed}” แล้ว`, "success");
      onAdded({ topicId: Number(topicId), title: trimmed });
      inputRef.current?.focus();
    } catch (err) {
      console.error(err);
      notify("เพิ่มงานไม่สำเร็จ", "error");
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <form aria-label="เพิ่มงานด่วน" onSubmit={submit} className={className}>
      {/* A disabled fieldset switches the input, the picker and the button off
          together (while the topics load, when they failed to load, or when
          there is no active topic). `min-w-0`: a fieldset would otherwise
          refuse to shrink below its content on a phone. */}
      <fieldset disabled={!isReady} className="flex flex-col sm:flex-row gap-2 min-w-0">
        <input
          ref={inputRef}
          type="text"
          aria-label="งานใหม่"
          placeholder={noTopics ? NO_TOPIC_PLACEHOLDER : DEFAULT_PLACEHOLDER}
          maxLength={MAX_TITLE}
          autoComplete="off"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          // text-base below sm: iOS Safari zooms the page into any field under 16px.
          className="flex-1 min-w-0 bg-white border border-gray-200 rounded-xl px-3 py-2 text-base sm:text-sm text-gray-900 shadow-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-orange-500 disabled:bg-gray-50 disabled:cursor-not-allowed"
        />
        <div className="flex gap-2">
          <label htmlFor={pickerId} className="sr-only">
            หัวข้อของงานใหม่
          </label>
          <SearchableDropdown
            id={pickerId}
            options={options}
            value={topicId}
            onChange={setPicked}
            searchable={false}
            placeholder="เลือกหัวข้อ"
            className="flex-1 min-w-0 sm:w-52 sm:flex-none"
            buttonClassName="rounded-xl py-2 disabled:cursor-not-allowed disabled:bg-gray-50"
          />
          <button
            type="submit"
            disabled={isAdding || !trimmed}
            className={`shrink-0 px-5 py-2 text-sm shadow-sm whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${PRIMARY_BUTTON}`}
          >
            เพิ่ม
          </button>
        </div>
      </fieldset>
    </form>
  );
}
