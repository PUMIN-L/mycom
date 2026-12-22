"use client";
import { useEffect, useRef } from "react";
import AddBlockBar from "./AddBlockBar";
import type { AddBlockHandlers } from "./addBlockButtons";

export interface BlockInserterProps {
  /** The block this row sits above: the id every add handler is called with, so the new block goes right before it. */
  beforeId: string;
  /** Open = the six add buttons and ยกเลิก; closed = the thin "+ เพิ่มตรงนี้" row. The list decides, so only one is open. */
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  /** The page's own six handlers (the same ones the bar under the blocks and the start panel call). */
  handlers: AddBlockHandlers;
}

const LINE = "flex-1 border-t border-dashed border-gray-300";

/**
 * "+ เพิ่มตรงนี้" — add a block at a PLACE (edit mode only). A thin row above a block: a dashed line with
 * a small pill in the middle. Pressing the pill swaps it for the same six add buttons the bar under the
 * blocks has (AddBlockBar, with `beforeId`) and a ยกเลิก; choosing a kind of block calls the page's handler
 * with the id of the block the row sits above — the page puts the new block right before it — and closes
 * the row. Escape and ยกเลิก close it without adding anything.
 *
 * It keeps no state of its own: `open` comes from the list (one row open at a time).
 */
export default function BlockInserter({ beforeId, open, onOpen, onClose, handlers }: BlockInserterProps) {
  const pillRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // Keyboard users keep their place: the first add button is focused when the row opens, and the pill
  // when it is cancelled. After a block is chosen focus is left alone (the page scrolls to the new block).
  const focusPillWhenClosed = useRef(false);
  useEffect(() => {
    if (open) {
      panelRef.current?.querySelector("button")?.focus({ preventScroll: true });
    } else if (focusPillWhenClosed.current) {
      focusPillWhenClosed.current = false;
      pillRef.current?.focus({ preventScroll: true });
    }
  }, [open]);

  if (!open) {
    return (
      <div className="flex h-6 items-center gap-3">
        <div aria-hidden="true" className={LINE} />
        <button
          ref={pillRef}
          type="button"
          aria-expanded={false}
          onClick={onOpen}
          className="shrink-0 rounded-full border border-dashed border-gray-300 bg-white px-3 py-0.5 text-xs font-semibold text-gray-500 transition hover:border-orange-400 hover:bg-orange-50 hover:text-orange-600"
        >
          + เพิ่มตรงนี้
        </button>
        <div aria-hidden="true" className={LINE} />
      </div>
    );
  }

  const cancel = () => {
    focusPillWhenClosed.current = true;
    onClose();
  };
  // Choosing a kind of block hands the page this row's block, then closes the row.
  const choose = (add: (beforeId?: string) => void) => (id?: string) => {
    add(id);
    onClose();
  };
  const chosen: AddBlockHandlers = {
    addingImage: handlers.addingImage,
    onAddText: choose(handlers.onAddText),
    onAddImage: choose(handlers.onAddImage),
    onAddTextImage: choose(handlers.onAddTextImage),
    onAddGallery: choose(handlers.onAddGallery),
    onAddYoutube: choose(handlers.onAddYoutube),
    onAddSpecTable: choose(handlers.onAddSpecTable),
  };

  return (
    <div
      ref={panelRef}
      role="group"
      aria-label="เพิ่มบล็อกตรงนี้"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          cancel();
        }
      }}
      className="rounded-xl border-2 border-dashed border-orange-300 bg-orange-50/50 p-3"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <AddBlockBar {...chosen} beforeId={beforeId} />
        <button
          type="button"
          onClick={cancel}
          className="shrink-0 self-start rounded-lg px-3 py-2 text-sm font-semibold text-gray-500 transition hover:bg-gray-100 hover:text-gray-700"
        >
          ยกเลิก
        </button>
      </div>
    </div>
  );
}
