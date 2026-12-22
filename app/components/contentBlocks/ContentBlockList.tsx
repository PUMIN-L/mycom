"use client";
import dynamic from "next/dynamic";
import ResponsiveImage from "../ResponsiveImage";
import YoutubeEmbed from "../YoutubeEmbed";
import { useT } from "../../i18n/LanguageContext";
import { translations } from "../../i18n/translations";
import { richTextBlockHtml } from "../../lib/richTextDisplay";
import type { ContentBlock } from "../../lib/types";
import type { RichTextChangeSource } from "../RichTextEditor";
import type { SearchableDropdownOption } from "../SearchableDropdown";
import { columnSizes } from "./columnSizes";
import { ENLARGE_ICON } from "./enlargeIcon";
import GalleryViewer from "./GalleryViewer";

// These are only ever rendered in edit mode, which stays off for every anonymous
// visitor — loading them via next/dynamic keeps the rich-text editor (Quill), its
// CSS, the range control and the dropdown out of the JS every public showcase
// pageview has to download. The `SearchableDropdownOption` import above is
// type-only, erased at build time.
const RichTextEditor = dynamic(() => import("../RichTextEditor"), { ssr: false });
const BlockRangeControl = dynamic(() => import("../BlockRangeControl"), { ssr: false });
const SearchableDropdown = dynamic(() => import("../SearchableDropdown"), { ssr: false });

/**
 * PROJECT RULE — every dropdown is `SearchableDropdown`, never a native
 * `<select>` (AGENTS.md / ARCHITECTURE.md §11). A native one is painted by the
 * OPERATING SYSTEM, so on a dark-mode machine it opens as a dark grey popup in
 * the middle of this white page.
 *
 * Two fixed options, so `searchable={false}`. The values stay the exact strings
 * `ContentBlock.imagePosition` has always held ("left" / "right") — they are
 * written straight into the blocks JSON the page saves.
 */
const IMAGE_POSITION_OPTIONS: SearchableDropdownOption[] = [
  { value: "right", label: "รูปอยู่ขวา" },
  { value: "left", label: "รูปอยู่ซ้าย" },
];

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
}

/**
 * The blocks of a content page — text, image, text + image, gallery, YouTube — the
 * same markup for the visitor and for the admin editing it (the edit controls are
 * added around it). It keeps no page state: every change goes out through a callback.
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
}: ContentBlockListProps) {
  const t = useT();
  const enlargeLabel = t(translations.pictureViewer.enlarge);
  // The ternaries below only know `block.imageUrl` is set where they test it, not
  // inside a click handler.
  const openPicture = (block: ContentBlock) => {
    if (block.imageUrl) onOpenPicture(block.imageUrl);
  };

  return (
    <div>
      {blocks.map((block, blockIndex) => (
        <div
          key={block.id}
          id={`block-${block.id}`}
          // Each block owns its bottom gap (spacingBelow) — applied in EDIT
          // mode too so dragging the "ระยะห่างล่าง" slider updates the gap
          // live. 16px default matches the old space-y-4 look for legacy blocks.
          style={{ marginBottom: block.spacingBelow ?? 16 }}
          className={`relative group transition-all duration-300 ${editing ? "bg-white rounded-xl p-6 border-2 border-dashed border-gray-200 hover:border-orange-400" : "py-2"
            }`}
        >
          {/* Delete block button (shown in edit mode or on hover when editing) */}
          {editing && (
            <>
              <div className="absolute -top-3 left-3 z-10 flex gap-1">
                <button
                  onClick={() => onMoveBlock(block.id, "up")}
                  disabled={blockIndex === 0}
                  title="เลื่อนบล็อกขึ้น"
                  className="w-8 h-8 rounded-full bg-white border border-gray-200 text-gray-500 hover:bg-orange-50 hover:text-orange-600 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-gray-500 transition flex items-center justify-center text-sm font-bold shadow-md"
                >
                  ▲
                </button>
                <button
                  onClick={() => onMoveBlock(block.id, "down")}
                  disabled={blockIndex === blocks.length - 1}
                  title="เลื่อนบล็อกลง"
                  className="w-8 h-8 rounded-full bg-white border border-gray-200 text-gray-500 hover:bg-orange-50 hover:text-orange-600 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-gray-500 transition flex items-center justify-center text-sm font-bold shadow-md"
                >
                  ▼
                </button>
              </div>
              <button
                onClick={() => onDeleteBlock(block)}
                title="ลบบล็อกนี้"
                className="absolute -top-3 -right-3 z-10 w-8 h-8 rounded-full bg-red-100 text-red-500 hover:bg-red-500 hover:text-white transition flex items-center justify-center text-sm font-bold shadow-md"
              >
                ✕
              </button>
            </>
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
              <div
                className="rich-text content-body w-full"
                style={{
                  fontSize: `${block.fontSize}px`,
                  fontWeight: block.fontWeight as any,
                  textAlign: block.textAlign as any,
                  color: block.textColor,
                  lineHeight: "1.6",
                }}
                dangerouslySetInnerHTML={{ __html: richTextBlockHtml(block.content) }}
              />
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
                      alt={imageAlt}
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
                  <BlockRangeControl
                    label="🔍 ขนาดรูป"
                    value={block.imageWidth ?? 100}
                    min={25}
                    max={100}
                    step={5}
                    unit="%"
                    onChange={(v) => onUpdateBlock(block.id, { imageWidth: v })}
                  />
                </div>
              )}
            </div>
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
                  <div
                    className="rich-text content-body w-full"
                    style={{
                      fontSize: `${block.fontSize}px`,
                      fontWeight: block.fontWeight as any,
                      textAlign: block.textAlign as any,
                      color: block.textColor,
                      lineHeight: "1.6",
                    }}
                    dangerouslySetInnerHTML={{ __html: richTextBlockHtml(block.content) }}
                  />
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
                        alt={imageAlt}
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
                  ) : (
                    <div className="flex items-center justify-center w-full h-64 bg-gray-50 border-2 border-dashed border-gray-300">
                      <span className="text-sm text-gray-400">ยังไม่มีรูปภาพ</span>
                    </div>
                  )}
                </div>
                {editing && (
                  <div className="mt-4 flex flex-wrap gap-2 w-full justify-center items-center">
                    {block.imageUrl && (
                      <button
                        onClick={() => onPickPicture(block.id)}
                        className="px-4 py-1.5 text-sm rounded-lg bg-orange-100 text-orange-600 hover:bg-orange-200 transition font-semibold border border-orange-300"
                      >
                        🔄 เปลี่ยนรูป
                      </button>
                    )}
                    <SearchableDropdown
                      searchable={false}
                      options={IMAGE_POSITION_OPTIONS}
                      value={block.imagePosition || "right"}
                      onChange={(value) =>
                        onUpdateBlock(block.id, {
                          imagePosition: value as "left" | "right",
                        })
                      }
                      className="w-40"
                    />
                    {block.imageUrl && (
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
                  </div>
                )}
              </div>
            </div>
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

          {/* Per-block spacing control (all block types) */}
          {editing && (
            <div className="mt-4 pt-3 border-t border-dashed border-gray-200 flex justify-center">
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
        </div>
      ))}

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
