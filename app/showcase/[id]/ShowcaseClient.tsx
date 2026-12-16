"use client";
import { useState, useRef, useEffect, useMemo } from "react";
import AdminHomeButton from "../../components/AdminHomeButton";
import { useRouter } from "next/navigation";
import Link from "next/link";
import SkeletonImage from "../../components/SkeletonImage";
import dynamic from "next/dynamic";
import { useAuth } from "../../context/AuthContext";
import { useLanguage, useT } from "../../i18n/LanguageContext";
import { translations } from "../../i18n/translations";
import { localize } from "../../lib/localize";
import { showcasePageTitle } from "../../lib/showcaseSeo";
import Navbar from "../../components/Navbar";
import Footer from "../../components/Footer";
import ColorPickerDropdown from "../../components/ColorPickerDropdown";
import Toast from "../../components/Toast";
import type { OrphanedImage } from "../../components/ImageDeleteConfirmDialog";
import { stripHtml, htmlToText } from "../../lib/stripHtml";
import { escapeHtmlText, richTextHtml, richTextInline, htmlToTextLines } from "../../lib/richTextDisplay";
import type { ContentBlock, Supplier } from "../../lib/types";
import SupplierInfo from "../../components/SupplierInfo";
import type { SearchableDropdownOption } from "../../components/SearchableDropdown";
import YoutubeEmbed from "../../components/YoutubeEmbed";
import ResponsiveImage from "../../components/ResponsiveImage";
import { uploadFormData } from "../../lib/uploadClient";
import { errorMessageOf } from "../../lib/apiErrorMessage";
import { browserSavesData } from "../../lib/browserSavesData";
import { smallPictureSize, smallPictureWarning, type PictureSize } from "../../lib/pictureSize";

// The full-screen viewer is loaded only when a picture's "ขยายภาพ" is pressed,
// so no visitor downloads it (or its pointer / zoom code) before then.
const PictureViewer = dynamic(() => import("../../components/PictureViewer"), { ssr: false });

// These are only ever rendered inside admin-only states (isEditing,
// showDeleteContentConfirm, pendingDeleteBlock, orphanedImages) that stay
// false/empty for anonymous visitors — loading them via next/dynamic keeps
// the rich-text editor (Quill), its CSS, and these dialogs out of the JS
// every public showcase pageview has to download.
const RichTextEditor = dynamic(() => import("../../components/RichTextEditor"), { ssr: false });
const BlockRangeControl = dynamic(() => import("../../components/BlockRangeControl"), { ssr: false });
const ConfirmDialog = dynamic(() => import("../../components/ConfirmDialog"), { ssr: false });
const ImageDeleteConfirmDialog = dynamic(() => import("../../components/ImageDeleteConfirmDialog"), { ssr: false });
// Same reasoning: both dropdowns below (product link, image position) live
// behind `isEditing`, which is false for every anonymous visitor — so the
// component and its portal code never reach the public bundle. The
// `SearchableDropdownOption` import above is type-only, erased at build time.
const SearchableDropdown = dynamic(() => import("../../components/SearchableDropdown"), { ssr: false });

interface ContentData {
  id: string;
  title: string;
  blocks: ContentBlock[];
  createdAt: string;
  productId?: string | null;
}

// Sibling contents list (no blocks) — used only for "Other Contents" and the
// edit-mode product-link check.
interface ContentMeta {
  id: string;
  title: string;
  createdAt: string;
  productId?: string | null;
}

// Exported so page.tsx projects its rows to EXACTLY these fields. The server
// used to pass full product rows (three languages of description, image,
// flags…) — structural typing allowed it, and every extra field was serialized
// into every visitor's page even though nothing here reads it.
export interface ProductItem {
  id: string;
  categoryId: number;
  title_th: string;
  title_en: string;
  title_zh: string;
}

export interface ProductCategory {
  id: number;
  name_th: string;
  name_en: string;
  name_zh: string;
}

/** One card in "สินค้าที่เกี่ยวข้อง": another product, linking to its own
 *  content page. Projected by page.tsx to exactly these fields. */
export interface RelatedItem {
  contentId: string;
  image: string;
  title_th: string;
  title_en: string;
  title_zh: string;
}

/** The linked product's category page, for "ดูสินค้าทั้งหมดในหมวด …". */
export interface RelatedCategory {
  path: string;
  name_th: string;
  name_en: string;
  name_zh: string;
}

interface ShowcaseClientProps {
  initialContent: ContentData;
  initialAllContents: ContentMeta[];
  initialProducts: ProductItem[];
  initialCategories: ProductCategory[];
  relatedItems?: RelatedItem[];
  relatedCategory?: RelatedCategory | null;
  companyInfo: { email: string; phone: string; address: string };
  /** Server-read maintenance flag, forwarded to Footer so the contact block is
   * already hidden in the first paint rather than after a client fetch. */
  maintenanceOn: boolean;
  /** Whether the server rendered the admin's copy (Draft Mode + a session —
   * every product for the edit picker) or the cached visitor's copy. */
  adminView: boolean;
}

/**
 * PROJECT RULE — every dropdown is `SearchableDropdown`, never a native
 * `<select>` (AGENTS.md / ARCHITECTURE.md §11). A native one is painted by the
 * OPERATING SYSTEM, so on a dark-mode machine it opens as a dark grey popup in
 * the middle of this white page.
 *
 * Two fixed options, so `searchable={false}`. The values stay the exact strings
 * `ContentBlock.imagePosition` has always held ("left" / "right") — they are
 * written straight into the blocks JSON this page saves.
 *
 * The twin of this control is in `app/create-content/page.tsx`; the two edit the
 * same field of the same blocks, so they must stay identical.
 */
const IMAGE_POSITION_OPTIONS: SearchableDropdownOption[] = [
  { value: "right", label: "รูปอยู่ขวา" },
  { value: "left", label: "รูปอยู่ซ้าย" },
];

/** The unpicked state of the product dropdown. Kept as a real (disabled) option
 * rather than only a placeholder so it renders in the list exactly like the
 * native `<option value="" disabled>` it replaces: visible, never re-selectable
 * once a product has been chosen. `handleSaveEdit` is what actually enforces
 * the field (it toasts "กรุณาเลือก Product…" and refuses to save on ""). */
const PRODUCT_PLACEHOLDER = "-- กรุณาเลือก Product --";

// ─── helpers ──────────────────────────────────────────────────────────────────



// ── The content column, and image `sizes` worked from it ───────────────────
// The page used to be one max-w-4xl column (864px of content) on every screen,
// which left a large monitor mostly empty. It now widens with the screen, up
// to the 1280px the rest of the site uses (.section-wrapper):
//   lg  max-w-5xl  1024 − 2×64 padding =  896px
//   xl  max-w-6xl  1152 − 128          = 1024px
//   2xl max-w-7xl  1280 − 128          = 1152px
// Every image `sizes` below comes from these, so the browser asks Cloudinary
// for a photo as wide as it is shown. Fixed widths from the old column would
// have fetched one too small, and blurred it.
const COLUMN_PX = { lg: 1024 - 128, xl: 1152 - 128, xxl: 1280 - 128 } as const;

