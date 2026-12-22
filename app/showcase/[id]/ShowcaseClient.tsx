"use client";
import { useState, useRef, useEffect, useMemo } from "react";
import AdminHomeButton, { ADMIN_HOME_HREF } from "../../components/AdminHomeButton";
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
import Toast, { useToastMessage } from "../../components/Toast";
import EditorSaveBar from "../../components/EditorSaveBar";
import { useLeaveGuard, useLinkLeaveGuard, LeaveGuardModal } from "../../components/LeaveGuard";
import type { RichTextChangeSource } from "../../components/RichTextEditor";
import type { OrphanedImage } from "../../components/ImageDeleteConfirmDialog";
import { stripHtml, htmlToText } from "../../lib/stripHtml";
import { richTextHtml, htmlToTextLines } from "../../lib/richTextDisplay";
import type { ContentBlock, Supplier } from "../../lib/types";
import { removedPictures } from "../../lib/blockImageUrls";
import SupplierInfo from "../../components/SupplierInfo";
import type { SearchableDropdownOption } from "../../components/SearchableDropdown";
import { uploadFormData } from "../../lib/uploadClient";
import { errorMessageOf } from "../../lib/apiErrorMessage";
import { smallPictureSize, smallPictureWarning, type PictureSize } from "../../lib/pictureSize";
import AddBlockBar from "../../components/contentBlocks/AddBlockBar";
import type { AddBlockHandlers } from "../../components/contentBlocks/addBlockButtons";
import BlockStartPanel from "../../components/contentBlocks/BlockStartPanel";
import ContentBlockList from "../../components/contentBlocks/ContentBlockList";
import ContentProductBadge from "../../components/contentBlocks/ContentProductBadge";
import EditorPreviewBanner from "../../components/contentBlocks/EditorPreviewBanner";
import { columnSizes } from "../../components/contentBlocks/columnSizes";
import { blockHasContent, deleteBlockQuestion } from "../../components/contentBlocks/deleteBlockQuestion";
import {
  insertBlockBefore,
  newGalleryBlock,
  newImageBlock,
  newSpecTableBlock,
  newTextBlock,
  newTextImageBlock,
  newYoutubeBlock,
  productPageTemplate,
} from "../../components/contentBlocks/newBlocks";

// The full-screen viewer is loaded only when a picture's "ขยายภาพ" is pressed,
// so no visitor downloads it (or its pointer / zoom code) before then.
const PictureViewer = dynamic(() => import("../../components/PictureViewer"), { ssr: false });

// These are only ever rendered inside admin-only states (isEditing,
// showDeleteContentConfirm, pendingDeleteBlock, orphanedImages) that stay
// false/empty for anonymous visitors — loading them via next/dynamic keeps
// the rich-text editor (Quill), its CSS, and these dialogs out of the JS
// every public showcase pageview has to download.
const RichTextEditor = dynamic(() => import("../../components/RichTextEditor"), { ssr: false });
const ConfirmDialog = dynamic(() => import("../../components/ConfirmDialog"), { ssr: false });
const ImageDeleteConfirmDialog = dynamic(() => import("../../components/ImageDeleteConfirmDialog"), { ssr: false });
// Same reasoning: the product dropdown below lives behind `isEditing`, which is
// false for every anonymous visitor — so the component and its portal code never
// reach the public bundle. The `SearchableDropdownOption` import above is
// type-only, erased at build time. (The block list loads its own editors the
// same way, in components/contentBlocks/.)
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

/** The width and padding of the content column, as the header and the blocks below have it — the editor's preview draws
 *  its own header and blocks in the same one. */
const COLUMN_CLASS = "max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl mx-auto px-6 sm:px-10 lg:px-16";

/** The unpicked state of the product dropdown. Kept as a real (disabled) option
 * rather than only a placeholder so it renders in the list exactly like the
 * native `<option value="" disabled>` it replaces: visible, never re-selectable
 * once a product has been chosen. `handleSaveEdit` is what actually enforces
 * the field (it toasts "กรุณาเลือก Product…" and refuses to save on ""). */
const PRODUCT_PLACEHOLDER = "-- กรุณาเลือก Product --";

// ─── helpers ──────────────────────────────────────────────────────────────────

/** What the leave guard watches while an edit is open: the three things "บันทึก" sends. */
interface EditData {
  title: string;
  blocks: ContentBlock[];
  productId: string;
}

