"use client";

/**
 * Shown inside a dialog, above its fields, while a lookup list it needs could
 * not be loaded (see `useLookupLists`). The form stays usable — the search
 * boxes may just be missing some names — and ลองใหม่ asks again for only the
 * lists still missing, never touching what was typed.
 */
export default function LookupListsNotice({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  if (!failed) return null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
    >
      <span>โหลดรายชื่อบางส่วนไม่สำเร็จ ตัวเลือกในช่องค้นหาอาจไม่ครบ</span>
      <button
        type="button"
        onClick={onRetry}
        className="px-3 py-1.5 text-xs font-semibold bg-white border border-red-200 text-red-700 rounded-lg hover:bg-red-100 transition-colors"
      >
        ลองใหม่
      </button>
    </div>
  );
}