/** `sizes` for an image: `small` below lg, then `px(column)` at each width. */
function columnSizes(small: string, px: (column: number) => number): string {
  const at = (column: number) => `${Math.round(px(column))}px`;
  return `${small}, (max-width: 1279px) ${at(COLUMN_PX.lg)}, (max-width: 1535px) ${at(COLUMN_PX.xl)}, ${at(COLUMN_PX.xxl)}`;
}

/** A picture's own "ขยายภาพ" button, the same look on every picture: round, icon only. */
const ENLARGE_ICON = (
  <svg aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4" />
  </svg>
);

function GalleryViewer({
  block,
  isEditing,
  updateBlock,
  uploadingBlockId,
  setGalleryUploadingId,
  galleryInputRef,
  contentId,
  onImageOrphaned,
  isFirstBlock,
  imageAlt,
}: {
  block: ContentBlock;
  isEditing: boolean;
  updateBlock: (id: string, updates: Partial<ContentBlock>) => void;
  uploadingBlockId: string | null;
  setGalleryUploadingId: (id: string) => void;
  galleryInputRef: React.RefObject<HTMLInputElement | null>;
  contentId: string;
  onImageOrphaned?: (url: string, reason: string) => void;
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
    isEditing ? (block.selectedImageIndex || 0) : localIndex,
    Math.max(images.length - 1, 0)
  );

  const setIndex = (idx: number) => {
    if (isEditing) {
      updateBlock(block.id, { selectedImageIndex: idx });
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
  const canEnlarge = !isEditing && images.length > 0;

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
              {isEditing && (
                <button
                  onClick={async (e) => {
                    e.stopPropagation();
                    const newUrls = images.filter((_, i) => i !== idx);
                    let newIndex = activeIndex;
                    if (newIndex >= newUrls.length) newIndex = Math.max(0, newUrls.length - 1);
                    updateBlock(block.id, { imageUrls: newUrls, selectedImageIndex: newIndex });
                    // Queue for confirmation dialog instead of auto-deleting
                    if (url.includes("cloudinary.com") && onImageOrphaned) {
                      onImageOrphaned(url, "ลบรูปจากแกลเลอรี");
                    }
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
      {isEditing && images.length < 10 && (
        <button
          onClick={() => {
            setGalleryUploadingId(block.id);
            galleryInputRef.current?.click();
          }}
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

// ─── Main Component ───────────────────────────────────────────────────────────
export default function ShowcaseClient({
  initialContent,
  initialAllContents,
  initialProducts,
  initialCategories,
  relatedItems = [],
  relatedCategory = null,
  companyInfo,
  maintenanceOn,
  adminView,
}: ShowcaseClientProps) {
  const router = useRouter();
  const { lang } = useLanguage();
  const t = useT();
  const { isLoggedIn, isLoading: authLoading } = useAuth();

  // A copy rendered for the other kind of viewer: the cached visitor's copy
  // shown to an admin (prefetched before logging in, or what a session
  // without Draft Mode got before /api/auth/me gave it back), or an admin's
  // copy kept in this tab's router cache after logging out. Render this page
  // again, once, for whoever is looking — page.tsx keys this component on the
  // copy, so the fresh data reseeds the state below. Checked once per mount,
  // when the login check has settled: logging out ON this page is not a
  // reason (the logout already navigates away), and a refresh that comes back
  // the same (Draft Mode cookie refused) does not remount, so it cannot loop.
  const checkedViewer = useRef(false);
  useEffect(() => {
    if (authLoading || checkedViewer.current) return;
    checkedViewer.current = true;
    if (isLoggedIn !== adminView) router.refresh();
  }, [authLoading, isLoggedIn, adminView, router]);

  // Seeded from server-fetched data (no client loading spinner / waterfall).
  const [content, setContent] = useState<ContentData>(initialContent);
  const [allContents, setAllContents] = useState<ContentMeta[]>(initialAllContents);

  // Edit mode
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(initialContent.title);
  const [editBlocks, setEditBlocks] = useState<ContentBlock[]>(initialContent.blocks);
  // Mirror the latest blocks in a ref so async handlers (image upload/delete)
  // that also persist to the DB read the up-to-date list — not a stale snapshot
  // captured before the user kept typing during the upload.
  const editBlocksRef = useRef(editBlocks);
  useEffect(() => {
    editBlocksRef.current = editBlocks;
  }, [editBlocks]);
  const [editProductId, setEditProductId] = useState<string>(initialContent.productId ?? "");
  const [saving, setSaving] = useState(false);

  const [allProducts, setAllProducts] = useState<ProductItem[]>(initialProducts);
  const [allCategories, setAllCategories] = useState<ProductCategory[]>(initialCategories);

  /**
   * The product list, flattened for `SearchableDropdown`.
   *
   * `SearchableDropdown` has no `<optgroup>`, so the category that used to be
   * the group heading becomes each row's `subLabel` — the products keep the
   * exact same ORDER (category by category, products in API order within a
   * category), the same values (`p.id`, "" for the unpicked state), the same
   * disabled rows and the same label text as the native `<select>` had.
   *
   * EDIT MODE ONLY: the dropdown itself renders behind `isEditing`, so this
   * builds nothing at all for the anonymous visitors this page also serves.
   */
  const productOptions = useMemo<SearchableDropdownOption[]>(() => {
    if (!isEditing) return [];
    return [
      { value: "", label: PRODUCT_PLACEHOLDER, disabled: true },
      ...allCategories.flatMap((cat) =>
        allProducts
          .filter((p) => p.categoryId === cat.id)
          .map((p) => {
            // Already linked to a DIFFERENT content → not pickable (this
            // content's own product stays selectable).
            const isLinked = allContents.some(
              (c) => c.productId === p.id && c.id !== content.id
            );
            const title = stripHtml(p.title_en);
            return {
              value: p.id,
              label: isLinked ? `${title} (มี Content แล้ว)` : title,
              subLabel: stripHtml(cat.name_en),
              disabled: isLinked,
            };
          })
      ),
    ];
  }, [isEditing, allCategories, allProducts, allContents, content.id]);

  // Delete content confirm
  const [showDeleteContentConfirm, setShowDeleteContentConfirm] = useState(false);
  const [deletingContent, setDeletingContent] = useState(false);
  const [orphanedImages, setOrphanedImages] = useState<OrphanedImage[]>([]);

  // Delete block confirm
  const [pendingDeleteBlock, setPendingDeleteBlock] = useState<ContentBlock | null>(null);

  // Toast
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" | "warning" } | null>(null);

  // The full-screen viewer of an `image` / `text-image` block's picture (a
  // gallery opens its own, and remembers the picture last looked at). Rendered
  // at the foot of this component, outside every element with a click of its own.
  const [viewerPicture, setViewerPicture] = useState<string | null>(null);
  const enlargeLabel = t(translations.pictureViewer.enlarge);

  // Image upload refs
  const fileInputRef = useRef<HTMLInputElement>(null);    // for replacing existing image
  const addImageFileRef = useRef<HTMLInputElement>(null); // for adding new image block
  const galleryInputRef = useRef<HTMLInputElement>(null); // for gallery
  const [galleryUploadingId, setGalleryUploadingId] = useState<string | null>(null);
  const [replacingBlockId, setReplacingBlockId] = useState<string | null>(null);
  const [uploadingBlockId, setUploadingBlockId] = useState<string | null>(null);
  const [addingImage, setAddingImage] = useState(false);

  // The timer is kept so the NEXT toast can clear it: otherwise an older toast's
  // timer would take a newer one away early — a warning, kept for 8 seconds,
  // would vanish at the 3 seconds of the success toast before it.
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function showToast(message: string, type: "success" | "error" | "warning") {
    setToast({ message, type });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), type === "warning" ? 8000 : 3000);
  }
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    []
  );

  /**
   * The toast after a picture upload was saved: the usual words in green — or,
   * when a picture just uploaded is small, ONE amber toast with the usual words
   * and the warning, kept longer. `sizes` is one entry per file uploaded.
   */
  function showUploadedToast(done: string, sizes: (PictureSize | null)[]) {
    const warning = smallPictureWarning(sizes);
    if (warning) showToast(`${done} — ${warning}`, "warning");
    else showToast(done, "success");
  }

  // The admin's window of the suppliers this product comes from.
  const [showSuppliersModal, setShowSuppliersModal] = useState(false);
  const [productSuppliers, setProductSuppliers] = useState<Supplier[]>([]);
  const [loadingSuppliers, setLoadingSuppliers] = useState(false);
  // A failed load is not "no suppliers": it used to say ไม่มีผู้ผลิตที่
  // เชื่อมโยง (or keep the last product's list) when the fetch had failed.
  const [suppliersFailed, setSuppliersFailed] = useState(false);
  const [suppliersLoadKey, setSuppliersLoadKey] = useState(0);
  /** Opens the window — or loads it again — starting from a clean slate. */
  const loadProductSuppliers = () => {
    setShowSuppliersModal(true);
    setLoadingSuppliers(true);
    setSuppliersFailed(false);
    setProductSuppliers([]);
    setSuppliersLoadKey((k) => k + 1);
  };
  const closeSuppliersModal = () => setShowSuppliersModal(false);

  useEffect(() => {
    if (!showSuppliersModal || !content.productId) return;
    let cancelled = false;
    Promise.all([fetch(`/api/products/${content.productId}`), fetch("/api/suppliers")])
      .then(async ([productRes, suppliersRes]) => {
        if (!productRes.ok || !suppliersRes.ok) throw new Error(`suppliers ${productRes.status}/${suppliersRes.status}`);
        const [product, allSuppliers] = await Promise.all([productRes.json(), suppliersRes.json()]);
        if (!Array.isArray(allSuppliers)) throw new Error("suppliers: not a list");
        const ids: string[] = Array.isArray(product?.supplierIds) ? product.supplierIds : [];
        if (!cancelled) setProductSuppliers((allSuppliers as Supplier[]).filter((s) => ids.includes(s.id)));
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setSuppliersFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoadingSuppliers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showSuppliersModal, content.productId, suppliersLoadKey]);

  // Escape closes it, as on every other admin window.
  useEffect(() => {
    if (!showSuppliersModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowSuppliersModal(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showSuppliersModal]);

  // ── Delete whole content ───────────────────────────────────────────────────
  async function handleDeleteContent() {
    setDeletingContent(true);
    try {
      const res = await fetch(`/api/contents/${content.id}`, { method: "DELETE" });
      if (res.ok) {
        const data = await res.json();
        // Show image deletion confirmation dialog if there are orphaned images
        if (data.orphanedImages?.length > 0) {
          setOrphanedImages(data.orphanedImages.map((url: string) => ({
            url,
            reason: "ลบ content"
          })));
          showToast("ลบ content สำเร็จ", "success");
        } else {
          showToast("ลบ content สำเร็จ", "success");
          setTimeout(() => router.push("/adminpanel"), 1200);
        }
      } else {
        showToast("เกิดข้อผิดพลาดในการลบ", "error");
      }
    } catch {
      showToast("เกิดข้อผิดพลาดในการลบ", "error");
    } finally {
      setDeletingContent(false);
      setShowDeleteContentConfirm(false);
    }
  }

  const [isDeletingBlock, setIsDeletingBlock] = useState(false);

  // ── Delete single block ────────────────────────────────────────────────────
  async function handleDeleteBlock(block: ContentBlock) {
    setIsDeletingBlock(true);
    // Snapshot for the rollback below: the removal is applied optimistically,
    // and a failed save must not leave the block missing from the screen while
    // it is still in the database.
    const blocksBeforeDelete = editBlocksRef.current;
    try {
      // Remove from edit blocks immediately (from the latest list)
      const newBlocks = blocksBeforeDelete.filter((b) => b.id !== block.id);
      setEditBlocks(newBlocks);

      // Collect images for confirmation dialog instead of auto-deleting
      const blockOrphanedImages: OrphanedImage[] = [];
      if (block.type === "image" && block.imageUrl) {
        blockOrphanedImages.push({ url: block.imageUrl, reason: "ลบบล็อกรูปภาพ" });
      }
      if (block.type === "gallery" && block.imageUrls) {
        for (const url of block.imageUrls) {
          blockOrphanedImages.push({ url, reason: "ลบบล็อกแกลเลอรี" });
        }
      }

      // Persist update to DB
      await saveBlocks(newBlocks);

      if (blockOrphanedImages.length > 0) {
        setOrphanedImages(blockOrphanedImages);
        showToast("ลบบล็อกแล้ว — กรุณายืนยันการลบรูปจาก Cloudinary", "success");
      } else {
        showToast("ลบข้อความแล้ว", "success");
      }
    } catch (err) {
      setEditBlocks(blocksBeforeDelete);
      showToast(
        err instanceof Error && err.message
          ? `ลบบล็อกไม่สำเร็จ: ${err.message}`
          : "เกิดข้อผิดพลาดในการลบบล็อก",
        "error"
      );
    } finally {
      setIsDeletingBlock(false);
      setPendingDeleteBlock(null);
    }
  }

  // ── Save (PUT) ─────────────────────────────────────────────────────────────
  // THROWS on any non-OK response. Every caller (delete, reorder, image
  // replace, add image, gallery upload) awaits this inside a try/catch that
  // shows a Thai error toast, and then shows a SUCCESS toast on the next line —
  // so swallowing a non-OK response here reported a failed save as a save that
  // worked. The expired-session case is the one that bites: requireAuth()
  // answers 401, the screen says the block moved/was deleted, and the change is
  // gone on the next reload with nothing to tell the admin it never happened.
  async function saveBlocks(blocks: ContentBlock[]) {
    if (!content) return;
    const res = await fetch(`/api/contents/${content.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: editTitle, blocks }),
    });
    if (!res.ok) {
      // 401 first: requireAuth() answers the English "Unauthorized", and the
      // admin reading this toast reads Thai. Every other status carries the
      // route's own Thai fallback message in `error`.
      const body = await res.json().catch(() => null);
      const reason =
        res.status === 401
          ? "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง"
          : body && typeof body.error === "string" && body.error
            ? body.error
            : "บันทึกไม่สำเร็จ";
      throw new Error(reason);
    }
    // Image/gallery/block operations auto-persist immediately. Keep the
    // `content` baseline in sync with what was just saved so that Cancel
    // (which resets editTitle/editBlocks from `content`) can't make the UI
    // "revert" a change that already lives in the DB — otherwise the view and
    // the database diverge.
    //
    // The baseline is the SERVER's copy (as handleSaveEdit already does), not
    // our local title/blocks: view mode renders `content` as HTML, and local
    // editor output has not been through the server's sanitizer — it can
    // carry markup (e.g. from pasted content) that the stored copy does not.
    // A reply that is not a content row leaves the baseline alone rather
    // than fall back to the unsanitized local copy.
    const saved = await res.json().catch(() => null);
    if (saved && typeof saved === "object" && Array.isArray(saved.blocks)) {
      setContent(saved);
    }
  }

  async function handleSaveEdit() {
    if (!content) return;
    if (!editTitle.trim()) {
      showToast("Title cannot be empty", "error");
      return;
    }
    // Same limit, counted the same way, as the create form and the server
    // (lib/richTextLimits.ts): characters of TEXT, formatting not counted.
    if (stripHtml(editTitle).length > 255) {
      showToast("หัวข้อคอนเทนต์ต้องมีความยาวไม่เกิน 255 ตัวอักษร", "error");
      return;
    }
    if (!editProductId) {
      showToast("กรุณาเลือก Product ที่จะผูกกับ Content นี้", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/contents/${content.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: editTitle, blocks: editBlocks, productId: editProductId || null }),
      });
      if (res.ok) {
        const updated = await res.json();
        setContent(updated);
        setIsEditing(false);
        showToast("บันทึกสำเร็จ", "success");
      } else {
        // The server says why (a title over 255 characters is refused, not
        // cut) — show that, as saveBlocks does.
        const body = await res.json().catch(() => null);
        showToast(
          res.status === 401
            ? "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง"
            : body && typeof body.error === "string" && body.error
              ? body.error
              : "บันทึกไม่สำเร็จ",
          "error"
        );
      }
    } catch {
      showToast("เกิดข้อผิดพลาด", "error");
    } finally {
      setSaving(false);
    }
  }

  // ── Replace image in a block ───────────────────────────────────────────────
  async function handleReplaceImage(blockId: string, file: File) {
    setUploadingBlockId(blockId);
    // Measured while the file uploads (never rejects, never holds the upload up).
    const sizeCheck = smallPictureSize(file);
    try {
      // Collect old image for confirmation dialog (don't auto-delete)
      const oldBlock = editBlocksRef.current.find((b) => b.id === blockId);
      const oldImageUrl = oldBlock?.imageUrl;

      // Upload new image
      const formData = new FormData();
      formData.append("file", file);
      const uploadRes = await uploadFormData(formData);
      if (!uploadRes.ok) {
        // The reason the answer carries (too big, session ended…); the old words if it has none.
        showToast(await errorMessageOf(uploadRes, "อัปโหลดรูปใหม่ไม่สำเร็จ"), "error");
        return;
      }
      const { url } = await uploadRes.json();

      // Merge into the LATEST blocks (so text typed during the upload isn't
      // lost), then persist that same version. The snapshot is taken here, one
      // line before the optimistic write, so a failed save can put the old
      // picture back instead of leaving a new one on screen that the database
      // never accepted.
      const blocksBeforeReplace = editBlocksRef.current;
      const newBlocks = blocksBeforeReplace.map((b) =>
        b.id === blockId ? { ...b, imageUrl: url } : b
      );
      setEditBlocks(newBlocks);
      try {
        await saveBlocks(newBlocks);
      } catch (err) {
        setEditBlocks(blocksBeforeReplace);
        throw err;
      }
      showUploadedToast("เปลี่ยนรูปสำเร็จ", [await sizeCheck]);

      // Show confirmation dialog for old image
      if (oldImageUrl && oldImageUrl.includes("cloudinary.com")) {
        setOrphanedImages([{ url: oldImageUrl, reason: "เปลี่ยนรูปในบล็อก" }]);
      }
    } catch (err) {
      showToast(
        err instanceof Error && err.message
          ? `เปลี่ยนรูปไม่สำเร็จ: ${err.message}`
          : "เกิดข้อผิดพลาดในการเปลี่ยนรูป",
        "error"
      );
    } finally {
      setUploadingBlockId(null);
      setReplacingBlockId(null);
    }
  }

  // ── Text block edit ────────────────────────────────────────────────────────
  function updateBlock(blockId: string, updates: Partial<ContentBlock>) {
    setEditBlocks((prev) =>
      prev.map((b) => (b.id === blockId ? { ...b, ...updates } : b))
    );
  }

  // ── Reorder blocks ─────────────────────────────────────────────────────────
  // Persists immediately (like delete) rather than waiting for "บันทึก" —
  // order is a structural change, not in-progress text, so there's nothing to
  // lose by saving it right away.
  async function moveBlock(id: string, direction: "up" | "down") {
    const prev = editBlocksRef.current;
    const index = prev.findIndex((b) => b.id === id);
    const swapIndex = direction === "up" ? index - 1 : index + 1;
    if (index === -1 || swapIndex < 0 || swapIndex >= prev.length) return;

    const newBlocks = [...prev];
    [newBlocks[index], newBlocks[swapIndex]] = [newBlocks[swapIndex], newBlocks[index]];
    setEditBlocks(newBlocks);
    try {
      await saveBlocks(newBlocks);
    } catch (err) {
      // Put the order back. The swap was applied optimistically, so leaving it
      // on screen after a failed save shows an order the database does not
      // have — the admin would only find out on the next reload.
      setEditBlocks(prev);
      showToast(
        err instanceof Error && err.message
          ? `เรียงลำดับบล็อกไม่สำเร็จ: ${err.message}`
          : "เกิดข้อผิดพลาดในการเรียงลำดับบล็อก",
        "error"
      );
    }
  }

  const scrollToBlock = (id: string) => {
    setTimeout(() => {
      document.getElementById(`block-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
  };

  // ── Add new text block ────────────────────────────────────────────────────
  function addTextBlock() {
    const newBlock: ContentBlock = {
      id: crypto.randomUUID(),
      type: "text",
      content: "",
      fontSize: "16",
      fontWeight: "400",
      textAlign: "left",
      textColor: "#111827",
    };
    setEditBlocks((prev) => [...prev, newBlock]);
    scrollToBlock(newBlock.id);
  }

  // ── Add new text-image block ───────────────────────────────────────────────
  function addTextImageBlock() {
    const newBlock: ContentBlock = {
      id: crypto.randomUUID(),
      type: "text-image",
      content: "Edit this text",
      imageUrl: "",
      imagePosition: "right",
      fontSize: "16",
      fontWeight: "400",
      textAlign: "left",
      textColor: "#111827",
    };
    setEditBlocks((prev) => [...prev, newBlock]);
    scrollToBlock(newBlock.id);
  }

  // ── Add new image block ────────────────────────────────────────────────────
  async function handleAddImage(file: File) {
    setAddingImage(true);
    const sizeCheck = smallPictureSize(file);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const uploadRes = await uploadFormData(formData);
      if (!uploadRes.ok) {
        showToast(await errorMessageOf(uploadRes, "อัปโหลดรูปไม่สำเร็จ"), "error");
        return;
      }
      const { url } = await uploadRes.json();
      const newBlock: ContentBlock = {
        id: crypto.randomUUID(),
        type: "image",
        imageUrl: url,
      };
      // Snapshot before the optimistic append, so a save the server refused
      // takes the block back off the screen rather than leaving a picture the
      // admin would only discover was missing on his next reload.
      const blocksBeforeAdd = editBlocksRef.current;
      const newBlocks = [...blocksBeforeAdd, newBlock];
      setEditBlocks(newBlocks);
      try {
        await saveBlocks(newBlocks);
      } catch (err) {
        setEditBlocks(blocksBeforeAdd);
        throw err;
      }
      scrollToBlock(newBlock.id);
      showUploadedToast("เพิ่มรูปภาพสำเร็จ", [await sizeCheck]);
    } catch (err) {
      showToast(
        err instanceof Error && err.message
          ? `เพิ่มรูปไม่สำเร็จ: ${err.message}`
          : "เกิดข้อผิดพลาดในการเพิ่มรูป",
        "error"
      );
    } finally {
      setAddingImage(false);
    }
  }

  async function handleGalleryUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || !galleryUploadingId) return;

    const block = editBlocksRef.current.find(b => b.id === galleryUploadingId);
    if (!block) return;

    const currentCount = block.imageUrls?.length || 0;
    const filesArray = Array.from(files);

    if (currentCount + filesArray.length > 10) {
      showToast("สามารถเพิ่มรูปได้ไม่เกิน 10 รูป", "error");
      return;
    }

    setUploadingBlockId(galleryUploadingId);
    // Each file measured while they upload (never rejects, never holds an upload up).
    const sizeChecks = filesArray.map((file) => smallPictureSize(file));

    try {
      const uploadPromises = filesArray.map(async (file) => {
        const formData = new FormData();
        formData.append("file", file);
        const uploadRes = await uploadFormData(formData);
        // The catch below says "…ไม่สำเร็จ: {message}", so the message is the reason.
        if (!uploadRes.ok) throw new Error(await errorMessageOf(uploadRes, "กรุณาลองใหม่อีกครั้ง"));
        const data = await uploadRes.json();
        return data.url;
      });

      const uploadedUrls = await Promise.all(uploadPromises);

      // Same snapshot-then-restore as the other optimistic writes on this
      // screen: a gallery that shows six pictures while the database holds
      // four is the divergence this whole change exists to stop.
      const blocksBeforeGallery = editBlocksRef.current;
      const newBlocks = blocksBeforeGallery.map(b =>
        b.id === galleryUploadingId ? { ...b, imageUrls: [...(b.imageUrls || []), ...uploadedUrls] } : b
      );
      setEditBlocks(newBlocks);
      try {
        await saveBlocks(newBlocks);
      } catch (err) {
        setEditBlocks(blocksBeforeGallery);
        throw err;
      }
      showUploadedToast("เพิ่มรูปลงแกลลอรี่สำเร็จ", await Promise.all(sizeChecks));
    } catch (err) {
      showToast(
        err instanceof Error && err.message
          ? `เพิ่มรูปลงแกลลอรี่ไม่สำเร็จ: ${err.message}`
          : "เกิดข้อผิดพลาดในการอัปโหลดรูปภาพ",
        "error"
      );
    } finally {
      setUploadingBlockId(null);
      setGalleryUploadingId(null);
      if (galleryInputRef.current) galleryInputRef.current.value = "";
    }
  }

  function addGalleryBlock() {
    const newBlock: ContentBlock = {
      id: crypto.randomUUID(),
      type: "gallery",
      imageUrls: [],
      selectedImageIndex: 0,
    };
    setEditBlocks((prev) => [...prev, newBlock]);
    scrollToBlock(newBlock.id);
  }

  // ── Add new YouTube block ──────────────────────────────────────────────────
  function addYoutubeBlock() {
    const newBlock: ContentBlock = {
      id: crypto.randomUUID(),
      type: "youtube",
      youtubeUrl: "",
    };
    setEditBlocks((prev) => [...prev, newBlock]);
    scrollToBlock(newBlock.id);
  }

  const displayBlocks = isEditing ? editBlocks : content.blocks;

  // Alt text for this page's images: what the page is about — the content
  // title plus its product's names (lib/showcaseSeo.ts) — rather than the
  // "Content" / "Main Gallery" it used to be. Image search reads it, and so
  // does a screen reader.
  const linkedProductItem = allProducts.find((p) => p.id === content.productId);
  const imageAlt =
    showcasePageTitle(content.title, linkedProductItem) ||
    "Profin Lab Scale";

  return (
    <>
      <Navbar />
      <div className="min-h-screen bg-white pt-25">
        {/* ── Toast ── */}
        {toast && <Toast message={toast.message} type={toast.type} />}

        {/* ── Confirm delete content ── */}
        {showDeleteContentConfirm && (
          <ConfirmDialog
            message={`ต้องการลบ "${content.title}" ใช่ไหม? รูปภาพทั้งหมดใน Content นี้จะถูกลบออกจาก Cloudinary ด้วย`}
            onConfirm={handleDeleteContent}
            onCancel={() => setShowDeleteContentConfirm(false)}
            loading={deletingContent}
          />
        )}

        {/* ── Confirm delete block ── */}
        {pendingDeleteBlock && (
          <ConfirmDialog
            message={
              pendingDeleteBlock.type === "image"
                ? "ต้องการลบรูปภาพนี้ใช่ไหม? รูปจะถูกลบออกจาก Cloudinary ด้วย"
                : "ต้องการลบข้อความนี้ใช่ไหม?"
            }
            onConfirm={() => handleDeleteBlock(pendingDeleteBlock)}
            onCancel={() => setPendingDeleteBlock(null)}
            loading={isDeletingBlock}
          />
        )}

        {/* Hidden file input for image replacement */}
        {/* File input: replace existing image */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file && replacingBlockId) {
              handleReplaceImage(replacingBlockId, file);
            }
            e.target.value = "";
          }}
        />
        <input
          ref={addImageFileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleAddImage(file);
            e.target.value = "";
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleGalleryUpload}
        />

        {/* ── Header ── */}
        <div className="bg-white">
          <div className="max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl mx-auto px-6 sm:px-10 lg:px-16 py-8 sm:py-12">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div className="flex-1 min-w-0">
                {isEditing ? (
                  <div className="w-full bg-white border border-gray-200 rounded">
                    <RichTextEditor
                      value={editTitle}
                      onChange={setEditTitle}
                      placeholder="หัวข้อ..."
                    />
                  </div>
                ) : (
                  // Every line of the title as it was typed — it used to be one
                  // truncated line, its paragraphs run together.
                  <h1 className="rich-text text-3xl sm:text-4xl font-bold text-gray-900 wrap-break-word" dangerouslySetInnerHTML={{ __html: richTextHtml(content.title) }} />
                )}

                {/* Product badge / selector */}
                {isEditing ? (
                  <div className="mt-3">
                    <label className="block text-xs font-semibold text-gray-500 mb-1">ผูกกับ Product (จำเป็น)</label>
                    {/* Searchable: the catalog is long, so the search box earns
                        its place here (unlike the two-option image-position
                        control further down). */}
                    <SearchableDropdown
                      options={productOptions}
                      value={editProductId}
                      onChange={setEditProductId}
                      placeholder={PRODUCT_PLACEHOLDER}
                      className="w-full max-w-md"
                    />
                  </div>
                ) : content.productId ? (
                  <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
                    {/* A box, not a pill. Product titles are often several
                        lines (brand / type / model), and rounded-full bent
                        those into a blob. White, so the colour the admin gave
                        each line reads as chosen rather than tinted orange. */}
                    <span className="inline-flex max-w-full items-start gap-2 rounded-xl border border-orange-200 bg-white px-3 py-2 text-sm font-semibold leading-snug text-gray-800 shadow-sm">
                      <svg className="mt-0.5 h-4 w-4 shrink-0 text-orange-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
                      </svg>
                      <span className="rich-text min-w-0 wrap-break-word" dangerouslySetInnerHTML={{
                        __html: (() => {
                          const p = allProducts.find((p) => p.id === content.productId);
                          // An id with no product behind it: text, never markup.
                          if (!p) return escapeHtmlText(content.productId);
                          if (lang === "zh") return richTextInline(p.title_zh || p.title_en || p.title_th);
                          if (lang === "en") return richTextInline(p.title_en || p.title_th);
                          return richTextInline(p.title_th || p.title_en || p.title_zh);
                        })()
                      }} />
                    </span>
                    {/* The English name too when the page is in another
                        language, as on the home grid: buyers search
                        equipment by it, and this is crawlable text. */}
                    {(() => {
                      if (!linkedProductItem || lang === "en") return null;
                      const en = htmlToText(linkedProductItem.title_en);
                      const shown = htmlToText(localize(linkedProductItem, "title", lang));
                      return en && en.toLowerCase() !== shown.toLowerCase() ? (
                        <span className="text-sm text-gray-500">{en}</span>
                      ) : null;
                    })()}
                  </div>
                ) : null}
              </div>

              {/* Action buttons — only logged-in users */}
              <div className="flex items-center gap-2 flex-shrink-0">
                {isLoggedIn && (
                  isEditing ? (
                    <>
                      <button
                        onClick={() => {
                          setIsEditing(false);
                          setEditTitle(content.title);
                          setEditBlocks(content.blocks);
                          setEditProductId(content.productId ?? "");
                        }}
                        className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 font-semibold hover:bg-gray-50 transition text-sm"
                      >
                        ยกเลิก
                      </button>
                      <button
                        onClick={handleSaveEdit}
                        disabled={saving}
                        className="px-4 py-2 rounded-lg bg-green-500 text-white font-semibold hover:bg-green-600 transition text-sm disabled:opacity-60 flex items-center gap-2"
                      >
                        {saving && (
                          <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                          </svg>
                        )}
                        {saving ? "กำลังบันทึก..." : "💾 บันทึก"}
                      </button>
                    </>
                  ) : (
                    <>
                      {content.productId && (
                        <button
                          onClick={loadProductSuppliers}
                          className="px-4 py-2 rounded-lg border border-blue-400 text-blue-600 font-semibold hover:bg-blue-50 transition text-sm flex items-center gap-1.5"
                          title="ดูรายชื่อซัพพลายเออร์ของสินค้านี้"
                        >
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                          </svg>
                          ดูซัพพลายเออร์
                        </button>
                      )}
                      <button
                        onClick={() => setIsEditing(true)}
                        className="px-4 py-2 rounded-lg border border-orange-400 text-orange-600 font-semibold hover:bg-orange-50 transition text-sm"
                      >
                        ✏️ แก้ไข
                      </button>
                      <button
                        onClick={() => setShowDeleteContentConfirm(true)}
                        disabled={deletingContent}
                        className="px-4 py-2 rounded-lg bg-red-500 text-white font-semibold hover:bg-red-600 transition text-sm disabled:opacity-60"
                      >
                        🗑️ ลบ Content
                      </button>

                    </>
                  )
                )}
              </div>
            </div>
          </div>
        </div>


        {/* ── Content Blocks ── */}
        <div className="max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl mx-auto px-6 sm:px-10 lg:px-16 py-6 sm:py-10">
          {isEditing && (
            <div className="mb-4 space-y-3">
              <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg text-sm text-orange-700 font-medium">
                🖊️ โหมดแก้ไข — แก้ไขข้อความในแต่ละบล็อกได้โดยตรง กดปุ่ม ✕ เพื่อลบบล็อก
              </div>
              {/* Add block toolbar */}
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={addTextBlock}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed border-gray-300 text-gray-600 hover:border-orange-400 hover:text-orange-600 hover:bg-orange-50 transition text-sm font-semibold"
                >
                  📝 เพิ่มบล็อกข้อความ
                </button>
                <button
                  onClick={() => addImageFileRef.current?.click()}
                  disabled={addingImage}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed border-gray-300 text-gray-600 hover:border-orange-400 hover:text-orange-600 hover:bg-orange-50 transition text-sm font-semibold disabled:opacity-60"
                >
                  {addingImage ? (
                    <>
                      <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      กำลังอัปโหลด...
                    </>
                  ) : (
                    <>🖼️ เพิ่มรูปภาพ</>
                  )}
                </button>
                <button
                  onClick={addTextImageBlock}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed border-gray-300 text-gray-600 hover:border-orange-400 hover:text-orange-600 hover:bg-orange-50 transition text-sm font-semibold"
                >
                  📝🖼️ เพิ่มข้อความและรูปภาพ
                </button>
                <button
                  onClick={addGalleryBlock}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed border-gray-300 text-gray-600 hover:border-orange-400 hover:text-orange-600 hover:bg-orange-50 transition text-sm font-semibold"
                >
                  🖼️🖼️ เพิ่มแกลลอรี่ (Gallery)
                </button>
                <button
                  onClick={addYoutubeBlock}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed border-gray-300 text-gray-600 hover:border-orange-400 hover:text-orange-600 hover:bg-orange-50 transition text-sm font-semibold"
                >
                  ▶️ เพิ่มลิงก์ YouTube
                </button>
              </div>
            </div>
          )}

          <div>
            {displayBlocks.map((block, blockIndex) => (
              <div
                key={block.id}
                id={`block-${block.id}`}
                // Each block owns its bottom gap (spacingBelow) — applied in EDIT
                // mode too so dragging the "ระยะห่างล่าง" slider updates the gap
                // live. 16px default matches the old space-y-4 look for legacy blocks.
                style={{ marginBottom: block.spacingBelow ?? 16 }}
                className={`relative group transition-all duration-300 ${isEditing ? "bg-white rounded-xl p-6 border-2 border-dashed border-gray-200 hover:border-orange-400" : "py-2"
                  }`}
              >
                {/* Delete block button (shown in edit mode or on hover when editing) */}
                {isEditing && (
                  <>
                    <div className="absolute -top-3 left-3 z-10 flex gap-1">
                      <button
                        onClick={() => moveBlock(block.id, "up")}
                        disabled={blockIndex === 0}
                        title="เลื่อนบล็อกขึ้น"
                        className="w-8 h-8 rounded-full bg-white border border-gray-200 text-gray-500 hover:bg-orange-50 hover:text-orange-600 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-gray-500 transition flex items-center justify-center text-sm font-bold shadow-md"
                      >
                        ▲
                      </button>
                      <button
                        onClick={() => moveBlock(block.id, "down")}
                        disabled={blockIndex === displayBlocks.length - 1}
                        title="เลื่อนบล็อกลง"
                        className="w-8 h-8 rounded-full bg-white border border-gray-200 text-gray-500 hover:bg-orange-50 hover:text-orange-600 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-white disabled:hover:text-gray-500 transition flex items-center justify-center text-sm font-bold shadow-md"
                      >
                        ▼
                      </button>
                    </div>
                    <button
                      onClick={() => setPendingDeleteBlock(block)}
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
                    isEditing={isEditing}
                    updateBlock={updateBlock}
                    uploadingBlockId={uploadingBlockId}
                    setGalleryUploadingId={setGalleryUploadingId}
                    galleryInputRef={galleryInputRef}
                    contentId={content.id}
                    isFirstBlock={blockIndex === 0}
                    imageAlt={imageAlt}
                    onImageOrphaned={(url, reason) => {
                      setOrphanedImages((prev) => [...prev, { url, reason }]);
                    }}
                  />
                ) : block.type === "text" ? (
                  isEditing ? (
                    <div className="flex flex-col gap-4">
                      <RichTextEditor
                        value={block.content ?? ""}
                        onChange={(content) => updateBlock(block.id, { content })}
                        placeholder="พิมพ์ข้อความของคุณที่นี่..."
                      />
                    </div>
                  ) : (
                    <div
                      className="rich-text w-full"
                      style={{
                        fontSize: `${block.fontSize}px`,
                        fontWeight: block.fontWeight as any,
                        textAlign: block.textAlign as any,
                        color: block.textColor,
                        lineHeight: "1.6",
                      }}
                      dangerouslySetInnerHTML={{ __html: richTextHtml(block.content) }}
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
                          className={`relative ${isEditing ? "" : "cursor-zoom-in"}`}
                          style={{ width: `${block.imageWidth ?? 100}%` }}
                          onClick={isEditing ? undefined : () => setViewerPicture(block.imageUrl ?? null)}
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
                          {!isEditing && (
                            <button
                              type="button"
                              data-testid="enlarge-picture"
                              aria-label={enlargeLabel}
                              title={enlargeLabel}
                              onClick={(e) => {
                                e.stopPropagation();
                                setViewerPicture(block.imageUrl ?? null);
                              }}
                              className="absolute top-2 right-2 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-gray-800 shadow-md backdrop-blur-sm transition hover:bg-white"
                            >
                              {ENLARGE_ICON}
                            </button>
                          )}
                        </div>
                      ) : null}
                    </div>
                    {isEditing && (
                      <div className="flex flex-wrap gap-2 justify-center items-center">
                        <button
                          onClick={() => {
                            setReplacingBlockId(block.id);
                            fileInputRef.current?.click();
                          }}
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
                          onChange={(v) => updateBlock(block.id, { imageWidth: v })}
                        />
                      </div>
                    )}
                  </div>
                ) : block.type === "text-image" ? (
                  <div className={`flex flex-col-reverse md:flex-row gap-8 items-center ${block.imagePosition === 'left' ? 'md:flex-row-reverse' : ''}`}>
                    <div className="flex-1 w-full min-w-0">
                      {isEditing ? (
                        <div className="flex flex-col gap-4">
                          <RichTextEditor
                            value={block.content ?? ""}
                            onChange={(content) => updateBlock(block.id, { content })}
                            placeholder="พิมพ์ข้อความของคุณที่นี่..."
                          />
                        </div>
                      ) : (
                        <div
                          className="rich-text w-full"
                          style={{
                            fontSize: `${block.fontSize}px`,
                            fontWeight: block.fontWeight as any,
                            textAlign: block.textAlign as any,
                            color: block.textColor,
                            lineHeight: "1.6",
                          }}
                          dangerouslySetInnerHTML={{ __html: richTextHtml(block.content) }}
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
                            className={`relative mx-auto ${isEditing ? "" : "cursor-zoom-in"}`}
                            style={{ width: `${block.imageWidth ?? 100}%` }}
                            onClick={isEditing ? undefined : () => setViewerPicture(block.imageUrl ?? null)}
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
                            {!isEditing && (
                              <button
                                type="button"
                                data-testid="enlarge-picture"
                                aria-label={enlargeLabel}
                                title={enlargeLabel}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setViewerPicture(block.imageUrl ?? null);
                                }}
                                className="absolute top-2 right-2 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-gray-800 shadow-md backdrop-blur-sm transition hover:bg-white"
                              >
                                {ENLARGE_ICON}
                              </button>
                            )}
                          </div>
                        ) : isEditing ? (
                          <button
                            onClick={() => {
                              setReplacingBlockId(block.id);
                              fileInputRef.current?.click();
                            }}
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
                      {isEditing && (
                        <div className="mt-4 flex flex-wrap gap-2 w-full justify-center items-center">
                          {block.imageUrl && (
                            <button
                              onClick={() => {
                                setReplacingBlockId(block.id);
                                fileInputRef.current?.click();
                              }}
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
                              updateBlock(block.id, {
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
                              onChange={(v) => updateBlock(block.id, { imageWidth: v })}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {isEditing && (
                      <input
                        type="url"
                        value={block.youtubeUrl ?? ""}
                        onChange={(e) => updateBlock(block.id, { youtubeUrl: e.target.value })}
                        placeholder="วางลิงก์ YouTube ที่นี่ เช่น https://www.youtube.com/watch?v=..."
                        className="w-full px-4 py-2.5 text-sm border border-gray-300 rounded-lg focus:outline-none focus:border-orange-400"
                      />
                    )}
                    {block.youtubeUrl ? (
                      <YoutubeEmbed url={block.youtubeUrl} />
                    ) : isEditing ? (
                      <div className="aspect-video w-full rounded-lg bg-gray-50 border-2 border-dashed border-gray-300 flex items-center justify-center text-sm text-gray-400">
                        วางลิงก์ YouTube ด้านบนเพื่อดูตัวอย่าง
                      </div>
                    ) : null}
                  </div>
                )}

                {/* Per-block spacing control (all block types) */}
                {isEditing && (
                  <div className="mt-4 pt-3 border-t border-dashed border-gray-200 flex justify-center">
                    <BlockRangeControl
                      label="↕ ระยะห่างล่าง"
                      value={block.spacingBelow ?? 16}
                      min={0}
                      max={100}
                      step={4}
                      unit="px"
                      onChange={(v) => updateBlock(block.id, { spacingBelow: v })}
                    />
                  </div>
                )}
              </div>
            ))}

            {displayBlocks.length === 0 && (
              <div className="bg-white rounded-xl shadow-sm p-12 text-center border border-dashed border-gray-300">
                <p className="text-gray-500">ไม่มีบล็อกใดแล้ว</p>
              </div>
            )}
          </div>



          {/* ── Related products ──
              Links to other product pages, same category first
              (lib/showcaseSeo.ts). Before this a content page linked
              nowhere but the site nav, so most were reachable only through
              the sitemap. Built from public products only (page.tsx). */}
          {!isEditing && relatedItems.length > 0 && (
            <section aria-labelledby="related-heading" className="mt-16 border-t border-gray-100 pt-10">
              <h2 id="related-heading" className="text-2xl font-bold text-gray-900 mb-6">
                {t(translations.productPages.related)}
              </h2>
              <ul className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {relatedItems.map((item) => {
                  const title = htmlToText(localize(item, "title", lang));
                  const en = htmlToText(item.title_en);
                  return (
                    <li key={item.contentId}>
                      <Link
                        href={`/showcase/${encodeURIComponent(item.contentId)}`}
                        className="group block h-full overflow-hidden rounded-xl border border-gray-100 bg-white transition hover:border-gray-200 hover:shadow-md"
                      >
                        <div className="relative aspect-square bg-white">
                          {item.image && (
                            <SkeletonImage
                              src={item.image}
                              alt={title}
                              fill
                              sizes={columnSizes("(max-width: 767px) 50vw, (max-width: 1023px) 25vw", (column) => (column - 48) / 4)}
                              className="object-contain p-4"
                            />
                          )}
                        </div>
                        <div className="p-3">
                          <p className="text-sm font-semibold text-gray-900 line-clamp-2 whitespace-pre-wrap group-hover:text-[var(--accent)]">
                            {htmlToTextLines(localize(item, "title", lang))}
                          </p>
                          {lang !== "en" && en && en.toLowerCase() !== title.toLowerCase() && (
                            <p className="mt-0.5 text-xs text-gray-400 line-clamp-1">{en}</p>
                          )}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {relatedCategory && (
                <p className="mt-6">
                  <Link href={relatedCategory.path} className="font-semibold text-[var(--accent)] hover:underline">
                    {t(translations.productPages.seeAllInCategory)}{" "}
                    {htmlToText(localize(relatedCategory, "name", lang))} →
                  </Link>
                </p>
              )}
            </section>
          )}

          {/* ── Footer links ── */}
          {!isEditing && (
            <div className="mt-8 text-center space-y-4">
              {isLoggedIn && (
                <Link
                  href="/create-content"
                  className="inline-block px-8 py-3 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition shadow"
                >
                  + Create New Content
                </Link>
              )}
              {isLoggedIn && (
                <p>
                  <AdminHomeButton />
                </p>
              )}
            </div>
          )}
        </div>

        {/* ── The product's suppliers (admin only) — the same look as /suppliers ── */}
        {showSuppliersModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-gray-900/40 backdrop-blur-sm" onClick={closeSuppliersModal} data-testid="product-suppliers-backdrop"></div>
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="product-suppliers-title"
              className="relative bg-white rounded-3xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden"
            >
              <div className="px-8 py-5 border-b border-gray-100 flex items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-12 h-12 bg-orange-100 text-orange-600 rounded-2xl flex items-center justify-center shrink-0">
                    <svg aria-hidden="true" className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"></path></svg>
                  </div>
                  <h2 id="product-suppliers-title" className="text-2xl font-bold text-gray-900">ซัพพลายเออร์ของสินค้านี้</h2>
                </div>
                <button type="button" onClick={closeSuppliersModal} aria-label="ปิด" className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors shrink-0">
                  <svg aria-hidden="true" className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
                </button>
              </div>

              <div className="overflow-y-auto overscroll-contain flex-1 px-8 py-6">
                {loadingSuppliers ? (
                  <div className="flex flex-col items-center justify-center py-12 gap-3 text-gray-500">
                    <div className="w-8 h-8 border-4 border-orange-500 border-t-transparent rounded-full animate-spin"></div>
                    <span className="text-sm">กำลังโหลด...</span>
                  </div>
                ) : suppliersFailed ? (
                  <div role="alert" className="py-10 flex flex-col items-center gap-3 text-center">
                    <p className="text-gray-800 font-semibold">โหลดรายชื่อซัพพลายเออร์ไม่สำเร็จ</p>
                    <p className="text-sm text-gray-500">ตรวจสอบการเชื่อมต่อแล้วลองใหม่อีกครั้ง</p>
                    <button type="button" onClick={loadProductSuppliers} className="bg-orange-500 hover:bg-orange-600 text-white px-5 py-2.5 rounded-xl font-medium transition-all shadow-sm">
                      ลองใหม่
                    </button>
                  </div>
                ) : productSuppliers.length > 0 ? (
                  <ul className="space-y-4">
                    {productSuppliers.map((supplier) => (
                      <li key={supplier.id} className="rounded-2xl border border-gray-100 p-5">
                        <div className="flex items-start justify-between gap-3 mb-3">
                          <h3 className="text-lg font-semibold text-gray-900 wrap-break-word min-w-0">{supplier.companyName}</h3>
                          <a
                            href={`/suppliers?id=${encodeURIComponent(supplier.id)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="เปิดในหน้าซัพพลายเออร์ (แท็บใหม่)"
                            className="shrink-0 text-sm font-semibold text-orange-600 hover:text-orange-700"
                          >
                            ดูข้อมูลทั้งหมด
                          </a>
                        </div>
                        <SupplierInfo
                          supplier={supplier}
                          purchaseOrderFields={false}
                          onCopied={() => showToast("คัดลอกแล้ว", "success")}
                          onFailed={() => showToast("คัดลอกไม่สำเร็จ", "error")}
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="py-10 text-center text-gray-500">
                    <p>สินค้านี้ยังไม่ได้ผูกกับซัพพลายเออร์</p>
                    <p className="text-sm mt-1">ผูกได้ที่หน้าแก้ไขสินค้า</p>
                  </div>
                )}
              </div>

              <div className="px-8 py-4 border-t border-gray-100 bg-gray-50/50 flex justify-end">
                <button type="button" onClick={closeSuppliersModal} className="px-6 py-2.5 font-semibold text-gray-600 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 transition-all shadow-sm">
                  ปิด
                </button>
              </div>
            </div>
          </div>
        )}

        <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: scale(0.95); }
          to   { opacity: 1; transform: scale(1); }
        }
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(20px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .animate-fadeIn { animation: fadeIn 0.2s ease-out; }
        .animate-slideUp { animation: slideUp 0.3s ease-out; }
      `}</style>
      </div>
      <Footer email={companyInfo.email} phone={companyInfo.phone} address={companyInfo.address} maintenanceOn={maintenanceOn} />

      {/* Full-screen view of an image / text-image block's picture */}
      {viewerPicture && !isEditing && (
        <PictureViewer
          images={[viewerPicture]}
          startIndex={0}
          alt={imageAlt}
          onClose={() => setViewerPicture(null)}
        />
      )}

      {/* Image deletion confirmation dialog */}
      {orphanedImages.length > 0 && (
        <ImageDeleteConfirmDialog
          images={orphanedImages}
          onComplete={() => {
            setOrphanedImages([]);
            setTimeout(() => router.push("/adminpanel"), 500);
          }}
        />
      )}
    </>
  );
}
