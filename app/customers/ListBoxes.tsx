"use client";

import type { ReactNode } from "react";
import { PRIMARY_BUTTON } from "./listStyles";

// What a list says when it has nothing to show — and the placeholder while it
// loads. Written once: the table puts the boxes inside a <tr><td>, the cards
// (a phone's list) stand them on their own, and the words and buttons are the
// same either way.

/** The empty-list message: "nothing matches" when a search is narrowing the
 *  list (with a way to clear it) — not "there is no data", which is what the
 *  lists used to say about a search that found nothing. */
export function EmptyBox({
  searching,
  emptyText,
  noMatchText,
  onClear,
  icon,
}: {
  searching: boolean;
  emptyText: string;
  noMatchText: string;
  onClear: () => void;
  icon: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3">
      {icon}
      <p>{searching ? noMatchText : emptyText}</p>
      {searching && (
        <button type="button" onClick={onClear} className="px-4 py-2 bg-gray-100 text-gray-700 rounded-xl hover:bg-gray-200 transition-all text-sm font-semibold">
          ล้างคำค้น
        </button>
      )}
    </div>
  );
}

/** In place of a list that could not be loaded: what failed, and a retry. */
export function LoadErrorBox({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center gap-3">
      <svg aria-hidden="true" className="w-12 h-12 text-red-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path></svg>
      <p className="text-gray-800 font-semibold">{message}</p>
      <p className="text-sm text-gray-500">ตรวจสอบการเชื่อมต่อแล้วลองใหม่อีกครั้ง</p>
      <button type="button" onClick={onRetry} className={PRIMARY_BUTTON}>
        ลองใหม่
      </button>
    </div>
  );
}

/** The empty-list box standing on its own, among cards (no table cell around it). */
export function EmptyCardBox(props: Parameters<typeof EmptyBox>[0]) {
  return (
    <div className="px-4 py-12 text-center text-gray-500">
      <EmptyBox {...props} />
    </div>
  );
}

/** The load-failed box standing on its own, among cards. */
export function LoadErrorCardBox(props: Parameters<typeof LoadErrorBox>[0]) {
  return (
    <div className="px-4 py-14 text-center">
      <LoadErrorBox {...props} />
    </div>
  );
}

/** Three gray pulsing cards while a list loads for the first time. */
export function CardSkeleton({ count = 3 }: { count?: number }) {
  return (
    <ul role="list" aria-label="กำลังโหลดรายการ" aria-busy="true" className="grid sm:grid-cols-2 gap-3">
      {Array.from({ length: count }).map((_, i) => (
        <li key={i} className="animate-pulse rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
          <div className="h-5 bg-gray-200 rounded w-40 mb-2"></div>
          <div className="h-4 bg-gray-200 rounded w-56 mb-1.5"></div>
          <div className="h-3.5 bg-gray-200 rounded w-32"></div>
          <div className="mt-4 h-10 bg-gray-100 rounded-xl"></div>
        </li>
      ))}
    </ul>
  );
}
