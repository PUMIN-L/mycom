"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import ResponsiveImage from "../ResponsiveImage";
import YoutubeEmbed from "../YoutubeEmbed";
import { useT } from "../../i18n/LanguageContext";
import { translations } from "../../i18n/translations";
import { richTextBlockHtml } from "../../lib/richTextDisplay";
import type { ContentBlock } from "../../lib/types";
import type { RichTextChangeSource } from "../RichTextEditor";
import { BLOCK_TYPE_LABELS, type AddBlockHandlers } from "./addBlockButtons";
import BlockInserter from "./BlockInserter";
import { blockShownToVisitor, hasBlockPicture } from "./blockShownToVisitor";
import { columnSizes } from "./columnSizes";
import { ENLARGE_ICON } from "./enlargeIcon";
import GalleryViewer from "./GalleryViewer";
import { pictureAlt } from "./pictureAlt";
import PictureDescriptionField from "./PictureDescriptionField";
import SpecTableBlock from "./SpecTableBlock";

// These are only ever rendered in edit mode, which stays off for every anonymous
// visitor — loading them via next/dynamic keeps the rich-text editor (Quill), its
// CSS and the range control out of the JS every public showcase pageview has to download.
const RichTextEditor = dynamic(() => import("../RichTextEditor"), { ssr: false });
const BlockRangeControl = dynamic(() => import("../BlockRangeControl"), { ssr: false });

// The header buttons of a block's frame (edit mode): 32×32, never shrinking, so the four of them
// stay in one row on a phone while the label beside them gives way.
const HEADER_BUTTON_CLASS =
  "w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-sm font-bold transition";
const MOVE_BUTTON_CLASS = `${HEADER_BUTTON_CLASS} bg-white border border-gray-200 text-gray-500 hover:bg-orange-50 hover:text-orange-600 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-gray-500`;

// The two buttons that say which side a text-image block's picture is on: the chosen one is orange.
const POSITION_BUTTON_CLASS =
  "px-3 py-1.5 text-sm font-semibold whitespace-nowrap rounded-lg border transition";
const POSITION_ON_CLASS = "bg-orange-500 border-orange-500 text-white";
const POSITION_OFF_CLASS = "bg-white border-gray-300 text-gray-700 hover:bg-orange-50 hover:border-orange-300";

/** The id of a block's ⚙ panel (`aria-controls` of its ⚙ button). Never "block-…": scripts and tests look for `[id^="block-"]`. */
const settingsPanelId = (block: ContentBlock) => `settings-${block.id}`;

/** The text a visitor reads (view mode), in the block's own style. ONE markup for a text block, for the text side of a
 *  text-and-picture block and for a text-and-picture block that has no picture, so the three cannot drift apart. */
function visitorText(block: ContentBlock) {
  return (
    <div
      className="rich-text content-body w-full"
      style={{
        fontSize: `${block.fontSize}px`,
        fontWeight: block.fontWeight as React.CSSProperties["fontWeight"],
        textAlign: block.textAlign as React.CSSProperties["textAlign"],
        color: block.textColor,
        lineHeight: "1.6",
      }}
      dangerouslySetInnerHTML={{ __html: richTextBlockHtml(block.content) }}
    />
  );
}

/** What the label in a block's header says: "icon name". A block of a kind this code does not know is drawn as a
 *  YouTube block (the last branch of the list), so it is labelled as one. */
function blockTypeLabel(block: ContentBlock): string {
  const { icon, name } = BLOCK_TYPE_LABELS[block.type] ?? BLOCK_TYPE_LABELS.youtube;
  return `${icon} ${name}`;
}

/** What the description field hands to the block: the text as typed — spaces too, the server trims — but undefined for
 *  the exactly-empty string. JSON drops an undefined key, so a description typed and deleted again leaves the page
 *  as it was saved (the unsaved-changes bar compares JSON). */
const pictureNote = (typed: string): string | undefined => (typed === "" ? undefined : typed);

/** The picture's size is a setting of an image block, and of a text-image block once it has a picture. */
const hasSizeSetting = (block: ContentBlock) =>
  block.type === "image" || (block.type === "text-image" && Boolean(block.imageUrl));

