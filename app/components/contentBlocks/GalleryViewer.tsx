"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import SkeletonImage from "../SkeletonImage";
import { useT } from "../../i18n/LanguageContext";
import { translations } from "../../i18n/translations";
import { browserSavesData } from "../../lib/browserSavesData";
import type { ContentBlock } from "../../lib/types";
import { columnSizes } from "./columnSizes";
import { ENLARGE_ICON } from "./enlargeIcon";
import {
  makeGalleryPictureFirst,
  moveGalleryPicture,
  previewIndexAfterRemove,
  removeGalleryPicture,
  setGalleryPictureAlt,
} from "./galleryEdits";
import { pictureAlt } from "./pictureAlt";
import PictureDescriptionField from "./PictureDescriptionField";

// The full-screen viewer is loaded only when a picture's "ขยายภาพ" is pressed,
// so no visitor downloads it (or its pointer / zoom code) before then.
const PictureViewer = dynamic(() => import("../PictureViewer"), { ssr: false });

// The three small buttons under a thumbnail in edit mode (28 px: a finger can press them, and three of
// them still fit the tile's 96 px). Always visible — a hover-only button is invisible on a phone.
const TILE_BUTTON =
  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-30";
const TILE_BUTTON_NEUTRAL = `${TILE_BUTTON} border-gray-200 bg-white text-gray-600 hover:bg-orange-50 hover:text-orange-600 disabled:hover:bg-white disabled:hover:text-gray-600`;
const TILE_BUTTON_DELETE = `${TILE_BUTTON} border-red-200 bg-red-100 text-red-500 hover:bg-red-500 hover:text-white`;
// ◀ (U+25C0) and ▶ (U+25B6) have an emoji presentation: Windows and phones draw them as blue emoji boxes, unlike the
// plain ▲ ▼ of a block's header. U+FE0E (the text-presentation selector) asks for the plain glyph. Written as escapes,
// so no invisible character sits in the source.
const ARROW_LEFT = "\u25C0\uFE0E";
const ARROW_RIGHT = "\u25B6\uFE0E";

/**
 * A gallery block: the big picture, its thumbnails and, in edit mode, the controls.
 *
 * Edit mode (the admin's page only): every thumbnail is a tile — the picture, a badge "รูปแรก" on
 * the one a visitor sees first, and under it ◀ ▶ ✕ (and "ตั้งเป็นรูปแรก" on the others). Pressing a
 * thumbnail only PREVIEWS it in the big box; which picture is "รูปแรก" is the block's
 * `selectedImageIndex`, changed by "ตั้งเป็นรูปแรก" and followed by moves and deletes
 * (galleryEdits.ts). One field under the big box describes the picture being previewed.
 */
