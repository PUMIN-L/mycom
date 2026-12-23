"use client";

/**
 * TaskBoardSection — the manual task board of the /crm/tasks page.
 *
 * WHAT IT IS: a list of notes the ADMIN wrote for themselves ("โทรหาเจ้านี้",
 * "ทำใบเสนอราคาให้เจ้านั้น"). It is NOT an alert: it is never part of the
 * alert tab strip, its cards never carry a "เลื่อนแจ้งเตือน" button, and it
 * never writes to `alert_snoozes`. The page it sits on (`/crm/tasks`, which owns
 * the title and its one sentence) says everything is written by hand, so the
 * board adds no "บันทึกเอง" stamp, no frame and no title of its own: its cards
 * sit on the page's gray like the /crm/alerts rows do. Colours are calm — the
 * topic is told by a small dot, never by tinting the card — and red is kept for
 * "late" (the alerts page's rule).
 *
 * WHAT IT OWNS: loading `/api/admin/tasks`, its own loading / empty / error
 * states, the topic filter chips, the search box, the ที่ต้องทำ ⇄ เสร็จแล้ว
 * toggle, and the tick / reopen / delete actions. A failure here is contained:
 * the page keeps working, and the section shows a Thai message with a retry
 * button for ITSELF only. It never renders a count of 0 for a list that failed
 * to load — 0 always means "there is nothing".
 *
 * HOW THE LIST IS LAID OUT: the pending view is split under headings by due
 * date — เลยกำหนด / วันนี้ / ภายใน 7 วัน / ภายหลัง / ไม่มีกำหนด, each with the
 * number of rows in it — and a heading with nothing under it is left out. A
 * task is one thin row (`TaskRow`), not a card in a grid. The เสร็จแล้ว view is
 * ONE flat list, newest closed first. Above the list: the quick-add line
 * (`TaskQuickAdd`, pending view only) and the search box. The search narrows
 * what is SHOWN (after the chip), so the chips keep counting all the tasks.
 * Below `sm` the chips are one row that scrolls sideways.
 *
 * THE TICK BOX AND THE UNDO BAR: a row has a round tick box in front of its
 * title, not a "เสร็จแล้ว" button (that was louder than the task). Ticking a
 * PENDING task closes it and shows an undo bar — "ปิดงาน “…” แล้ว  ยกเลิก" —
 * for 6 seconds instead of a toast; only the latest tick is offered, and the
 * timer is cleared on unmount. "ยกเลิก" reopens the task (with the usual
 * "เปิดงานกลับมาแล้ว" toast). Ticking the box of a DONE task reopens it
 * straight away, with no undo bar. A failed save shows the error toast and no
 * bar. The bar is fixed to the screen and floats above the site-wide bell and
 * above the corner toast, so neither can cover its ยกเลิก.
 *
 * WHAT IT DOES NOT OWN (passed in by the parent page):
 *   - the create/edit modal → `onCreateTask` / `onEditTask`
 *   - the topic manager modal → `onManageTopics`
 *   - the topic list itself → `topics` (pass EVERY topic, hidden ones
 *     included, i.e. `listTopics(true)` / `?includeHidden=1`; the chips filter
 *     out the inactive ones themselves but still need to name a hidden topic
 *     that holds work)
 *   - the liveness of link targets → `linkTargetIndex` (see LinkTargetIndex in
 *     app/lib/taskBoard.ts: a target type that is ABSENT means "not checked",
 *     so its chips stay clickable — only a type that was looked up and missed
 *     marks a chip "ถูกลบแล้ว")
 *
 * WIRING NOTES
 *   - After the create/edit modal saves, hand the saved task back as
 *     `revealTask`. The board reloads, switches to the view/filter that
 *     actually shows it, and says which topic it landed under — saving must
 *     never look like nothing happened (task 11.14).
 *   - While a real topic chip is selected, the board PUBLISHES that topic id
 *     (see `getBoardCreateTopicId` below) and every create button here says
 *     which topic it will file into. `TaskFormModal` reads it as the default
 *     topic for a NEW task only. Item 9.
 *   - Bump `refreshKey` to force a reload after anything else changes tasks
 *     or topics.
 *   - `onTasksChanged` fires after every complete / reopen / delete so the
 *     page can refresh the bell count (`dueTaskCount`) alongside.
 *
 * Spec: openspec/changes/add-crm-task-board — tasks 11.4-11.15, 13.1-13.4.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Toast, { useToastMessage } from "./Toast";
import ConfirmDialog from "./ConfirmDialog";
import TaskRow from "./TaskRow";
import TaskQuickAdd from "./TaskQuickAdd";
import { GROUP_DOT, EDIT_ICON, dotOf } from "./taskBoardStyles";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "../crm/alerts/alertStyles";
import { bangkokDateString } from "../lib/dateFormat";
import type { CrmTask, TaskStatus, TaskTopic } from "../lib/types";
import {
  ALL_CHIP_KEY,
  TASK_GROUP_LABEL,
  buildTopicChips,
  chipKeyForTask,
  countDueTasks,
  filterTasksByChip,
  groupTasks,
  matchesTaskSearch,
  resolveTaskTopic,
  sortTasksByCompletion,
  sortTasksForBoard,
  topicChipKey,
  type LinkTargetIndex,
  type TopicChip,
} from "../lib/taskBoard";

export interface TaskBoardSectionProps {
  /** Every topic, hidden ones included. Owned by the parent so the topic
   * manager modal can mutate it without this component refetching. */
  topics: TaskTopic[];
  /** True while the parent is loading topics (chips render as a placeholder). */
  topicsLoading?: boolean;
  /** Thai message when the parent's topic load failed. The task list still
   * renders — the two failures are independent. */
  topicsError?: string | null;
  /** Retry for the topic load only. Shown next to `topicsError`. */
  onRetryTopics?: () => void;
  /** Opens the create modal (another component). */
  onCreateTask: () => void;
  /** Opens the edit modal for one task — also the "ย้ายหัวข้อ" path for a task
   * whose topic row is gone. */
  onEditTask: (task: CrmTask) => void;
  /** Opens the topic manager modal. The button is hidden when not provided. */
  onManageTopics?: () => void;
  /** Change this to force a reload of the task list. */
  refreshKey?: number | string;
  /** The task the admin just saved — reveals it (view + filter + a notice). */
  revealTask?: CrmTask | null;
  /** Use the page's toast instead of this section's own. */
  onToast?: (message: string, type: "success" | "error") => void;
  /** Fired after a complete / reopen / delete so the page can refresh the bell. */
  onTasksChanged?: () => void;
  /** Called on a 401 so the page can send the admin to the login page. */
  onUnauthorized?: () => void;
  /** targetId → current label, per target type. See LinkTargetIndex. */
  linkTargetIndex?: LinkTargetIndex | null;
  /** Open a "customer" chip's target IN PLACE instead of navigating there
   *  (spec: open-task-chip-targets-in-place). When omitted, the chip falls
   *  back to its old `<Link href>` navigation — never a button that does
   *  nothing. `quotation`/`document` chips are unaffected either way. */
  onOpenCustomer?: (customerId: string) => void;
  /** The equipment twin of `onOpenCustomer`. */
  onOpenEquipment?: (equipmentId: string) => void;
}