export interface ContentBlockListProps {
  /** The blocks to show, in order: the saved page's, or the edit's own. */
  blocks: ContentBlock[];
  /** Edit mode: the editors, the ▲ ▼ ✕ and the per-block controls. Off = what a visitor sees. */
  editing: boolean;
  /** What the page is about — the alt text of its pictures. */
  imageAlt: string;
  /** The block a picture is on its way to Cloudinary for, if any (it shows a spinner). */
  uploadingBlockId: string | null;
  /** A block changed (edit mode): merge `updates` into the block with this id. */
  onUpdateBlock: (id: string, updates: Partial<ContentBlock>) => void;
  /** A text editor's onChange. `source` is the editor's own (Quill says "api" when it
   *  rewrites the text it was given, which nobody typed). */
  onBlockText: (id: string, html: string, source?: RichTextChangeSource) => void;
  /** ▲ / ▼: move the block one place. The page does the move. */
  onMoveBlock: (id: string, direction: "up" | "down") => void;
  /** ✕: the page asks before it deletes this block. */
  onDeleteBlock: (block: ContentBlock) => void;
  /** "เปลี่ยนรูป" / "+ เพิ่มรูปภาพ" of an image or text-image block: the page opens its file picker. */
  onPickPicture: (blockId: string) => void;
  /** The gallery's add button: the page opens its file picker for this gallery. */
  onPickGalleryPictures: (blockId: string) => void;
  /** View mode: an image or text-image block's picture was pressed — the page shows it full screen. */
  onOpenPicture: (url: string) => void;
  /** What to show in place of "ไม่มีบล็อกใดแล้ว" while EDITING a page with no block (the
   *  editors give it a panel that says what to start with). Left out: the empty state
   *  below. The visitor's empty state does not change. */
  emptyEditing?: React.ReactNode;
  /** Edit mode: the page's six "add a block" handlers. Given, every block gets a "+ เพิ่มตรงนี้" row above it
   *  that adds a block right before it (the handler is called with that block's id). Left out: no rows. */
  addBlockHandlers?: AddBlockHandlers;
  /** What every block's wrapper id starts with: "block-" (so a block is `block-<id>`) unless given. The editors' preview
   *  draws a SECOND list on the same page as the edit one and passes "preview-block-", so no id is on the page twice —
   *  and scripts and tests that look for `[id^="block-"]` still find only the page's own blocks. Nothing else changes. */
  blockIdPrefix?: string;
}

/**
 * The blocks of a content page — text, image, text + image, gallery, YouTube, spec table — the
 * same markup for the visitor and for the admin editing it (the edit controls are
 * added around it: a header row in each block's frame, its ⚙ settings and, between
 * the blocks, the "+ เพิ่มตรงนี้" rows). It keeps no PAGE state — every change goes out
 * through a callback; the only state it holds is which block's ⚙ panel is open and which
 * "+ เพิ่มตรงนี้" row is open (one of each at a time), neither of which means anything to the page.
 */