export default function GalleryViewer({
  block,
  editing,
  onUpdateBlock,
  uploadingBlockId,
  onPickGalleryPictures,
  isFirstBlock,
  imageAlt,
}: {
  block: ContentBlock;
  /** Edit mode: the thumbnails are tiles with their buttons, a field describes the picture shown, and
   *  the add button shows. The picture shown is a PREVIEW kept in this component, as in view mode; it
   *  starts on the saved `selectedImageIndex` ("รูปแรก"), which only "ตั้งเป็นรูปแรก" changes. */
  editing: boolean;
  onUpdateBlock: (id: string, updates: Partial<ContentBlock>) => void;
  /** The block a picture is on its way to Cloudinary for, if any. */
  uploadingBlockId: string | null;
  /** The add button: the page opens its file picker for this gallery. */
  onPickGalleryPictures: (blockId: string) => void;
  isFirstBlock?: boolean;
  /** What the page is about — the alt text of its images. */
  imageAlt: string;
}) {
  const images = block.imageUrls || [];
  const lastIndex = Math.max(images.length - 1, 0);
  // The picture the big box shows: a visitor's pick, or in edit mode the admin's PREVIEW. Both start
  // on the picture a visitor sees first (`selectedImageIndex`).
  const [localIndex, setLocalIndex] = useState(block.selectedImageIndex || 0);
  // The showcase page keeps this component mounted when edit mode starts and ends (บันทึก / ยกเลิก only
  // flip `editing`), so a pick made before would carry over: when `editing` changes the box starts on the
  // first picture again (state adjusted while rendering — React's way of resetting state on a prop change).
  const [prevEditing, setPrevEditing] = useState(editing);
  if (prevEditing !== editing) {
    setPrevEditing(editing);
    setLocalIndex(block.selectedImageIndex || 0);
  }
  // A stored index past the end (a picture removed since) shows the last
  // picture, never none — no picture would be "visible", the box would stay
  // empty and nothing would ever warm the others up.
  const activeIndex = Math.min(localIndex, lastIndex);
  // The picture a visitor sees first, read the same way: the one the "รูปแรก" badge is on.
  const firstIndex = Math.min(block.selectedImageIndex || 0, lastIndex);

  // Edit mode's buttons. Each hands the page the change (galleryEdits.ts) and moves the preview to
  // where the picture it was about now is. Only the screen changes: a picture taken off with ✕ is
  // offered for deletion from Cloudinary after "บันทึก", when the page no longer shows it — asking
  // now could delete a picture the saved page still has (a cancelled edit).
  const movePicture = (idx: number, direction: "left" | "right") => {
    onUpdateBlock(block.id, moveGalleryPicture(block, idx, direction));
    setLocalIndex(direction === "left" ? idx - 1 : idx + 1);
  };
  const makePictureFirst = (idx: number) => {
    onUpdateBlock(block.id, makeGalleryPictureFirst(block, idx));
    setLocalIndex(0);
  };
  const removePicture = (idx: number) => {
    onUpdateBlock(block.id, removeGalleryPicture(block, idx));
    setLocalIndex(previewIndexAfterRemove(activeIndex, idx, images.length - 1));
  };

  // What the admin wrote for picture `i` — its alt text for visitors; the old alt text when nothing.
  const description = (i: number): unknown => (Array.isArray(block.imageAlts) ? block.imageAlts[i] : undefined);
  const altOf = (i: number, fallback: string) => pictureAlt(description(i), fallback);
  const shownDescription = description(activeIndex);

  // Picking a thumbnail must show its picture at once. The big box used to
  // hold ONE <img> whose src changed on click, so the large size of a picture
  // was first requested at that moment (only its 96px thumbnail had been
  // fetched) — plus, the first time, Cloudinary making that size — and the box
  // sat on the loading skeleton every time. Now every picture has its own
  // large <img> in the box, stacked, and only the chosen one is visible: a
  // click just changes which one shows.
  //
  // The others are mounted only once the visible one has loaded (or the
  // visitor reaches for the gallery), so they never compete with the first
  // picture — the page's LCP when the gallery opens the page — and the
  // server-rendered HTML still carries the chosen picture alone. `lazy` keeps
  // a gallery far down the page from fetching them before it is near.
  //
  // A visitor whose browser asks to save data (Save-Data / Lite mode) gets no
  // background loading: each picture is fetched when picked, as before.
  const [warm, setWarm] = useState(false);
  const warmUp = () => {
    if (!browserSavesData()) setWarm(true);
  };
  const [initialIndex] = useState(activeIndex);
  const mainSizes = columnSizes("(max-width: 1023px) 100vw", (column) => column - 32);

  // The full-screen viewer. Not in edit mode: there the picture is being worked on.
  // It is rendered at the foot of this component, beside the big box and not
  // inside it — React events bubble through its portal to the box's own click.
  const t = useT();
  const [viewerOpen, setViewerOpen] = useState(false);
  const enlargeLabel = t(translations.pictureViewer.enlarge);
  const canEnlarge = !editing && images.length > 0;

  return (
    <div className="flex flex-col items-center gap-4 w-full">
      {/* Main Image */}
      <div className="relative w-full flex items-center justify-center bg-gray-50 rounded-lg p-4 min-h-[300px] border border-gray-200">
        {canEnlarge && (
          <button
            type="button"
            data-testid="enlarge-picture"
            onPointerEnter={warmUp}
            onTouchStart={warmUp}
            onClick={() => setViewerOpen(true)}
            className="absolute top-2 right-2 z-10 inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-white/90 px-3 text-sm font-semibold text-gray-800 shadow-md backdrop-blur-sm transition hover:bg-white"
          >
            {ENLARGE_ICON}
            {enlargeLabel}
          </button>
        )}
        {images.length > 0 ? (
          // Shorter on a phone (400px was most of its screen), taller on a
          // wide one, where the column is too.
          <div
            className={`relative w-full h-72 sm:h-100 xl:h-128 ${canEnlarge ? "cursor-zoom-in" : ""}`}
            onPointerEnter={warmUp}
            onTouchStart={warmUp}
            onClick={canEnlarge ? () => setViewerOpen(true) : undefined}
          >
            {images.map((url, idx) => {
              const active = idx === activeIndex;
              if (!active && !warm) return null;
              return (
                <SkeletonImage
                  key={`${idx}-${url}`}
                  src={url}
                  // A hidden picture is not part of the page for a screen
                  // reader: one image, the visible one.
                  alt={active ? altOf(idx, images.length > 1 ? `${imageAlt} – รูปที่ ${idx + 1}` : imageAlt) : ""}
                  aria-hidden={active ? undefined : true}
                  fill
                  sizes={mainSizes}
                  className={`object-contain rounded-lg shadow-sm ${active ? "" : "opacity-0 pointer-events-none"}`}
                  priority={isFirstBlock && idx === initialIndex}
                  loading={isFirstBlock && idx === initialIndex ? undefined : "lazy"}
                  fetchPriority={active ? undefined : "low"}
                  onLoad={active ? warmUp : undefined}
                  onError={active ? warmUp : undefined}
                />
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-gray-400">
            {uploadingBlockId === block.id ? (
              <div className="flex flex-col items-center">
                <svg className="animate-spin h-8 w-8 text-orange-500 mb-2" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                <span className="text-sm">กำลังอัปโหลด...</span>
              </div>
            ) : (
              <span>ยังไม่มีรูปภาพ</span>
            )}
          </div>
        )}
      </div>

      {/* Edit mode: what the picture in the big box shows, in the admin's words (its alt text). */}
      {editing && images.length > 0 && (
        <PictureDescriptionField
          label={`คำอธิบายรูปที่ ${activeIndex + 1}`}
          value={typeof shownDescription === "string" ? shownDescription : ""}
          onChange={(text) => onUpdateBlock(block.id, setGalleryPictureAlt(block, activeIndex, text))}
        />
      )}

      {/* Thumbnails */}
      {images.length > 0 && (
        <div className="flex flex-wrap gap-3 justify-center w-full p-2">
          {images.map((url, idx) => (
            // Edit mode: a tile — the picture (96 px at every width), then its buttons.
            <div
              key={idx}
              className={editing ? "relative flex w-24 flex-col items-center gap-1" : "relative group"}
              data-testid={editing ? "gallery-tile" : undefined}
            >
              <div
                className={`relative ${editing ? "w-24 h-24" : "w-16 h-16 sm:w-24 sm:h-24"} rounded-md overflow-hidden border-4 cursor-pointer ${activeIndex === idx ? "border-orange-500 shadow-md" : "border-transparent"
                  } hover:border-orange-300 transition-all`}
                onClick={() => setLocalIndex(idx)}
                onPointerEnter={warmUp}
                onTouchStart={warmUp}
              >
                <SkeletonImage
                  src={url}
                  alt={altOf(idx, `${imageAlt} – รูปที่ ${idx + 1}`)}
                  fill
                  sizes="96px"
                  className="object-cover"
                />
                {editing && idx === firstIndex && (
                  <span className="pointer-events-none absolute left-0 top-0 z-10 rounded-br-md bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                    รูปแรก
                  </span>
                )}
              </div>
              {editing && (
                <>
                  <div className="flex items-center justify-center gap-1">
                    <button
                      type="button"
                      onClick={() => movePicture(idx, "left")}
                      disabled={idx === 0}
                      title={`เลื่อนรูปที่ ${idx + 1} ไปทางซ้าย`}
                      aria-label={`เลื่อนรูปที่ ${idx + 1} ไปทางซ้าย`}
                      className={TILE_BUTTON_NEUTRAL}
                    >
                      {ARROW_LEFT}
                    </button>
                    <button
                      type="button"
                      onClick={() => movePicture(idx, "right")}
                      disabled={idx === images.length - 1}
                      title={`เลื่อนรูปที่ ${idx + 1} ไปทางขวา`}
                      aria-label={`เลื่อนรูปที่ ${idx + 1} ไปทางขวา`}
                      className={TILE_BUTTON_NEUTRAL}
                    >
                      {ARROW_RIGHT}
                    </button>
                    <button
                      type="button"
                      onClick={() => removePicture(idx)}
                      title={`ลบรูปที่ ${idx + 1}`}
                      aria-label={`ลบรูปที่ ${idx + 1}`}
                      className={TILE_BUTTON_DELETE}
                    >
                      ✕
                    </button>
                  </div>
                  {idx !== firstIndex && (
                    <button
                      type="button"
                      onClick={() => makePictureFirst(idx)}
                      className="w-full rounded-md border border-orange-300 bg-orange-100 px-1 py-1 text-center text-[11px] font-semibold leading-tight text-orange-600 transition hover:bg-orange-200"
                    >
                      ตั้งเป็นรูปแรก
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Upload button for gallery */}
      {editing && images.length < 10 && (
        <button
          onClick={() => onPickGalleryPictures(block.id)}
          disabled={uploadingBlockId === block.id}
          className="px-6 py-2.5 mt-4 text-sm rounded-lg bg-orange-100 text-orange-600 hover:bg-orange-200 transition font-bold border border-orange-300 disabled:opacity-50 flex items-center gap-2 shadow-sm"
        >
          {uploadingBlockId === block.id ? (
            <>
              <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              กำลังอัปโหลด...
            </>
          ) : (
            `➕ เพิ่มรูปภาพ (${images.length}/10)`
          )}
        </button>
      )}

      {viewerOpen && canEnlarge && (
        <PictureViewer
          images={images}
          startIndex={activeIndex}
          alt={imageAlt}
          onClose={(lastIndex) => {
            setViewerOpen(false);
            // The gallery shows the picture last looked at.
            setLocalIndex(Math.min(Math.max(lastIndex, 0), Math.max(images.length - 1, 0)));
          }}
        />
      )}
    </div>
  );
}