/** How long the undo bar stays after a tick. */
const UNDO_BAR_MS = 6000;

// Icons that need the colour selector (U+FE0F) are written as escapes, so no
// invisible character sits in the source. (The pencil and the wastebasket live
// in taskBoardStyles.ts, next to the topic dot, because a row uses them too.)
const TAG_ICON = "\u{1F3F7}\uFE0F"; // label
const WARN_ICON = "\u26A0\uFE0F"; // warning sign
const NOTE_ICON = "\u{1F5D2}\uFE0F"; // spiral notepad

// ── "create into the topic I am looking at" bridge (item 9a) ─────────────────
// The board owns the topic filter, but the create MODAL is owned by the page,
// which opens it through `onCreateTask()` — a callback that takes no arguments.
// Rather than make every host re-wire a prop to get the obvious behaviour, the
// board publishes the topic its filter currently has open and `TaskFormModal`
// reads it as the DEFAULT topic for a NEW task.
//
// Deliberate limits, so this cannot surprise anyone:
//   • only a REAL, active topic chip is published — "ทั้งหมด", "ไม่ระบุหัวข้อ"
//     and a hidden topic all publish null (a hidden topic is not in the form's
//     dropdown, so pre-selecting it would leave the field looking blank but
//     filled);
//   • the value tracks the live filter and is cleared when the board unmounts,
//     so it can never go stale;
//   • an explicit `defaultTopicId` prop on the form still wins, and EDIT mode
//     ignores it entirely — a task keeps its own topic.
let boardCreateTopicId: number | null = null;

/** The topic a new task should default to: the topic the board's filter has
 * open, or null when it is on "ทั้งหมด" (or no board is mounted). */
export function getBoardCreateTopicId(): number | null {
  return boardCreateTopicId;
}

/** Publish (or, with null, clear) that topic. Exported for the board's own
 * effect and for tests that need a clean slate. */
export function setBoardCreateTopicId(topicId: number | null): void {
  // `Number(null)` is 0, which would publish a topic id nothing can match — so
  // null/undefined is checked before the numeric coercion, never after.
  boardCreateTopicId =
    topicId === null || topicId === undefined || !Number.isFinite(Number(topicId))
      ? null
      : Number(topicId);
}