/** The guard's data while nothing is being edited — it is only compared with itself, so it is
 *  always clean then, whatever a late upload does to the edit state. */
const NOT_EDITING: EditData = { title: "", blocks: [], productId: "" };

/** An edit starts from the saved page. */
function editSeed(content: ContentData): EditData {
  return { title: content.title, blocks: content.blocks, productId: content.productId ?? "" };
}

/** Whether the server answered a save with the content row (a reply of any other
 *  shape is not taken as the new saved page). */
function isContentRow(value: unknown): value is ContentData {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Partial<ContentData>;
  return typeof row.title === "string" && Array.isArray(row.blocks);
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
  const [editProductId, setEditProductId] = useState<string>(initialContent.productId ?? "");
  const [saving, setSaving] = useState(false);
  // "ดูตัวอย่าง": the page as a visitor will see it, built from the edit. The editors stay mounted and are only
  // hidden while it shows (Quill would lose its undo history if it were rebuilt).
  const [previewing, setPreviewing] = useState(false);
  // One press, one save: checked and set in the same breath (the state would still
  // read false for a second press in the same tick).
  const savingRef = useRef(false);
  // Counts the edits: bumped when one starts and when one ends. A picture is uploaded
  // at once (that is how its address is had), and may finish after the edit it was
  // chosen in was thrown away or saved — it must not land in the next one. The file
  // it leaves on Cloudinary is found later by the unused-picture scan.
  const editSession = useRef(0);

  // ── Unsaved-changes guard ──
  // "Dirty" is the title, the blocks or the product differing from the saved page.
  // While nothing is being edited the guard watches a constant, so it is clean then.
  const guard = useLeaveGuard<EditData>(
    isEditing ? { title: editTitle, blocks: editBlocks, productId: editProductId } : NOT_EDITING
  );
  const dirty = isEditing && guard.isDirty;
  // The tab closing or reloading is warned about by useLeaveGuard itself. A link of the
  // site (the navbar's too) is held back by this. The browser's Back button is NOT
  // covered: it gives the page nothing to cancel.
  useLinkLeaveGuard(dirty, guard.guardedNavigate);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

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
  // Where to go when the picture-deletion dialog is done: the admin hub after the
  // whole content was deleted, the link the admin was leaving by when "บันทึกแล้วออก"
  // saved first, nowhere after a plain save.
  const afterOrphans = useRef<string | null>(null);

  // Delete block confirm
  const [pendingDeleteBlock, setPendingDeleteBlock] = useState<ContentBlock | null>(null);

  // Toast: one timer behind it (a new toast restarts the clock, so an older
  // toast's timer cannot take a newer one away early); an error or a warning
  // (a small picture) stays 8 seconds, a success 3; its ✕ closes it by hand.
  const { toast, show: showToast, close: closeToast } = useToastMessage();

  // The full-screen viewer of an `image` / `text-image` block's picture (a
  // gallery opens its own, and remembers the picture last looked at). Rendered
  // at the foot of this component, outside every element with a click of its own.
  const [viewerPicture, setViewerPicture] = useState<string | null>(null);

  // Image upload refs
  const fileInputRef = useRef<HTMLInputElement>(null);    // for replacing existing image
  const addImageFileRef = useRef<HTMLInputElement>(null); // for adding new image block
  // The block the picture being added goes BEFORE: set when the picture button of a "+ เพิ่มตรงนี้" row
  // is pressed (undefined = at the end). handleAddImage reads it once, at its start.
  const addImageBeforeRef = useRef<string | undefined>(undefined);
  const galleryInputRef = useRef<HTMLInputElement>(null); // for gallery
  const [galleryUploadingId, setGalleryUploadingId] = useState<string | null>(null);
  const [replacingBlockId, setReplacingBlockId] = useState<string | null>(null);
  const [uploadingBlockId, setUploadingBlockId] = useState<string | null>(null);
  const [addingImage, setAddingImage] = useState(false);
  /** A picture is on its way to Cloudinary: the page cannot be saved without it. */
  const uploading = uploadingBlockId !== null || addingImage;

  /**
   * The toast after a picture was uploaded and put on the page (not saved yet): the
   * usual words in green — or, when a picture just uploaded is small, ONE amber
   * toast with the usual words and the warning, kept longer. `sizes` is one entry
   * per file uploaded.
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
          afterOrphans.current = ADMIN_HOME_HREF;
          setOrphanedImages(data.orphanedImages.map((url: string) => ({
            url,
            reason: "ลบ content"
          })));
          showToast("ลบ content สำเร็จ", "success");
        } else {
          showToast("ลบ content สำเร็จ", "success");
          setTimeout(() => router.push(ADMIN_HOME_HREF), 1200);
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

  // ── Edit mode: start, leave ────────────────────────────────────────────────
  /** Opens an edit from the saved page — never from what an earlier edit left behind. */
  function startEditing() {
    editSession.current += 1;
    const seed = editSeed(content);
    setEditTitle(seed.title);
    setEditBlocks(seed.blocks);
    setEditProductId(seed.productId);
    guard.setSnapshot(seed);
    endPreview();
    setIsEditing(true);
  }

  /** Closes the edit (saved, or thrown away): the guard goes back to its constant. */
  function leaveEditing() {
    editSession.current += 1;
    guard.setSnapshot(NOT_EDITING);
    endPreview();
    setIsEditing(false);
    setShowDiscardConfirm(false);
  }

  // ── Preview ────────────────────────────────────────────────────────────────
  /** The preview is over: the editors are in front again, as they were. A picture the preview opened full screen goes with it. */
  function endPreview() {
    setPreviewing(false);
    setViewerPicture(null);
  }

  /** "ดูตัวอย่าง" / "กลับไปแก้ไข": nothing is saved, sent or changed — only which of the two is in front. */
  function togglePreview() {
    if (previewing) endPreview();
    else setPreviewing(true);
    window.scrollTo({ top: 0 });
  }

  /** A check of "บันทึก" refused: its toast is about the editors, so they come back first. */
  function leavePreview() {
    if (!previewing) return;
    endPreview();
    window.scrollTo({ top: 0 });
  }

  /** "ยกเลิก": at once when nothing changed, otherwise only after asking. */
  function handleCancelEdit() {
    if (saving) return;
    if (!dirty) {
      leaveEditing();
      return;
    }
    setShowDiscardConfirm(true);
  }

  // ── Delete single block ────────────────────────────────────────────────────
  // Only the screen changes (after the block's own question): "บันทึก" is the one
  // save, and only then are its pictures offered for deletion from Cloudinary.
  function handleDeleteBlock(block: ContentBlock) {
    setEditBlocks((prev) => prev.filter((b) => b.id !== block.id));
    setPendingDeleteBlock(null);
    showToast("ลบบล็อกแล้ว — กดบันทึกเพื่อยืนยัน", "success");
  }

  // ── Save (PUT) ─────────────────────────────────────────────────────────────
  // The ONLY write on this page. It takes the server's row as the new saved page —
  // not our own title/blocks: view mode renders `content` as HTML, and local editor
  // output has not been through the server's sanitizer (quill 2.0.3 has an open
  // advisory on its HTML export). A reply that is not a content row leaves the
  // saved page alone, rather than fall back to the unsanitized local copy, and asks
  // the server for it again.
  //
  // After a save that landed, the pictures the saved page had and no longer has are
  // offered for deletion from Cloudinary. A save that failed offers nothing and
  // leaves every edit on the screen. `thenGo` is where "บันทึกแล้วออก" was heading:
  // it goes there once the save landed (and the offer, if any, is answered).
  // Resolves to whether the save landed.
  async function handleSaveEdit(thenGo?: string): Promise<boolean> {
    if (!content || savingRef.current) return false;
    if (uploading) {
      leavePreview();
      showToast("กำลังอัปโหลดรูปอยู่ — รอให้เสร็จก่อน แล้วกดบันทึกอีกครั้ง", "error");
      return false;
    }
    // The title is Quill HTML: an emptied editor holds "<p><br></p>", so judge its TEXT
    // (as /create-content does), not the markup.
    if (!stripHtml(editTitle).trim()) {
      leavePreview();
      showToast("กรุณากรอกหัวข้อคอนเทนต์", "error");
      return false;
    }
    // Same limit, counted the same way, as the create form and the server
    // (lib/richTextLimits.ts): characters of TEXT, formatting not counted.
    if (stripHtml(editTitle).length > 255) {
      leavePreview();
      showToast("หัวข้อคอนเทนต์ต้องมีความยาวไม่เกิน 255 ตัวอักษร", "error");
      return false;
    }
    if (!editProductId) {
      leavePreview();
      showToast("กรุณาเลือก Product ที่จะผูกกับ Content นี้", "error");
      return false;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const sent = editBlocks;
      const res = await fetch(`/api/contents/${content.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: editTitle, blocks: sent, productId: editProductId || null }),
      });
      if (res.ok) {
        const updated: unknown = await res.json().catch(() => null);
        const row = isContentRow(updated) ? updated : null;
        const removed = removedPictures(content.blocks, row ? row.blocks : sent);
        if (row) setContent(row);
        else router.refresh();
        leaveEditing();
        showToast("บันทึกสำเร็จ", "success");
        if (removed.length > 0) {
          afterOrphans.current = thenGo ?? null;
          setOrphanedImages(removed);
        } else if (thenGo) {
          router.push(thenGo);
        }
        return true;
      }
      // The server says why (a title over 255 characters is refused, not
      // cut) — show that. 401 first: requireAuth() answers the English
      // "Unauthorized", and the admin reading this toast reads Thai.
      const body = await res.json().catch(() => null);
      showToast(
        res.status === 401
          ? "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่แล้วลองอีกครั้ง"
          : body && typeof body.error === "string" && body.error
            ? body.error
            : "บันทึกไม่สำเร็จ",
        "error"
      );
      return false;
    } catch {
      showToast("เกิดข้อผิดพลาด", "error");
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  /** "บันทึกแล้วออก" in the leave dialog: close it (it would hide the toast of a
   *  failed save), save, and go where the click was heading once that landed. */
  async function handleLeaveSave() {
    const href = guard.pendingHref;
    guard.cancelLeave();
    await handleSaveEdit(href ?? undefined);
  }

  // ── Replace image in a block ───────────────────────────────────────────────
  // The picture is uploaded at once; the page is not saved. Its old file is offered
  // for deletion after "บันทึก".
  async function handleReplaceImage(blockId: string, file: File) {
    const session = editSession.current;
    setUploadingBlockId(blockId);
    // Measured while the file uploads (never rejects, never holds the upload up).
    const sizeCheck = smallPictureSize(file);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const uploadRes = await uploadFormData(formData);
      if (!uploadRes.ok) {
        // The reason the answer carries (too big, session ended…); the old words if it has none.
        showToast(await errorMessageOf(uploadRes, "อัปโหลดรูปใหม่ไม่สำเร็จ"), "error");
        return;
      }
      const { url } = await uploadRes.json();
      if (session !== editSession.current) return; // that edit is over
      // Merge into the LATEST blocks, so text typed during the upload isn't lost.
      setEditBlocks((prev) => prev.map((b) => (b.id === blockId ? { ...b, imageUrl: url } : b)));
      showUploadedToast("เปลี่ยนรูปแล้ว (ยังไม่ได้บันทึก)", [await sizeCheck]);
    } catch (err) {
      console.error(err);
      showToast("เกิดข้อผิดพลาดในการเปลี่ยนรูป", "error");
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

  /** The title editor's onChange. When the editor rewrites the text it was given
   *  (it tidies stored HTML as it opens it) nobody typed that: the new text is also
   *  the new baseline, so opening the editor does not make the page "unsaved". */
  function onTitleChange(html: string, source?: RichTextChangeSource) {
    setEditTitle(html);
    if (source !== undefined && source !== "user") guard.patchSnapshot({ title: html });
  }

  /** A text block's editor onChange — the same, for one block of the baseline. */
  function onBlockText(blockId: string, text: string, source?: RichTextChangeSource) {
    updateBlock(blockId, { content: text });
    if (source !== undefined && source !== "user") {
      guard.patchSnapshot((baseline) => ({
        blocks: baseline.blocks.map((b) => (b.id === blockId ? { ...b, content: text } : b)),
      }));
    }
  }

  // ── Reorder blocks ─────────────────────────────────────────────────────────
  // The screen only, like every other edit: "บันทึก" sends the order with the rest.
  function moveBlock(id: string, direction: "up" | "down") {
    setEditBlocks((prev) => {
      const index = prev.findIndex((b) => b.id === id);
      const swapIndex = direction === "up" ? index - 1 : index + 1;
      if (index === -1 || swapIndex < 0 || swapIndex >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[swapIndex]] = [next[swapIndex], next[index]];
      return next;
    });
  }

  const scrollToBlock = (id: string) => {
    setTimeout(() => {
      document.getElementById(`block-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
  };

  // ── Add new text block ────────────────────────────────────────────────────
  function addTextBlock(beforeId?: string) {
    const newBlock = newTextBlock();
    setEditBlocks((prev) => insertBlockBefore(prev, newBlock, beforeId));
    scrollToBlock(newBlock.id);
  }

  // ── Add new text-image block ───────────────────────────────────────────────
  function addTextImageBlock(beforeId?: string) {
    const newBlock = newTextImageBlock();
    setEditBlocks((prev) => insertBlockBefore(prev, newBlock, beforeId));
    scrollToBlock(newBlock.id);
  }

  // ── Add new image block ────────────────────────────────────────────────────
  // Uploaded at once, put on the page, saved with "บันทึก".
  async function handleAddImage(file: File) {
    // The place asked for, read NOW (before the upload's await) and used up: it is only the id of a block.
    // If that block is deleted while the picture uploads, insertBlockBefore puts the picture at the end.
    const beforeId = addImageBeforeRef.current;
    addImageBeforeRef.current = undefined;
    const session = editSession.current;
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
      if (session !== editSession.current) return; // that edit is over
      const newBlock = newImageBlock(url);
      setEditBlocks((prev) => insertBlockBefore(prev, newBlock, beforeId));
      scrollToBlock(newBlock.id);
      showUploadedToast("เพิ่มรูปภาพแล้ว (ยังไม่ได้บันทึก)", [await sizeCheck]);
    } catch (err) {
      console.error(err);
      showToast("เกิดข้อผิดพลาดในการเพิ่มรูป", "error");
    } finally {
      setAddingImage(false);
    }
  }

  async function handleGalleryUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || !galleryUploadingId) return;

    const targetId = galleryUploadingId;
    const block = editBlocks.find((b) => b.id === targetId);
    if (!block) return;

    const currentCount = block.imageUrls?.length || 0;
    const filesArray = Array.from(files);

    if (currentCount + filesArray.length > 10) {
      showToast("สามารถเพิ่มรูปได้ไม่เกิน 10 รูป", "error");
      return;
    }

    const session = editSession.current;
    setUploadingBlockId(targetId);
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
      if (session !== editSession.current) return; // that edit is over

      setEditBlocks((prev) =>
        prev.map((b) => (b.id === targetId ? { ...b, imageUrls: [...(b.imageUrls || []), ...uploadedUrls] } : b))
      );
      showUploadedToast("เพิ่มรูปลงแกลลอรี่แล้ว (ยังไม่ได้บันทึก)", await Promise.all(sizeChecks));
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

  function addGalleryBlock(beforeId?: string) {
    const newBlock = newGalleryBlock();
    setEditBlocks((prev) => insertBlockBefore(prev, newBlock, beforeId));
    scrollToBlock(newBlock.id);
  }

  // ── Add new YouTube block ──────────────────────────────────────────────────
  function addYoutubeBlock(beforeId?: string) {
    const newBlock = newYoutubeBlock();
    setEditBlocks((prev) => insertBlockBefore(prev, newBlock, beforeId));
    scrollToBlock(newBlock.id);
  }

  // ── Add new spec table block (ตารางสเปก) ───────────────────────────────────
  function addSpecTableBlock(beforeId?: string) {
    const newBlock = newSpecTableBlock();
    setEditBlocks((prev) => insertBlockBefore(prev, newBlock, beforeId));
    scrollToBlock(newBlock.id);
  }

  // ── Start from the product-page template ───────────────────────────────────
  // "เริ่มจากแม่แบบหน้าสินค้า" on the start panel (so only with no block): the template's five blocks become the edit's
  // blocks — ONE change, the page is unsaved — and the page scrolls to the first. (With no block the edit's blocks ARE the
  // template; blocks that were somehow there would stay, never be dropped.)
  function startFromTemplate() {
    const template = productPageTemplate();
    setEditBlocks((prev) => [...prev, ...template]);
    scrollToBlock(template[0].id);
  }

  const displayBlocks = isEditing ? editBlocks : content.blocks;

  // The six "add a block" buttons: the bar under the blocks once the page has a block (and every
  // block's "+ เพิ่มตรงนี้" row, which passes the id of the block it sits above), the start panel until then.
  const addBlockHandlers: AddBlockHandlers = {
    onAddText: addTextBlock,
    onAddImage: (beforeId) => {
      addImageBeforeRef.current = beforeId;
      addImageFileRef.current?.click();
    },
    addingImage,
    onAddTextImage: addTextImageBlock,
    onAddGallery: addGalleryBlock,
    onAddYoutube: addYoutubeBlock,
    onAddSpecTable: addSpecTableBlock,
  };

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
        {/* At the top while the save bar is on screen: at the bottom it would sit on its buttons. */}
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={closeToast}
            placement={isEditing ? "top" : "bottom"}
          />
        )}

        {/* ── Cancel with edits not saved ── */}
        {showDiscardConfirm && (
          <ConfirmDialog
            title="ทิ้งการแก้ไขที่ยังไม่ได้บันทึก?"
            message="การเปลี่ยนแปลงที่ทำไว้ทั้งหมดจะหายไป และหน้านี้จะกลับเป็นเหมือนตอนที่บันทึกไว้ล่าสุด"
            confirmText="ทิ้งการแก้ไข"
            cancelText="แก้ต่อ"
            onConfirm={leaveEditing}
            onCancel={() => setShowDiscardConfirm(false)}
          />
        )}

        {/* ── Leaving by a link or button with edits not saved ── */}
        <LeaveGuardModal
          show={guard.showModal}
          onSave={handleLeaveSave}
          onDiscard={guard.confirmLeave}
          onCancel={guard.cancelLeave}
          saving={saving}
          saveDisabled={uploading}
          documentLabel="เนื้อหา"
        />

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
            message={deleteBlockQuestion(pendingDeleteBlock, { savedLater: true })}
            onConfirm={() => handleDeleteBlock(pendingDeleteBlock)}
            onCancel={() => setPendingDeleteBlock(null)}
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
        {/* The space between the product badge and the first block was about 64px on
            a phone and 96px from sm up: this header's bottom padding, the blocks
            container's top padding and the first block's own py-2 (8px) add up to
            32px and 40px now. The top and the sides are as they were. For a visitor
            there must be nothing else in the row below: an empty <div> after the
            title column (the admin's buttons' area) still costs the row's gap-4 on
            a phone, which made it 48px. */}
        <div className="bg-white" hidden={previewing}>
          <div className="max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl mx-auto px-6 sm:px-10 lg:px-16 pt-8 sm:pt-12 pb-3 sm:pb-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div className="flex-1 min-w-0">
                {isEditing ? (
                  <div className="w-full bg-white border border-gray-200 rounded">
                    <RichTextEditor
                      value={editTitle}
                      onChange={onTitleChange}
                      placeholder="หัวข้อ..."
                      compact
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
                  <ContentProductBadge productId={content.productId} products={allProducts} lang={lang} />
                ) : null}
              </div>

              {/* Action buttons — only logged-in users. The area is not there at all for
                  a visitor (see the note above); an admin who is editing still has it,
                  empty, as before. */}
              {isLoggedIn && (
              <div className="flex items-center gap-2 flex-shrink-0">
                {/* While editing, ยกเลิก / บันทึก live in the bar at the foot of the screen. */}
                {!isEditing && (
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
                        onClick={startEditing}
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
                )}
              </div>
              )}
            </div>
          </div>
        </div>


        {/* ── Preview ("ดูตัวอย่าง") ──
            The page as a visitor will see it, from the edit as it is now: the banner, then the same heading, badge
            and blocks (the badge is the shared component; the blocks the same list, `editing` off, with its own id
            prefix because the editors' list is on the page too, hidden). Nothing here is sent anywhere. */}
        {isEditing && previewing && (
          <div data-testid="editor-preview">
            <div className={`${COLUMN_CLASS} pt-6`}>
              <EditorPreviewBanner note="ยังไม่ได้บันทึก" onBack={togglePreview} />
            </div>
            <div className="bg-white">
              <div className={`${COLUMN_CLASS} pt-8 sm:pt-12 pb-3 sm:pb-4`}>
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <h1 className="rich-text text-3xl sm:text-4xl font-bold text-gray-900 wrap-break-word" dangerouslySetInnerHTML={{ __html: richTextHtml(editTitle) }} />
                    {editProductId ? <ContentProductBadge productId={editProductId} products={allProducts} lang={lang} /> : null}
                  </div>
                </div>
              </div>
            </div>
            <div className={`${COLUMN_CLASS} pt-3 sm:pt-4 pb-6 sm:pb-10`}>
              <ContentBlockList
                blocks={editBlocks}
                editing={false}
                blockIdPrefix="preview-block-"
                imageAlt={imageAlt}
                uploadingBlockId={null}
                // Nothing below is called while `editing` is off, but the list wants them.
                onUpdateBlock={updateBlock}
                onBlockText={onBlockText}
                onMoveBlock={moveBlock}
                onDeleteBlock={() => undefined}
                onPickPicture={() => undefined}
                onPickGalleryPictures={() => undefined}
                // A visitor's picture opens full screen, so the preview's does too.
                onOpenPicture={(url) => setViewerPicture(url)}
              />
            </div>
          </div>
        )}

        {/* ── Content Blocks ── */}
        {/* Tight under the header for a visitor (see the header's note); while editing
            the orange banner and the add-block buttons come first, so the padding stays
            what it was (they must not touch the title editor and the product picker).
            Edit mode keeps one `py-` pair on purpose: the save bar leaves room at the
            bottom through <html>, and a `pb-` here would count that twice
            (ShowcaseEditorLeave.test.tsx). */}
        <div className={`max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl mx-auto px-6 sm:px-10 lg:px-16 ${isEditing ? "py-6 sm:py-10" : "pt-3 sm:pt-4 pb-6 sm:pb-10"}`} hidden={previewing}>
          {isEditing && (
            <div className="mb-4 space-y-3">
              <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg text-sm text-orange-700 font-medium">
                🖊️ โหมดแก้ไข — แก้ไขข้อความในแต่ละบล็อกได้โดยตรง กดปุ่ม ✕ เพื่อลบบล็อก การเปลี่ยนแปลงทั้งหมดจะมีผลเมื่อกดบันทึกที่แถบด้านล่าง
              </div>
            </div>
          )}

          <ContentBlockList
            blocks={displayBlocks}
            editing={isEditing}
            imageAlt={imageAlt}
            uploadingBlockId={uploadingBlockId}
            onUpdateBlock={updateBlock}
            onBlockText={onBlockText}
            onMoveBlock={moveBlock}
            // A block with nothing in it goes at once; one with something asks first.
            onDeleteBlock={(block) => (blockHasContent(block) ? setPendingDeleteBlock(block) : handleDeleteBlock(block))}
            onPickPicture={(blockId) => {
              setReplacingBlockId(blockId);
              fileInputRef.current?.click();
            }}
            onPickGalleryPictures={(blockId) => {
              setGalleryUploadingId(blockId);
              galleryInputRef.current?.click();
            }}
            onOpenPicture={(url) => setViewerPicture(url)}
            emptyEditing={<BlockStartPanel {...addBlockHandlers} onUseTemplate={startFromTemplate} />}
            addBlockHandlers={addBlockHandlers}
          />

          {/* The bar that adds a block at the END of the page — under the blocks, once there is one (above
              them it would sit next to the first "+ เพิ่มตรงนี้" row, which adds at the START). Until then
              the start panel (in the list's empty state) says what to begin with. */}
          {isEditing && editBlocks.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 text-sm text-gray-500">เพิ่มบล็อกท้ายหน้า</p>
              <AddBlockBar {...addBlockHandlers} />
            </div>
          )}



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
                            <p className="mt-0.5 text-xs text-[var(--brand-text-soft)] line-clamp-1">{en}</p>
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
      {viewerPicture && (!isEditing || previewing) && (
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
            const next = afterOrphans.current;
            afterOrphans.current = null;
            if (next) setTimeout(() => router.push(next), 500);
          }}
        />
      )}

      {/* The one place the edits are saved or thrown away. */}
      {isEditing && (
        <EditorSaveBar
          dirty={dirty}
          uploading={uploading}
          saving={saving}
          onSave={() => void handleSaveEdit()}
          saveLabel="บันทึก"
          onCancel={handleCancelEdit}
          onPreview={togglePreview}
          previewing={previewing}
          containerClassName="max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl px-6 sm:px-10 lg:px-16"
        />
      )}
    </>
  );
}