export default function ContentBlockList({
  blocks,
  editing,
  imageAlt,
  uploadingBlockId,
  onUpdateBlock,
  onBlockText,
  onMoveBlock,
  onDeleteBlock,
  onPickPicture,
  onPickGalleryPictures,
  onOpenPicture,
  emptyEditing,
  addBlockHandlers,
  blockIdPrefix = "block-",
}: ContentBlockListProps) {
  const t = useT();
  const enlargeLabel = t(translations.pictureViewer.enlarge);
  // The id of the block whose ⚙ panel is open, and of the block whose "+ เพิ่มตรงนี้" row is open.
  const [settingsOpenId, setSettingsOpenId] = useState<string | null>(null);
  const [inserterOpenId, setInserterOpenId] = useState<string | null>(null);
  // The showcase page keeps this list mounted when edit mode ends (บันทึก / ยกเลิก only turn `editing` off), so a
  // panel or a row left open would come back open at the next แก้ไข. When `editing` changes, both start closed
  // again (state adjusted while rendering — React's way of resetting state when a prop changes; no effect).
  const [prevEditing, setPrevEditing] = useState(editing);
  if (prevEditing !== editing) {
    setPrevEditing(editing);
    setSettingsOpenId(null);
    setInserterOpenId(null);
  }
  const isSettingsOpen = (block: ContentBlock) => editing && settingsOpenId === block.id;
  // The ternaries below only know `block.imageUrl` is set where they test it, not
  // inside a click handler.
  const openPicture = (block: ContentBlock) => {
    if (block.imageUrl) onOpenPicture(block.imageUrl);
  };

  // What is drawn. EDIT mode draws every block (an empty picture box is the "+ เพิ่มรูปภาพ" target). VIEW mode — a
  // visitor, the admin's view and the editors' preview — draws only the blocks with something a visitor would see
  // (blockShownToVisitor.ts): the rest have no wrapper, no id and no gap. So "the first block" — the one whose
  // picture loads eagerly and whose gallery is the page's priority image — is the first block drawn, the first
  // one a visitor SEES, not whatever happens to come first in the data. The empty state below still counts `blocks`.
  const drawn = editing ? blocks : blocks.filter(blockShownToVisitor);

  return (
    <div>
      {drawn.flatMap((block, blockIndex) => [
        // The row that adds a block right before this one — a sibling of the frame below, not inside it.
        editing && addBlockHandlers && (
          <BlockInserter
            key={`insert-before-${block.id}`}
            beforeId={block.id}
            open={inserterOpenId === block.id}
            onOpen={() => setInserterOpenId(block.id)}
            onClose={() => setInserterOpenId((open) => (open === block.id ? null : open))}
            handlers={addBlockHandlers}
          />
        ),
        <div
          key={block.id}
          id={`${blockIdPrefix}${block.id}`}
          // Each block owns its bottom gap (spacingBelow) — applied in EDIT
          // mode too so dragging the "ระยะห่างล่าง" slider updates the gap
          // live. 16px default matches the old space-y-4 look for legacy blocks.
          style={{ marginBottom: block.spacingBelow ?? 16 }}
          className={`relative group transition-all duration-300 ${editing ? "bg-white rounded-xl p-4 sm:p-6 border-2 border-dashed border-gray-200 hover:border-orange-400" : "py-2"
            }`}
        >
          {/* The header of the frame (edit mode): what kind of block this is, then ▲ ▼ ⚙ ✕. */}
          {editing && (
            <div className="mb-3 flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <span className="inline-block max-w-full truncate align-middle rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-600">
                  {blockTypeLabel(block)}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => onMoveBlock(block.id, "up")}
                  disabled={blockIndex === 0}
                  title="เลื่อนบล็อกขึ้น"
                  aria-label="เลื่อนบล็อกขึ้น"
                  className={MOVE_BUTTON_CLASS}
                >
                  ▲
                </button>
                <button
                  type="button"
                  onClick={() => onMoveBlock(block.id, "down")}
                  disabled={blockIndex === blocks.length - 1}
                  title="เลื่อนบล็อกลง"
                  aria-label="เลื่อนบล็อกลง"
                  className={MOVE_BUTTON_CLASS}
                >
                  ▼
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsOpenId(isSettingsOpen(block) ? null : block.id)}
                  title="ตั้งค่าบล็อกนี้"
                  aria-label="ตั้งค่าบล็อกนี้"
                  aria-expanded={isSettingsOpen(block)}
                  aria-controls={settingsPanelId(block)}
                  className={`${HEADER_BUTTON_CLASS} gap-1 border sm:w-auto sm:px-3 ${
                    isSettingsOpen(block)
                      ? "bg-orange-500 border-orange-500 text-white"
                      : "bg-white border-gray-200 text-gray-500 hover:bg-orange-50 hover:text-orange-600"
                  }`}
                >
                  <span aria-hidden="true">⚙</span>
                  <span className="hidden sm:inline">ตั้งค่า</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteBlock(block)}
                  title="ลบบล็อกนี้"
                  aria-label="ลบบล็อกนี้"
                  className={`${HEADER_BUTTON_CLASS} bg-red-100 text-red-500 hover:bg-red-500 hover:text-white`}
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {/* ⚙ — the block's settings, in the flow right under the header (no popup, nothing to clip):
              the picture's size, which side the picture is on, and the gap below. */}
          {isSettingsOpen(block) && (
            <div
              id={settingsPanelId(block)}
              className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-orange-200 bg-orange-50/40 p-3"
            >
              {hasSizeSetting(block) && (
                <BlockRangeControl
                  label="🔍 ขนาดรูป"
                  value={block.imageWidth ?? 100}
                  min={25}
                  max={100}
                  step={5}
                  unit="%"
                  onChange={(v) => onUpdateBlock(block.id, { imageWidth: v })}
                />
              )}
              {block.type === "text-image" && (
                <div role="group" aria-label="ตำแหน่งรูป" className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-gray-600">ตำแหน่งรูป</span>
                  {/* The two buttons are one row that never wraps: on a narrow phone the label may go on its own line, they stay together. */}
                  <div className="flex gap-2">
                    {(
                      [
                        ["left", "รูปอยู่ซ้าย"],
                        ["right", "รูปอยู่ขวา"],
                      ] as const
                    ).map(([side, label]) => {
                      // No imagePosition counts as "right", as the page has always drawn it.
                      const chosen = (block.imagePosition ?? "right") === side;
                      return (
                        <button
                          key={side}
                          type="button"
                          aria-pressed={chosen}
                          onClick={() => onUpdateBlock(block.id, { imagePosition: side })}
                          className={`${POSITION_BUTTON_CLASS} ${chosen ? POSITION_ON_CLASS : POSITION_OFF_CLASS}`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <BlockRangeControl
                label="↕ ระยะห่างล่าง"
                value={block.spacingBelow ?? 16}
                min={0}
                max={100}
                step={4}
                unit="px"
                onChange={(v) => onUpdateBlock(block.id, { spacingBelow: v })}
              />
            </div>
          )}

          {block.type === "gallery" ? (
            <GalleryViewer
              block={block}
              editing={editing}
              onUpdateBlock={onUpdateBlock}
              uploadingBlockId={uploadingBlockId}
              onPickGalleryPictures={onPickGalleryPictures}
              isFirstBlock={blockIndex === 0}
              imageAlt={imageAlt}
            />
          ) : block.type === "text" ? (
            editing ? (
              <div className="flex flex-col gap-4">
                <RichTextEditor
                  value={block.content ?? ""}
                  onChange={(text, source) => onBlockText(block.id, text, source)}
                  placeholder="พิมพ์ข้อความของคุณที่นี่..."
                  contentTools
                />
              </div>
            ) : (
              visitorText(block)
            )
          ) : block.type === "image" ? (
            <div className="flex flex-col items-center gap-3">
              <div className="relative w-full flex justify-center">
                {uploadingBlockId === block.id ? (
                  <div className="flex items-center justify-center w-64 h-40 bg-gray-100 rounded-lg">
                    <svg className="animate-spin h-8 w-8 text-orange-500" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                  </div>
                ) : block.imageUrl ? (
                  // The wrapper carries the imageWidth % (the picture
                  // fills it), so the full-screen button sits on the
                  // PICTURE's own corner, not on the column. Same
                  // wrapper in edit mode, minus the button and the click.
                  <div
                    className={`relative ${editing ? "" : "cursor-zoom-in"}`}
                    style={{ width: `${block.imageWidth ?? 100}%` }}
                    onClick={editing ? undefined : () => openPicture(block)}
                  >
                    {/* Resized by Cloudinary to the width it is shown at:
                        imageWidth % of the content column (COLUMN_PX). */}
                    <ResponsiveImage
                      src={block.imageUrl}
                      alt={pictureAlt(block.imageAlt, imageAlt)}
                      sizes={columnSizes(
                        `(max-width: 1023px) ${block.imageWidth ?? 100}vw`,
                        (column) => (column * (block.imageWidth ?? 100)) / 100
                      )}
                      loading={blockIndex === 0 ? "eager" : "lazy"}
                      className="h-auto"
                      style={{ width: "100%" }}
                    />
                    {!editing && (
                      <button
                        type="button"
                        data-testid="enlarge-picture"
                        aria-label={enlargeLabel}
                        title={enlargeLabel}
                        onClick={(e) => {
                          e.stopPropagation();
                          openPicture(block);
                        }}
                        className="absolute top-2 right-2 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-gray-800 shadow-md backdrop-blur-sm transition hover:bg-white"
                      >
                        {ENLARGE_ICON}
                      </button>
                    )}
                  </div>
                ) : null}
              </div>
              {editing && (
                <div className="flex flex-wrap gap-2 justify-center items-center">
                  <button
                    onClick={() => onPickPicture(block.id)}
                    className="px-4 py-1.5 text-sm rounded-lg bg-orange-100 text-orange-600 hover:bg-orange-200 transition font-semibold border border-orange-300"
                  >
                    🔄 เปลี่ยนรูป
                  </button>
                </div>
              )}
              {editing && block.imageUrl && (
                <PictureDescriptionField
                  label="คำอธิบายรูป"
                  value={typeof block.imageAlt === "string" ? block.imageAlt : ""}
                  onChange={(text) => onUpdateBlock(block.id, { imageAlt: pictureNote(text) })}
                />
              )}
            </div>
          ) : block.type === "text-image" && !editing && !hasBlockPicture(block) ? (
            // A visitor's block with text and no picture (one with neither is not drawn): the text alone, full width,
            // as the text side is — no picture column and no empty box.
            visitorText(block)
          ) : block.type === "text-image" ? (
            <div className={`flex flex-col-reverse md:flex-row gap-8 items-center ${block.imagePosition === 'left' ? 'md:flex-row-reverse' : ''}`}>
              <div className="flex-1 w-full min-w-0">
                {editing ? (
                  <div className="flex flex-col gap-4">
                    <RichTextEditor
                      value={block.content ?? ""}
                      onChange={(text, source) => onBlockText(block.id, text, source)}
                      placeholder="พิมพ์ข้อความของคุณที่นี่..."
                      contentTools
                    />
                  </div>
                ) : (
                  visitorText(block)
                )}
              </div>
              <div className="flex-1 w-full min-w-0 flex flex-col items-center">
                <div className="relative w-full">
                  {uploadingBlockId === block.id ? (
                    <div className="flex items-center justify-center w-full h-64 bg-gray-100 rounded-lg">
                      <span className="text-sm text-gray-500">กำลังอัปโหลด...</span>
                    </div>
                  ) : block.imageUrl ? (
                    // The wrapper carries the imageWidth % and the
                    // centring; the picture fills it. The full-screen
                    // button sits on the picture's own corner (none, and
                    // no click, in edit mode).
                    <div
                      className={`relative mx-auto ${editing ? "" : "cursor-zoom-in"}`}
                      style={{ width: `${block.imageWidth ?? 100}%` }}
                      onClick={editing ? undefined : () => openPicture(block)}
                    >
                      {/* Half of the content column (less the gap-8) from md. */}
                      <ResponsiveImage
                        src={block.imageUrl}
                        alt={pictureAlt(block.imageAlt, imageAlt)}
                        sizes={columnSizes(
                          `(max-width: 767px) ${block.imageWidth ?? 100}vw, (max-width: 1023px) ${(block.imageWidth ?? 100) / 2}vw`,
                          (column) => (((column - 32) / 2) * (block.imageWidth ?? 100)) / 100
                        )}
                        loading={blockIndex === 0 ? "eager" : "lazy"}
                        className="h-auto object-cover"
                        style={{ width: "100%" }}
                      />
                      {!editing && (
                        <button
                          type="button"
                          data-testid="enlarge-picture"
                          aria-label={enlargeLabel}
                          title={enlargeLabel}
                          onClick={(e) => {
                            e.stopPropagation();
                            openPicture(block);
                          }}
                          className="absolute top-2 right-2 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-gray-800 shadow-md backdrop-blur-sm transition hover:bg-white"
                        >
                          {ENLARGE_ICON}
                        </button>
                      )}
                    </div>
                  ) : editing ? (
                    <button
                      onClick={() => onPickPicture(block.id)}
                      className="flex flex-col items-center justify-center w-full h-64 bg-gray-50 border-2 border-dashed border-gray-300 hover:border-orange-400 hover:text-orange-500 text-gray-400 transition cursor-pointer"
                    >
                      <span className="text-sm font-semibold">+ เพิ่มรูปภาพ</span>
                    </button>
                  ) : null}
                </div>
                {editing && block.imageUrl && (
                  <div className="mt-4 flex flex-wrap gap-2 w-full justify-center items-center">
                    <button
                      onClick={() => onPickPicture(block.id)}
                      className="px-4 py-1.5 text-sm rounded-lg bg-orange-100 text-orange-600 hover:bg-orange-200 transition font-semibold border border-orange-300"
                    >
                      🔄 เปลี่ยนรูป
                    </button>
                  </div>
                )}
                {editing && block.imageUrl && (
                  <PictureDescriptionField
                    className="mt-3"
                    label="คำอธิบายรูป"
                    value={typeof block.imageAlt === "string" ? block.imageAlt : ""}
                    onChange={(text) => onUpdateBlock(block.id, { imageAlt: pictureNote(text) })}
                  />
                )}
              </div>
            </div>
          ) : block.type === "spec-table" ? (
            <SpecTableBlock block={block} editing={editing} onUpdateBlock={onUpdateBlock} />
          ) : (
            <div className="flex flex-col gap-3">
              {editing && (
                <input
                  type="url"
                  value={block.youtubeUrl ?? ""}
                  onChange={(e) => onUpdateBlock(block.id, { youtubeUrl: e.target.value })}
                  placeholder="วางลิงก์ YouTube ที่นี่ เช่น https://www.youtube.com/watch?v=..."
                  className="w-full px-4 py-2.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-orange-400"
                />
              )}
              {block.youtubeUrl ? (
                <YoutubeEmbed url={block.youtubeUrl} />
              ) : editing ? (
                <div className="aspect-video w-full rounded-lg bg-gray-50 border-2 border-dashed border-gray-300 flex items-center justify-center text-sm text-gray-400">
                  วางลิงก์ YouTube ด้านบนเพื่อดูตัวอย่าง
                </div>
              ) : null}
            </div>
          )}
        </div>,
      ])}

      {blocks.length === 0 &&
        (editing && emptyEditing ? (
          emptyEditing
        ) : (
          <div className="bg-white rounded-xl shadow-sm p-12 text-center border border-dashed border-gray-300">
            <p className="text-gray-500">ไม่มีบล็อกใดแล้ว</p>
          </div>
        ))}
    </div>
  );
}