export default function TaskBoardSection({
  topics,
  topicsLoading = false,
  topicsError = null,
  onRetryTopics,
  onCreateTask,
  onEditTask,
  onManageTopics,
  refreshKey,
  revealTask = null,
  onToast,
  onTasksChanged,
  onUnauthorized,
  linkTargetIndex = null,
  onOpenCustomer,
  onOpenEquipment,
}: TaskBoardSectionProps) {
  const [tasks, setTasks] = useState<CrmTask[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // Thai, user-facing. While it is set, `tasks` stays null and NO count is
  // rendered for this section — a 0 here would be a lie (task 11.16).
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [view, setViewState] = useState<TaskStatus>("pending");
  const [chipKey, setChipKeyState] = useState<string>(ALL_CHIP_KEY);
  // Today's Asia/Bangkok calendar day — the SAME day the bell counts by (D6),
  // never the browser's own timezone. Held in state and refreshed on every
  // load so a tab left open overnight cannot keep calling yesterday "today".
  const [today, setToday] = useState<string>(() => bangkokDateString(new Date()));

  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CrmTask | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // What the search box holds. It lives here, not in the box, so it survives a
  // switch between ที่ต้องทำ and เสร็จแล้ว (and a reload of the list).
  const [search, setSearch] = useState("");
  const chipStripRef = useRef<HTMLDivElement>(null);

  // The undo bar after a tick (see the header comment). `undoTask` is the
  // latest task ticked; ONE timer is behind it — restarted by every new tick,
  // stopped by "ยกเลิก" and on unmount, so an old timer can never hide a newer
  // bar early or fire on an unmounted board.
  const [undoTask, setUndoTask] = useState<CrmTask | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Only used when the parent did not pass `onToast`.
  const { toast: localToast, show: showLocalToast, close: closeLocalToast } = useToastMessage();

  const notify = useCallback(
    (message: string, type: "success" | "error") => {
      if (onToast) {
        onToast(message, type);
        return;
      }
      showLocalToast(message, type);
    },
    [onToast, showLocalToast]
  );

  const reload = useCallback(() => setReloadToken((token) => token + 1), []);

  const stopUndoTimer = useCallback(() => {
    if (undoTimer.current !== null) {
      clearTimeout(undoTimer.current);
      undoTimer.current = null;
    }
  }, []);
  useEffect(() => stopUndoTimer, [stopUndoTimer]);

  const showUndoBar = useCallback(
    (task: CrmTask) => {
      stopUndoTimer();
      setUndoTask(task);
      undoTimer.current = setTimeout(() => {
        undoTimer.current = null;
        setUndoTask(null);
      }, UNDO_BAR_MS);
    },
    [stopUndoTimer]
  );

  const hideUndoBar = useCallback(() => {
    stopUndoTimer();
    setUndoTask(null);
  }, [stopUndoTimer]);

  // Switching view or filter makes a "saved over there" notice stale, so the
  // two always move together.
  const setView = useCallback((next: TaskStatus) => {
    setViewState(next);
    setSavedNotice(null);
  }, []);
  const setChipKey = useCallback((next: string) => {
    setChipKeyState(next);
    setSavedNotice(null);
  }, []);

  // ── Load ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      try {
        const res = await fetch(`/api/admin/tasks?status=${view}`);
        if (res.status === 401) {
          onUnauthorized?.();
          if (!cancelled) {
            setTasks(null);
            setLoadError("เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่");
          }
          return;
        }
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data?.error || "โหลดรายการงานไม่สำเร็จ");
        }
        const data = await res.json();
        if (cancelled) return;
        setTasks(Array.isArray(data) ? (data as CrmTask[]) : []);
        setToday(bangkokDateString(new Date()));
        setLoadError(null);
      } catch (err) {
        if (cancelled) return;
        console.error(err);
        // Keep `tasks` null so nothing renders a count for a failed load.
        setTasks(null);
        setLoadError(err instanceof Error ? err.message : "โหลดรายการงานไม่สำเร็จ");
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [view, reloadToken, refreshKey, onUnauthorized]);

  // ── Reveal a freshly saved task (task 11.14) ───────────────────────────────
  // A save into a topic the open filter hides would otherwise look like the
  // button did nothing. `revealTask` is a fresh object per save, so its
  // identity is the trigger; the ref makes the same save fire exactly once.
  const revealedRef = useRef<CrmTask | null>(null);
  useEffect(() => {
    if (!revealTask || revealedRef.current === revealTask) return;
    revealedRef.current = revealTask;

    const topic = resolveTaskTopic(revealTask, topics);
    const targetChip = chipKeyForTask(revealTask, topics);

    setViewState(revealTask.status === "done" ? "done" : "pending");
    // Only move the filter when the open one would hide the task — "ทั้งหมด"
    // and the task's own topic both already show it.
    setChipKeyState((current) =>
      current === ALL_CHIP_KEY || current === targetChip ? current : targetChip
    );
    // The same goes for the search box: words the saved task does not match
    // would hide it, and a save must never look like nothing happened.
    setSearch((current) =>
      matchesTaskSearch(revealTask, current, topics, linkTargetIndex) ? current : ""
    );
    setSavedNotice(`บันทึก “${revealTask.title}” ไว้ใต้หัวข้อ “${topic.name}” แล้ว`);
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealTask]);

  // ── Derived data ───────────────────────────────────────────────────────────
  const orderedTasks = useMemo(() => {
    if (!tasks) return [];
    return view === "done" ? sortTasksByCompletion(tasks) : sortTasksForBoard(tasks, today);
  }, [tasks, view, today]);

  const chips: TopicChip[] = useMemo(
    () => (tasks ? buildTopicChips(orderedTasks, topics) : []),
    [tasks, orderedTasks, topics]
  );

  // A chip that disappears (its topic was deleted, or its last task moved on)
  // must not strand the board on a filter that no longer exists — so the
  // SELECTION is resolved during render rather than corrected afterwards by an
  // effect, which would flash one empty frame first.
  const activeChipKey =
    chips.length === 0 || chips.some((chip) => chip.key === chipKey) ? chipKey : ALL_CHIP_KEY;

  const visibleTasks = useMemo(
    () => filterTasksByChip(orderedTasks, activeChipKey, topics),
    [orderedTasks, activeChipKey, topics]
  );

  // The search narrows what the open chip shows. It comes AFTER the chip, so the
  // chips keep counting every task while the rows shrink.
  const searchedTasks = useMemo(
    () => visibleTasks.filter((task) => matchesTaskSearch(task, search, topics, linkTargetIndex)),
    [visibleTasks, search, topics, linkTargetIndex]
  );

  // The pending list under its dated headings (the done view stays flat).
  const taskGroups = useMemo(() => groupTasks(searchedTasks, today), [searchedTasks, today]);

  const dueCount = useMemo(
    () => (tasks && view === "pending" ? countDueTasks(tasks, today) : null),
    [tasks, view, today]
  );

  // Named so an empty result can say WHICH topic is being filtered — "nothing
  // here" and "nothing on the whole board" must not look identical.
  const activeChip = chips.find((chip) => chip.key === activeChipKey) ?? null;
  const isFiltered = activeChipKey !== ALL_CHIP_KEY && activeChip !== null;

  // ── "create into this topic" (item 9) ──────────────────────────────────────
  // Named so every create button can say WHICH topic it will file into, and so
  // the form can pre-select it. Only an active topic chip qualifies: "ทั้งหมด"
  // has no topic, "ไม่ระบุหัวข้อ" is the absence of one, and a hidden topic is
  // not offered by the form's dropdown.
  const createTopic = useMemo(
    () =>
      activeChip && activeChip.kind === "topic" && activeChip.topicId !== null
        ? { id: activeChip.topicId, name: activeChip.label }
        : null,
    [activeChip]
  );

  // Keep the published value in step with what is actually on screen, and clear
  // it on unmount so a create opened from anywhere else cannot inherit a filter
  // that is no longer there.
  useEffect(() => {
    setBoardCreateTopicId(createTopic?.id ?? null);
    return () => setBoardCreateTopicId(null);
  }, [createTopic]);

  // On a phone the chip strip is wider than the screen and scrolls sideways, so
  // a chip picked at the far end must be brought into view (`nearest` moves it
  // only as far as needed, on both axes). It only runs when the pick CHANGES —
  // never on the strip's first appearance, which would nudge the whole page for
  // a chip nobody has touched. jsdom has no scrollIntoView, hence the `?.`.
  const hasChips = chips.length > 0;
  const lastChipSeen = useRef<string | null>(null);
  useEffect(() => {
    const chip = chipStripRef.current?.querySelector<HTMLElement>("[data-active='true']");
    if (!chip) return;
    if (lastChipSeen.current !== null && lastChipSeen.current !== activeChipKey) {
      chip.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
    lastChipSeen.current = activeChipKey;
  }, [activeChipKey, hasChips]);

  /** Every create entry point goes through here: publish the topic first (the
   * click may beat the effect on the very first render), then hand over to the
   * page, which owns the modal. */
  const startCreate = useCallback(() => {
    setBoardCreateTopicId(createTopic?.id ?? null);
    onCreateTask();
  }, [createTopic, onCreateTask]);

  // ── Actions ────────────────────────────────────────────────────────────────
  const setStatus = async (task: CrmTask, status: TaskStatus) => {
    if (busyTaskId) return;
    setBusyTaskId(task.id);
    try {
      const res = await fetch(`/api/admin/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "อัปเดตงานไม่สำเร็จ");
      }
      if (status === "done") {
        // No toast: the undo bar is the confirmation, and it offers the way back.
        showUndoBar(task);
      } else {
        // A reopened task makes any bar that offered to reopen it pointless.
        if (undoTask?.id === task.id) hideUndoBar();
        notify("เปิดงานกลับมาแล้ว", "success");
      }
      reload(); // refresh THIS list only
      onTasksChanged?.();
    } catch (err) {
      console.error(err);
      notify(err instanceof Error ? err.message : "อัปเดตงานไม่สำเร็จ", "error");
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      const res = await fetch(`/api/admin/tasks/${deleteTarget.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "ลบงานไม่สำเร็จ");
      }
      if (undoTask?.id === deleteTarget.id) hideUndoBar();
      notify("ลบงานแล้ว", "success");
      setDeleteTarget(null);
      reload();
      onTasksChanged?.();
    } catch (err) {
      console.error(err);
      notify(err instanceof Error ? err.message : "ลบงานไม่สำเร็จ", "error");
    } finally {
      setIsDeleting(false);
    }
  };

  // "ยกเลิก" on the undo bar: the bar goes at once and the task is reopened.
  const handleUndo = () => {
    if (!undoTask) return;
    const task = undoTask;
    hideUndoBar();
    void setStatus(task, "pending");
  };

  // The tick box of a row: closes a pending task, reopens a done one.
  const toggleTask = (task: CrmTask) => setStatus(task, task.status === "done" ? "pending" : "done");

  // The quick-add line saved a task: make sure the admin can SEE it, then reload.
  // Functional updates, so a chip or a search changed while the save ran is
  // judged as it is now, not as it was when the admin pressed Enter.
  const handleQuickAdded = useCallback(
    ({ topicId, title }: { topicId: number; title: string }) => {
      // An open chip for another topic would hide the new task: back to ทั้งหมด.
      setChipKeyState((current) =>
        current === ALL_CHIP_KEY || current === topicChipKey(topicId) ? current : ALL_CHIP_KEY
      );
      // So would a search it does not match: clear the box.
      const added: CrmTask = {
        id: "",
        topicId,
        title,
        detail: null,
        dueDate: null,
        status: "pending",
        completedAt: null,
        createdAt: "",
        links: [],
      };
      setSearch((current) =>
        matchesTaskSearch(added, current, topics, linkTargetIndex) ? current : ""
      );
      reload();
      onTasksChanged?.();
    },
    [topics, linkTargetIndex, reload, onTasksChanged]
  );

  const renderRow = (task: CrmTask) => (
    <TaskRow
      key={task.id}
      task={task}
      topics={topics}
      today={today}
      linkTargetIndex={linkTargetIndex}
      isBusy={busyTaskId === task.id}
      onToggle={toggleTask}
      onEdit={onEditTask}
      onDelete={setDeleteTarget}
      onOpenCustomer={onOpenCustomer}
      onOpenEquipment={onOpenEquipment}
    />
  );

  // ── Render ─────────────────────────────────────────────────────────────────
  // The rows left after the chip AND the search ("0 งาน" is a true count here).
  const headerCount = tasks && !loadError ? searchedTasks.length : null;

  return (
    <section aria-label="กระดานงานที่บันทึกเอง">
      {/* ONE toolbar row (it wraps on a phone): the ที่ต้องทำ / เสร็จแล้ว toggle
          and the counts on the left, the two buttons on the right. The page
          above owns the title — the board does not say it again. */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          {/* ที่ต้องทำ / เสร็จแล้ว — closing a task moves it here, never away.
              Looks like the /crm/alerts tab strip. */}
          <div className="inline-flex bg-gray-100 rounded-2xl p-1">
            {(
              [
                { id: "pending" as TaskStatus, label: "ที่ต้องทำ" },
                { id: "done" as TaskStatus, label: "เสร็จแล้ว" },
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                onClick={() => setView(option.id)}
                aria-pressed={view === option.id}
                className={`px-3 sm:px-4 py-1.5 rounded-xl text-sm font-semibold transition-all ${
                  view === option.id
                    ? "bg-white text-[var(--brand-orange-text)] shadow-sm"
                    : "text-gray-600 hover:bg-gray-200/50"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          {headerCount !== null && (
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-white text-gray-700 border border-gray-200">
              {headerCount} งาน
            </span>
          )}
          {dueCount !== null && dueCount > 0 && (
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-red-100 text-red-700">
              ถึงกำหนดแล้ว {dueCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {onManageTopics && (
            // An icon alone below `sm` (the words stay for a screen reader), so
            // the two buttons and the counts fit two rows on a 390px phone.
            <button
              onClick={onManageTopics}
              aria-label="จัดการหัวข้อ"
              className={`px-3 sm:px-4 py-2 transition-colors text-sm shadow-sm whitespace-nowrap ${SECONDARY_BUTTON}`}
            >
              {TAG_ICON} <span className="sr-only sm:not-sr-only">จัดการหัวข้อ</span>
            </button>
          )}
          {/* Says the topic it will file into whenever one is filtered — the
              form pre-selects it, so a generic label would hide a real choice
              the admin is about to make (item 9). */}
          <button
            onClick={startCreate}
            title={
              createTopic ? `สร้างงานใหม่ในหัวข้อ “${createTopic.name}”` : "สร้างงานใหม่"
            }
            className={`inline-flex items-center gap-1.5 max-w-full px-4 py-2 transition-colors text-sm shadow-sm ${PRIMARY_BUTTON}`}
          >
            <span aria-hidden>{EDIT_ICON}</span>
            {createTopic ? (
              <>
                <span className="whitespace-nowrap">สร้างงานใน</span>
                <span className="truncate min-w-0 max-w-40">“{createTopic.name}”</span>
              </>
            ) : (
              <span className="whitespace-nowrap">สร้างงานใหม่</span>
            )}
          </button>
        </div>
      </div>

      {/* Quick add (pending view only) and the search box: one row on a computer,
          stacked on a phone. */}
      <div className="flex flex-col lg:flex-row gap-3 mb-4">
        {view === "pending" && (
          <TaskQuickAdd
            className="flex-1 min-w-0"
            topics={topics}
            topicsLoading={topicsLoading}
            topicsError={topicsError}
            chipTopicId={createTopic?.id ?? null}
            notify={notify}
            onUnauthorized={onUnauthorized}
            onAdded={handleQuickAdded}
          />
        )}
        <div className="relative lg:w-64">
          <span
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm"
          >
            🔍
          </span>
          <input
            type="search"
            aria-label="ค้นหางาน"
            placeholder="ค้นหางาน"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            // text-base below sm: iOS Safari zooms the page into any field under 16px.
            className="w-full bg-white border border-gray-200 rounded-xl pl-9 pr-3 py-2 text-base sm:text-sm text-gray-900 shadow-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-orange-500"
          />
        </div>
      </div>

      {/* Topic filter chips */}
      {topicsError ? (
        <div className="flex items-center gap-3 flex-wrap mb-4 text-sm bg-white border border-amber-200 rounded-xl px-4 py-3">
          <span className="text-gray-700 font-semibold">{WARN_ICON} {topicsError}</span>
          <span className="text-gray-500">ยังดูและปิดงานได้ตามปกติ</span>
          {onRetryTopics && (
            <button
              onClick={onRetryTopics}
              className="px-3 py-1.5 bg-gray-50 text-gray-700 text-xs font-semibold rounded-lg hover:bg-gray-100 transition-colors"
            >
              ลองโหลดหัวข้ออีกครั้ง
            </button>
          )}
        </div>
      ) : topicsLoading ? (
        <div className="mb-4 text-sm text-gray-500 font-medium">กำลังโหลดหัวข้อ...</div>
      ) : (
        chips.length > 0 && (
          // ONE row that scrolls sideways below `sm` — a soft fade on the right
          // edge (`max-sm:` mask-image, with `max-sm:pr-8` so the last chip
          // clears it at the end) says there is more; from `sm` it wraps.
          // Same recipe as the /crm/alerts tab strip.
          <div
            ref={chipStripRef}
            className="flex gap-2 mb-5 overflow-x-auto no-scrollbar max-sm:pr-8 max-sm:[mask-image:linear-gradient(to_right,black_calc(100%_-_2rem),transparent)] sm:flex-wrap sm:overflow-visible"
          >
            {chips.map((chip) => {
              const isOn = chip.key === activeChipKey;
              return (
                <button
                  key={chip.key}
                  data-active={isOn}
                  onClick={() => setChipKey(chip.key)}
                  aria-pressed={isOn}
                  title={
                    chip.kind === "hidden"
                      ? "หัวข้อนี้ถูกซ่อนอยู่ แต่ยังมีงานค้างอยู่"
                      : chip.kind === "unassigned"
                        ? "งานที่หาหัวข้อไม่เจอ"
                        : undefined
                  }
                  className={`flex items-center gap-2 shrink-0 whitespace-nowrap px-3.5 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
                    isOn
                      ? "bg-orange-50 border-orange-300 text-[var(--brand-orange-text)]"
                      : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
                  } ${chip.kind === "hidden" ? "border-dashed" : ""}`}
                >
                  <span aria-hidden className={`w-2 h-2 rounded-full shrink-0 ${dotOf(chip.color)}`} />
                  <span aria-hidden>{chip.icon}</span>
                  {chip.label}
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold ${
                      isOn ? "bg-orange-100 text-orange-700" : "bg-gray-100 text-gray-600"
                    }`}
                  >
                    {chip.count}
                  </span>
                </button>
              );
            })}
          </div>
        )
      )}

      {/* Create INTO the topic being viewed, while that topic already has work
          on it (item 9b). The empty state has a button of its own, so this one
          stays out of the way when there is nothing here — between them, every
          filtered topic is one click from another task. */}
      {createTopic && view === "pending" && !loadError && visibleTasks.length > 0 && (
        <div className="mb-4">
          <button
            onClick={startCreate}
            title={`สร้างงานใหม่ในหัวข้อ “${createTopic.name}”`}
            className="inline-flex items-center gap-1.5 max-w-full px-4 py-2 bg-white border border-dashed border-gray-300 text-gray-700 hover:bg-gray-50 font-semibold rounded-xl transition-colors text-sm"
          >
            <span aria-hidden>➕</span>
            <span className="whitespace-nowrap">สร้างงานในหัวข้อ</span>
            <span className="truncate min-w-0 max-w-56">“{createTopic.name}”</span>
          </button>
        </div>
      )}

      {/* "your new task went over there" notice (task 11.14) */}
      {savedNotice && (
        <div className="flex items-start justify-between gap-3 mb-4 bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm">
          <span className="text-gray-700 font-medium">✅ {savedNotice}</span>
          <button
            onClick={() => setSavedNotice(null)}
            className="text-gray-400 hover:text-gray-700 font-bold shrink-0"
            aria-label="ปิดข้อความ"
          >
            ✕
          </button>
        </div>
      )}

      {/* Body: loading → error → empty → nothing found → the rows */}
      {isLoading && !tasks ? (
        <div className="flex flex-col items-center justify-center py-14 text-gray-500">
          <div className="w-8 h-8 border-4 border-orange-200 border-t-[var(--brand-orange)] rounded-full animate-spin mb-3" />
          <p className="font-medium">กำลังโหลดรายการงาน...</p>
        </div>
      ) : loadError ? (
        // This section's OWN failure: no count, no cards, no fake empty state.
        <div className="bg-white rounded-2xl border border-red-200 p-8 text-center">
          <div className="text-3xl mb-2">{WARN_ICON}</div>
          <h3 className="font-bold text-gray-900 mb-1">โหลดรายการงานไม่สำเร็จ</h3>
          <p className="text-sm text-gray-600 mb-4">{loadError}</p>
          <button
            onClick={reload}
            className="px-4 py-2 bg-gray-900 text-white text-sm font-semibold rounded-xl hover:bg-gray-800 transition-colors"
          >
            ลองอีกครั้ง
          </button>
        </div>
      ) : visibleTasks.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 p-10 text-center">
          <div className="text-5xl mb-3">{isFiltered ? "🔍" : NOTE_ICON}</div>
          <h3 className="text-lg font-bold text-gray-800 mb-1">
            {isFiltered
              ? // Say the topic out loud: an empty FILTER must never be mistaken
                // for an empty board (the tasks are still there, just not here).
                view === "done"
                ? `ยังไม่มีงานที่เสร็จแล้วในหัวข้อ “${activeChip?.label}”`
                : `ไม่มีงานค้างในหัวข้อ “${activeChip?.label}”`
              : view === "done"
                ? "ยังไม่มีงานที่ทำเสร็จ"
                : "ยังไม่มีงานบนกระดาน"}
          </h3>
          <p className="text-sm text-gray-500 mb-5">
            {isFiltered
              ? "งานหัวข้ออื่นยังอยู่ครบ — การกรองเป็นแค่มุมมอง ไม่ได้ลบอะไรทิ้ง"
              : view === "done"
                ? "งานที่ติ๊กว่าเสร็จจะมาเก็บไว้ที่นี่ ไม่หายไปไหน"
                : "จดสิ่งที่ต้องทำเอง เช่น “โทรหาลูกค้า ก.” หรือ “ทำใบเสนอราคาให้ ข.” แล้วมันจะค้างอยู่จนกว่าคุณจะติ๊กว่าเสร็จ"}
          </p>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            {isFiltered && (
              <button
                onClick={() => setChipKey(ALL_CHIP_KEY)}
                className={`px-5 py-2.5 transition-colors text-sm shadow-sm ${SECONDARY_BUTTON}`}
              >
                ← ดูทั้งหมด
              </button>
            )}
            {view === "pending" && (
              <button
                onClick={startCreate}
                title={
                  createTopic ? `สร้างงานใหม่ในหัวข้อ “${createTopic.name}”` : "สร้างงานใหม่"
                }
                className={`inline-flex items-center gap-1.5 max-w-full px-5 py-2.5 transition-colors text-sm shadow-sm ${PRIMARY_BUTTON}`}
              >
                <span aria-hidden>{EDIT_ICON}</span>
                {createTopic ? (
                  <>
                    <span className="whitespace-nowrap">สร้างงานใน</span>
                    <span className="truncate min-w-0 max-w-56">“{createTopic.name}”</span>
                  </>
                ) : (
                  <span className="whitespace-nowrap">
                    {isFiltered ? "สร้างงานใหม่" : "สร้างงานแรก"}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      ) : searchedTasks.length === 0 ? (
        // The chip shows tasks, but the SEARCH hides every one of them.
        <div className="bg-white rounded-2xl border border-gray-100 p-10 text-center">
          <div className="text-5xl mb-3">🔍</div>
          <h3 className="text-lg font-bold text-gray-800 mb-4">
            ไม่พบงานที่ตรงกับ “{search.trim()}”
          </h3>
          <button
            type="button"
            onClick={() => setSearch("")}
            className={`px-5 py-2.5 transition-colors text-sm shadow-sm ${SECONDARY_BUTTON}`}
          >
            ล้างคำค้นหา
          </button>
        </div>
      ) : view === "pending" ? (
        // One <section> per group that has something in it (an empty group gets
        // no heading), each a one-column list of thin rows. Inside a group the
        // order is the board order from sortTasksForBoard — grouping never
        // re-sorts.
        <div className="space-y-6">
          {taskGroups.map(({ group, tasks: groupRows }) => (
            <section key={group} data-testid={`task-group-${group}`}>
              <h3 className="flex items-center gap-2 mb-2 text-base font-bold text-gray-800">
                <span aria-hidden="true" className={`w-2.5 h-2.5 rounded-full ${GROUP_DOT[group]}`} />
                <span>{TASK_GROUP_LABEL[group]}</span>
                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-gray-100 text-gray-600">
                  {groupRows.length}
                </span>
              </h3>
              <ul className="flex flex-col gap-2">{groupRows.map(renderRow)}</ul>
            </section>
          ))}
        </div>
      ) : (
        // The เสร็จแล้ว view reads as a history: one flat list, newest first.
        <ul className="flex flex-col gap-2">{searchedTasks.map(renderRow)}</ul>
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="ยืนยันการลบงาน"
          message={`ต้องการลบงาน “${deleteTarget.title}” ออกจากกระดานหรือไม่?\nลิงก์ของงานนี้จะถูกลบไปด้วย แต่ลูกค้า/เครื่อง/ใบเสนอราคา/เอกสารที่ผูกไว้จะไม่ถูกแตะต้อง`}
          confirmText="ลบงาน"
          loadingText="กำลังลบ..."
          cancelText="ยกเลิก"
          loading={isDeleting}
          onConfirm={handleDelete}
          onCancel={() => (isDeleting ? undefined : setDeleteTarget(null))}
        />
      )}

      {localToast && <Toast message={localToast.message} type={localToast.type} onClose={closeLocalToast} />}

      {/* The undo bar. Fixed, and floating ABOVE both the site-wide bell (fixed
          bottom-left, 56px: its top edge is 88px from the bottom on a phone,
          96px from md) and the corner toast (fixed bottom-6 right-6, about 48px
          tall, z-[110]). A tick, then a quick-add or a delete within the 6
          seconds, puts a toast in the bottom-right corner — a bar that shared
          that corner would be covered, ยกเลิก and all. So: 96px up and full
          width on a phone, 112px up at the right from md. */}
      {undoTask && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-4 right-4 md:bottom-28 md:left-auto md:right-6 md:w-96 z-[95] bg-[var(--brand-navy)] text-white rounded-xl shadow-lg px-4 py-3 flex items-center gap-3"
        >
          <p
            className="min-w-0 flex-1 truncate text-sm font-semibold"
            title={`ปิดงาน “${undoTask.title}” แล้ว`}
          >
            {`ปิดงาน “${undoTask.title}” แล้ว`}
          </p>
          <button
            type="button"
            onClick={handleUndo}
            disabled={busyTaskId !== null}
            className="text-[var(--brand-orange)] font-bold whitespace-nowrap hover:underline disabled:opacity-60"
          >
            ยกเลิก
          </button>
        </div>
      )}
    </section>
  );
}
