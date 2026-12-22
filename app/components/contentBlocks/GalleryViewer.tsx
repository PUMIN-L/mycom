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

// The full-screen viewer is loaded only when a picture's "ขยายภาพ" is pressed,
// so no visitor downloads it (or its pointer / zoom code) before then.
const PictureViewer = dynamic(() => import("../PictureViewer"), { ssr: false });

/** A gallery block: the big picture, its thumbnails and, in edit mode, the add / remove controls. */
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
  /** Edit mode: the picture shown is the saved `selectedImageIndex`, thumbnails get a ✕, and
   *  the add button shows. View mode keeps the shown picture in this component. */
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
  const [localIndex, setLocalIndex] = useState(block.selectedImageIndex || 0);
  // A stored index past the end (a picture removed since) shows the last
  // picture, never none — no picture would be "visible", the box would stay
  // empty and nothing would ever warm the others up.
  const activeIndex = Math.min(
    editing ? (block.selectedImageIndex || 0) : localIndex,
    Math.max(images.length - 1, 0)
  );

  const setIndex = (idx: number) => {
    if (editing) {
      onUpdateBlock(block.id, { selectedImageIndex: idx });
    } else {
      setLocalIndex(idx);
    }
  };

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
                  alt={active ? (images.length > 1 ? `${imageAlt} – รูปที่ ${idx + 1}` : imageAlt) : ""}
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

      {/* Thumbnails */}
      {images.length > 0 && (
        <div className="flex flex-wrap gap-3 justify-center w-full p-2">
          {images.map((url, idx) => (
            <div key={idx} className="relative group">
              <div
                className={`relative w-16 h-16 sm:w-24 sm:h-24 rounded-md overflow-hidden border-4 cursor-pointer ${activeIndex === idx ? "border-orange-500 shadow-md" : "border-transparent"
                  } hover:border-orange-300 transition-all`}
                onClick={() => setIndex(idx)}
                onPointerEnter={warmUp}
                onTouchStart={warmUp}
              >
                <SkeletonImage
                  src={url}
                  alt={`${imageAlt} – รูปที่ ${idx + 1}`}
                  fill
                  sizes="96px"
                  className="object-cover"
                />
              </div>
              {editing && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    const newUrls = images.filter((_, i) => i !== idx);
                    let newIndex = activeIndex;
                    if (newIndex >= newUrls.length) newIndex = Math.max(0, newUrls.length - 1);
                    // Only the screen changes. The file is offered for deletion from
                    // Cloudinary after "บันทึก", when the page no longer shows it — asking
                    // now could delete a picture the saved page still has (a cancelled edit).
                    onUpdateBlock(block.id, { imageUrls: newUrls, selectedImageIndex: newIndex });
                  }}
                  className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-6 h-6 flex items-center justify-center text-xs opacity-0 group-hover:opacity-100 transition-opacity shadow-sm font-bold"
                >
                  ✕
                </button>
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
