"use client";
import { useState, useRef, useEffect, useMemo, Suspense } from "react";
import AdminHomeButton from "../components/AdminHomeButton";
import { flushSync } from "react-dom";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../i18n/LanguageContext";
import SearchableDropdown from "../components/SearchableDropdown";
import type { SearchableDropdownOption } from "../components/SearchableDropdown";
import RichTextEditor from "../components/RichTextEditor";
import Toast, { useToastMessage } from "../components/Toast";
import ErrorModal from "../components/ErrorModal";
import ConfirmDialog from "../components/ConfirmDialog";
import { stripHtml } from "../lib/stripHtml";
import { richTextHtml } from "../lib/richTextDisplay";
import { useLeaveGuard, useLinkLeaveGuard, LeaveGuardModal } from "../components/LeaveGuard";
import EditorSaveBar from "../components/EditorSaveBar";
import AddBlockBar from "../components/contentBlocks/AddBlockBar";
import type { AddBlockHandlers } from "../components/contentBlocks/addBlockButtons";
import BlockStartPanel from "../components/contentBlocks/BlockStartPanel";
import ContentBlockList from "../components/contentBlocks/ContentBlockList";
import ContentProductBadge from "../components/contentBlocks/ContentProductBadge";
import EditorPreviewBanner from "../components/contentBlocks/EditorPreviewBanner";
import { blockHasContent, deleteBlockQuestion } from "../components/contentBlocks/deleteBlockQuestion";
import {
  insertBlockBefore,
  newGalleryBlock,
  newImageBlock,
  newSpecTableBlock,
  newTextBlock,
  newTextImageBlock,
  newYoutubeBlock,
  productPageTemplate,
} from "../components/contentBlocks/newBlocks";
import type { ContentBlock } from "../lib/types";
import { showcasePageTitle } from "../lib/showcaseSeo";
import { uploadFormData } from "../lib/uploadClient";
import { errorMessageOf } from "../lib/apiErrorMessage";
import { smallPictureSize, smallPictureWarning, type PictureSize } from "../lib/pictureSize";
import { LOGIN_PATH } from "../lib/loginPath";

// The full-screen viewer of a picture, for the preview's enlarge button: loaded only when one is pressed.
const PictureViewer = dynamic(() => import("../components/PictureViewer"), { ssr: false });

// What the toast says when the upload's answer has no reason of its own (the
// network, a proxy's error page) — Thai, never the browser's English.
const UPLOAD_IMAGE_FAILED = "อัปโหลดรูปไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";

/** A refused upload whose message is the reason the server gave. Anything else
 *  thrown while uploading (the network) says UPLOAD_IMAGE_FAILED instead. */
class UploadRefused extends Error {}

interface ProductCategory {
  id: number;
  name_th: string;
  name_en: string;
  name_zh: string;
}

interface ProductItem {
  id: string;
  categoryId: number;
  title_th: string;
  title_en: string;
  title_zh: string;
}

// PROJECT RULE — every dropdown on this page is `SearchableDropdown`, never a native
// `<select>` (AGENTS.md / ARCHITECTURE.md §11): the product picker below. The blocks' own
// settings (their ⚙ panel: size, which side the picture is on, the gap) live in the shared block list.

// The words of the primary button, and of the sentence under the heading that points at it.
const PUBLISH_LABEL = "เผยแพร่เนื้อหา";

// The width and padding of the content column on /showcase/[id]: the title, the product
// picker and the blocks use it here too, so a text wraps in the editor as it will on the
// page. Keep it the same as the real page's (ShowcaseClient.tsx).
const COLUMN_CLASS = "max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl mx-auto px-6 sm:px-10 lg:px-16";
const SAVE_BAR_COLUMN_CLASS = "max-w-4xl lg:max-w-5xl xl:max-w-6xl 2xl:max-w-7xl px-6 sm:px-10 lg:px-16";

/** The unpicked state of the product dropdown. Kept as a real (disabled) option
 * rather than only a placeholder so it renders in the list exactly like the
 * native `<option value="" disabled>` it replaces: visible, never re-selectable
 * once a product has been chosen. */
const PRODUCT_PLACEHOLDER = "-- กรุณาเลือก Product --";

function CreateContentInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isLoggedIn, isLoading } = useAuth();
  const { lang } = useLanguage();
  const [blocks, setBlocks] = useState<ContentBlock[]>([]);
  const [title, setTitle] = useState("");
  const [selectedProductId, setSelectedProductId] = useState<string>(
    searchParams.get("productId") ?? ""
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceImageInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  // The block the picture being added goes BEFORE: set when the picture button of a "+ เพิ่มตรงนี้" row
  // is pressed (undefined = at the end). handleImageUpload reads it once, at its start.
  const addImageBeforeRef = useRef<string | undefined>(undefined);
  const [replacingBlockId, setReplacingBlockId] = useState<string | null>(null);
  const [galleryUploadingId, setGalleryUploadingId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadingBlockId, setUploadingBlockId] = useState<string | null>(null);
  // The block whose ✕ was pressed while it holds something: it is deleted only after the question.
  const [pendingDeleteBlock, setPendingDeleteBlock] = useState<ContentBlock | null>(null);
  // The corner toast: an error or a warning (a small picture) stays 8 seconds,
  // a success 3, and its ✕ closes it by hand.
  const { toast, show: showToast, close: closeToast } = useToastMessage();
  const [errorModal, setErrorModal] = useState<{ isOpen: boolean; title?: string; message: string }>({
    isOpen: false,
    message: ""
  });

  // One press, one content. The ref is checked and set in the same breath (a
  // state would still read false for a second press in the same tick, before
  // the page re-renders); the state is what the button and the leave question
  // show.
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);

  // "ดูตัวอย่าง": the page as a visitor will see it, built from what is typed. The form stays mounted and is
  // only hidden while it shows (Quill would lose its undo history if it were rebuilt; the file inputs must
  // outlive an upload in flight). The full-screen picture is the preview's own enlarge button's.
  const [previewing, setPreviewing] = useState(false);
  const [viewerPicture, setViewerPicture] = useState<string | null>(null);

  // ── Unsaved-changes guard ──
  const formData = { title, blocks, selectedProductId };
  const { isDirty, guardedNavigate, setSnapshot, showModal, confirmLeave, cancelLeave, setShowModal } = useLeaveGuard(formData);
  // A link of the site (the navbar's too) is held back while something is typed. The
  // browser's Back button is NOT covered: it gives the page nothing to cancel.
  useLinkLeaveGuard(isDirty, guardedNavigate);

  // A picture is on its way to Cloudinary: it cannot be published until it is in.
  // Not `galleryUploadingId`: that only says which gallery the file picker was opened
  // for, and stays set when the picker is closed without a file.
  const uploading = isUploading || uploadingBlockId !== null;

  // The product picker's card, brought into view when a publish is refused for
  // having no product.
  const productCardRef = useRef<HTMLDivElement>(null);

  // Products from API
  const [allProducts, setAllProducts] = useState<ProductItem[]>([]);
  const [allCategories, setAllCategories] = useState<ProductCategory[]>([]);
  const [linkedProductIds, setLinkedProductIds] = useState<Set<string>>(new Set());

  // Redirect if not logged in
  useEffect(() => {
    if (!isLoading && !isLoggedIn) {
      router.replace(LOGIN_PATH);
    }
  }, [isLoggedIn, isLoading]);

  // Fetch products and categories from API
  useEffect(() => {
    const fetchProductsAndContents = async () => {
      try {
        const [prodRes, catRes, contRes] = await Promise.all([
          fetch("/api/products"),
          fetch("/api/products/categories"),
          fetch("/api/contents/all"),
        ]);
        if (prodRes.ok) setAllProducts(await prodRes.json());
        if (catRes.ok) setAllCategories(await catRes.json());
        if (contRes.ok) {
          const allContents = await contRes.json();
          const linkedIds = new Set<string>();
          allContents.forEach((c: any) => {
            if (c.productId) linkedIds.add(c.productId);
          });
          setLinkedProductIds(linkedIds);
        }
      } catch (err) {
        console.error("Error fetching data:", err);
      }
    };
    fetchProductsAndContents();
  }, []);

  /**
   * The product list, flattened for `SearchableDropdown`.
   *
   * `SearchableDropdown` has no `<optgroup>`, so the category that used to be
   * the group heading becomes each row's `subLabel` — the products keep the
   * exact same ORDER (category by category, products in API order within a
   * category), the same values (`p.id`, "" for the unpicked state), the same
   * disabled rows and the same label text as the native `<select>` had. A
   * product whose categoryId matches no category is left out, exactly as the
   * `<optgroup>` version left it out.
   */
  const productOptions = useMemo<SearchableDropdownOption[]>(() => {
    // The product this page was opened for (?productId=…) stays selectable even
    // when it is already linked — same exception the native <option> made.
    const preselectedProductId = searchParams.get("productId");
    return [
      { value: "", label: PRODUCT_PLACEHOLDER, disabled: true },
      ...allCategories.flatMap((cat) =>
        allProducts
          .filter((p) => p.categoryId === cat.id)
          .map((p) => {
            const isLinked = linkedProductIds.has(p.id);
            const title = stripHtml(p.title_en);
            return {
              value: p.id,
              label: isLinked
                ? `${title} (มี Content แล้ว - ต้องลบของเก่าก่อน)`
                : title,
              subLabel: stripHtml(cat.name_en),
              disabled: isLinked && p.id !== preselectedProductId,
            };
          })
      ),
    ];
  }, [allCategories, allProducts, linkedProductIds, searchParams]);

  const scrollToBlock = (id: string) => {
    setTimeout(() => {
      document.getElementById(`block-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
  };

  /** Puts a new block right before the block `beforeId` (at the end when there is no id, or no such block
   *  any more) and brings it into view. */
  const addBlock = (newBlock: ContentBlock, beforeId?: string) => {
    setBlocks((prev) => insertBlockBefore(prev, newBlock, beforeId));
    scrollToBlock(newBlock.id);
  };

  /** "เริ่มจากแม่แบบหน้าสินค้า" on the start panel (so only with no block): the template's five blocks become the page's
   *  blocks — ONE change, the page is unsaved — and the page scrolls to the first, as it does for a block that was added.
   *  (With no block the page's blocks are the template; blocks that were somehow there would stay, never be dropped.) */
  const startFromTemplate = () => {
    const template = productPageTemplate();
    setBlocks((prev) => [...prev, ...template]);
    scrollToBlock(template[0].id);
  };

  /** The amber warning for the pictures just uploaded (one entry per file), if any is small. */
  function warnIfSmall(sizes: (PictureSize | null)[]) {
    const warning = smallPictureWarning(sizes);
    if (warning) showToast(warning, "warning");
  }

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // The place asked for, read NOW (before the upload's await) and used up: it is only the id of a block.
    // If that block is deleted while the picture uploads, insertBlockBefore puts the picture at the end.
    const beforeId = addImageBeforeRef.current;
    addImageBeforeRef.current = undefined;

    setIsUploading(true);
    const formData = new FormData();
    formData.append("file", file);
    // Measured while the file uploads (never rejects, never holds the upload up).
    const sizeCheck = smallPictureSize(file);

    try {
      const response = await uploadFormData(formData);

      if (!response.ok) {
        throw new UploadRefused(await errorMessageOf(response, UPLOAD_IMAGE_FAILED));
      }

      const data = await response.json();
      addBlock(newImageBlock(data.url), beforeId);
      warnIfSmall([await sizeCheck]);
    } catch (error) {
      showToast(error instanceof UploadRefused ? error.message : UPLOAD_IMAGE_FAILED, "error");
      console.error(error);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleReplaceImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !replacingBlockId) return;

    setUploadingBlockId(replacingBlockId);
    const formData = new FormData();
    formData.append("file", file);
    const sizeCheck = smallPictureSize(file);

    try {
      const response = await uploadFormData(formData);
      if (!response.ok) throw new UploadRefused(await errorMessageOf(response, UPLOAD_IMAGE_FAILED));
      const data = await response.json();
      updateBlock(replacingBlockId, { imageUrl: data.url });
      warnIfSmall([await sizeCheck]);
    } catch (error) {
      showToast(error instanceof UploadRefused ? error.message : UPLOAD_IMAGE_FAILED, "error");
      console.error(error);
    } finally {
      setUploadingBlockId(null);
      setReplacingBlockId(null);
      if (replaceImageInputRef.current) {
        replaceImageInputRef.current.value = "";
      }
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || !galleryUploadingId) return;

    const block = blocks.find(b => b.id === galleryUploadingId);
    if (!block) return;

    const currentCount = block.imageUrls?.length || 0;
    const filesArray = Array.from(files);
    
    if (currentCount + filesArray.length > 10) {
      showToast("สามารถเพิ่มรูปได้ไม่เกิน 10 รูป", "error");
      return;
    }

    setUploadingBlockId(galleryUploadingId);
    const sizeChecks = filesArray.map((file) => smallPictureSize(file));

    try {
      const uploadPromises = filesArray.map(async (file) => {
        const formData = new FormData();
        formData.append("file", file);
        const res = await uploadFormData(formData);
        if (!res.ok) throw new UploadRefused(await errorMessageOf(res, UPLOAD_IMAGE_FAILED));
        const data = await res.json();
        return data.url;
      });

      const uploadedUrls = await Promise.all(uploadPromises);
      
      setBlocks(prev => prev.map(b => {
        if (b.id === galleryUploadingId) {
          return {
            ...b,
            imageUrls: [...(b.imageUrls || []), ...uploadedUrls]
          };
        }
        return b;
      }));
      warnIfSmall(await Promise.all(sizeChecks));
    } catch (error) {
      showToast(error instanceof UploadRefused ? error.message : UPLOAD_IMAGE_FAILED, "error");
      console.error(error);
    } finally {
      setUploadingBlockId(null);
      setGalleryUploadingId(null);
      if (galleryInputRef.current) {
        galleryInputRef.current.value = "";
      }
    }
  };

  // All block mutators use the functional setState form so async callbacks
  // (e.g. image upload completing) always merge into the LATEST blocks instead
  // of a stale snapshot — otherwise text typed during an upload gets wiped.
  const updateBlock = (id: string, updates: Partial<ContentBlock>) => {
    setBlocks((prev) =>
      prev.map((block) => (block.id === id ? { ...block, ...updates } : block))
    );
  };

  const deleteBlock = (id: string) => {
    setBlocks((prev) => prev.filter((block) => block.id !== id));
  };

  const moveBlock = (id: string, direction: "up" | "down") => {
    setBlocks((prev) => {
      const index = prev.findIndex((b) => b.id === id);
      if (
        (direction === "up" && index > 0) ||
        (direction === "down" && index < prev.length - 1)
      ) {
        const newBlocks = [...prev];
        const swapIndex = direction === "up" ? index - 1 : index + 1;
        [newBlocks[index], newBlocks[swapIndex]] = [
          newBlocks[swapIndex],
          newBlocks[index],
        ];
        return newBlocks;
      }
      return prev;
    });
  };

  /** "ดูตัวอย่าง" / "กลับไปแก้ไข": nothing is published, sent or changed — only which of the two is in front. */
  const togglePreview = () => {
    if (previewing) setViewerPicture(null);
    setPreviewing(!previewing);
    window.scrollTo({ top: 0 });
  };

  /** A check of the publish refused: what it says is about the form, so the form comes back first. The form is on the
   *  screen when this returns (flushSync): something inside it can be scrolled to at once, which a `hidden` card cannot. */
  const leavePreview = () => {
    if (!previewing) return;
    flushSync(() => {
      setPreviewing(false);
      setViewerPicture(null);
    });
    window.scrollTo({ top: 0 });
  };

  const handleSubmit = async () => {
    if (!stripHtml(title).trim()) {
      leavePreview();
      showToast("กรุณากรอกหัวข้อคอนเทนต์", "error");
      return;
    }
    if (stripHtml(title).length > 255) {
      leavePreview();
      setErrorModal({ isOpen: true, message: "หัวข้อคอนเทนต์ต้องมีความยาวไม่เกิน 255 ตัวอักษร" });
      return;
    }
    // A content always belongs to a product (the edit page refuses one without,
    // and the content list is read through it). Before the lock below, so a
    // refused press can be repeated once a product is picked.
    if (!selectedProductId) {
      leavePreview();
      showToast("กรุณาเลือกสินค้าที่จะผูกกับเนื้อหานี้", "error");
      productCardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (blocks.length === 0) {
      leavePreview();
      showToast("กรุณาเพิ่มเนื้อหาอย่างน้อย 1 บล็อก", "error");
      return;
    }

    // After the checks above: a press that is refused for a missing title does
    // not take the lock.
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);

    const contentData = {
      id: crypto.randomUUID(),
      title,
      blocks,
      createdAt: new Date().toISOString(),
      productId: selectedProductId || null,
    };

    try {
      // Save to API
      const response = await fetch("/api/contents", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(contentData),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || "บันทึกคอนเทนต์ไม่สำเร็จ");
      }

      // Redirect to showcase page. The lock stays on: the page is leaving, and
      // a press now would publish the same content a second time.
      setSnapshot();
      router.push(`/showcase/${contentData.id}`);
    } catch (error: any) {
      console.error(error);
      setErrorModal({ isOpen: true, message: error.message || "เกิดข้อผิดพลาดในการบันทึกข้อมูล กรุณาลองใหม่อีกครั้ง" });
      // A failure releases the lock: the admin can press again.
      savingRef.current = false;
      setSaving(false);
    }
  };

  // What the add bar (once there is a block), every block's "+ เพิ่มตรงนี้" row and the start panel
  // (until then) call: the same six handlers, so a block is added the same way from any of them. The
  // rows pass the id of the block they sit above; the bar and the panel pass nothing (= the end).
  const addBlockHandlers: AddBlockHandlers = {
    onAddText: (beforeId) => addBlock(newTextBlock(), beforeId),
    onAddImage: (beforeId) => {
      addImageBeforeRef.current = beforeId;
      fileInputRef.current?.click();
    },
    addingImage: isUploading,
    onAddTextImage: (beforeId) => addBlock(newTextImageBlock(), beforeId),
    onAddGallery: (beforeId) => addBlock(newGalleryBlock(), beforeId),
    onAddYoutube: (beforeId) => addBlock(newYoutubeBlock(), beforeId),
    onAddSpecTable: (beforeId) => addBlock(newSpecTableBlock(), beforeId),
  };

  // The alt text of the pictures: what the page is about, as the real page will give it.
  const selectedProduct = allProducts.find((p) => p.id === selectedProductId);
  const imageAlt = showcasePageTitle(title, selectedProduct) || "Profin Lab Scale";

  return (
    <div className="min-h-screen bg-gray-50 py-12">
      {/* At the top: at the bottom it would sit on the save bar's button. */}
      {toast && <Toast message={toast.message} type={toast.type} onClose={closeToast} placement="top" />}
      <LeaveGuardModal
        show={showModal}
        onSave={async () => { setShowModal(false); await handleSubmit(); }}
        onDiscard={confirmLeave}
        onCancel={cancelLeave}
        saving={saving}
        documentLabel="เนื้อหา"
      />
      {/* Before a block with something in it is deleted. Nothing is saved yet here, so the
          delete is final the moment it is made (no "takes effect on save" in the question). */}
      {pendingDeleteBlock && (
        <ConfirmDialog
          message={deleteBlockQuestion(pendingDeleteBlock, { savedLater: false })}
          onConfirm={() => {
            deleteBlock(pendingDeleteBlock.id);
            setPendingDeleteBlock(null);
          }}
          onCancel={() => setPendingDeleteBlock(null)}
        />
      )}
      <div className={COLUMN_CLASS} hidden={previewing}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
          <div>
            <h1 className="text-4xl font-bold mb-2 text-gray-900">สร้างเนื้อหาใหม่</h1>
            <p className="text-gray-600">
              {`เพิ่มข้อความ รูปภาพ แกลเลอรี หรือวิดีโอ แล้วกด "${PUBLISH_LABEL}" ที่แถบด้านล่าง`}
            </p>
          </div>
          <AdminHomeButton guard={guardedNavigate} className="self-start sm:self-auto" />
        </div>

        {/* Title Input */}
        <div className="bg-white rounded-lg shadow p-6 mb-6">
          <label className="block text-sm font-semibold mb-2 text-gray-700">
            หัวข้อ
          </label>
          <div className="w-full bg-white border border-gray-200 rounded">
            <RichTextEditor
              value={title}
              onChange={setTitle}
              placeholder="พิมพ์หัวข้อ..."
              compact
            />
          </div>
        </div>

        {/* Product Selector */}
        <div ref={productCardRef} className="bg-white rounded-lg shadow p-6 mb-6">
          <label className="block text-sm font-semibold mb-2 text-gray-700">
            ผูกกับ Product (จำเป็น)
          </label>
          {/* Searchable: the catalog is long, so the search box earns its place here. */}
          <SearchableDropdown
            options={productOptions}
            value={selectedProductId}
            onChange={setSelectedProductId}
            placeholder={PRODUCT_PLACEHOLDER}
            className="w-full"
            buttonClassName="px-4 py-2"
          />
          {selectedProductId && (
            <p className="mt-2 text-xs text-orange-600 font-medium">
              ✅ จะผูก content นี้กับ: {stripHtml(allProducts.find((p) => p.id === selectedProductId)?.title_en || "")}
            </p>
          )}
        </div>

        {/* The file pickers the buttons and the blocks open: add a picture block, replace
            the picture of a block, add pictures to a gallery. They stay here whether or not
            the page has a block yet. */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleImageUpload}
          className="hidden"
        />
        <input
          ref={replaceImageInputRef}
          type="file"
          accept="image/*"
          onChange={handleReplaceImageUpload}
          className="hidden"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={handleGalleryUpload}
          className="hidden"
        />

        {/* Content Blocks — the same list, with the same controls, as /showcase/[id] in edit mode. */}
        <div className="mb-8">
          <ContentBlockList
            blocks={blocks}
            editing
            imageAlt={imageAlt}
            uploadingBlockId={uploadingBlockId}
            onUpdateBlock={updateBlock}
            onBlockText={(id, html) => updateBlock(id, { content: html })}
            onMoveBlock={moveBlock}
            // A block with nothing in it goes at once; one with something asks first.
            onDeleteBlock={(block) => (blockHasContent(block) ? setPendingDeleteBlock(block) : deleteBlock(block.id))}
            onPickPicture={(blockId) => {
              setReplacingBlockId(blockId);
              replaceImageInputRef.current?.click();
            }}
            onPickGalleryPictures={(blockId) => {
              setGalleryUploadingId(blockId);
              galleryInputRef.current?.click();
            }}
            // Never called while editing: a picture only opens full screen on the visitor's page.
            onOpenPicture={() => undefined}
            emptyEditing={<BlockStartPanel {...addBlockHandlers} onUseTemplate={startFromTemplate} />}
            addBlockHandlers={addBlockHandlers}
          />

          {/* The bar that adds a block at the END of the page — under the blocks, once there is one (above
              them it would sit next to the first "+ เพิ่มตรงนี้" row, which adds at the START). Until then
              the start panel (in the list's empty state) says what to begin with. */}
          {blocks.length > 0 && (
            <div className="mt-4">
              <p className="mb-2 text-sm text-gray-500">เพิ่มบล็อกท้ายหน้า</p>
              <AddBlockBar {...addBlockHandlers} />
            </div>
          )}
        </div>

        {/* Back Link */}
        <div className="mt-4 text-center">
          <a href="/" className="text-gray-600 hover:text-gray-900">
            ← กลับหน้าแรก
          </a>
        </div>
      </div>

      {/* ── Preview ("ดูตัวอย่าง") ──
          The page as a visitor will see it, from what is typed now, in the real page's column (COLUMN_CLASS and the
          paddings of /showcase/[id]): the banner, then the heading, the badge (the shared component) and the blocks
          (the same list, `editing` off, with its own id prefix because the form's list is on the page too, hidden).
          Nothing here is sent anywhere. */}
      {previewing && (
        <div data-testid="editor-preview">
          <div className={COLUMN_CLASS}>
            <EditorPreviewBanner note="ยังไม่ได้เผยแพร่" onBack={togglePreview} />
          </div>
          <div className="mt-6 bg-white">
            <div className={`${COLUMN_CLASS} pt-8 sm:pt-12 pb-3 sm:pb-4`}>
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div className="flex-1 min-w-0">
                  <h1 className="rich-text text-3xl sm:text-4xl font-bold text-gray-900 wrap-break-word" dangerouslySetInnerHTML={{ __html: richTextHtml(title) }} />
                  {selectedProductId ? <ContentProductBadge productId={selectedProductId} products={allProducts} lang={lang} /> : null}
                </div>
              </div>
            </div>
            <div className={`${COLUMN_CLASS} pt-3 sm:pt-4 pb-6 sm:pb-10`}>
              <ContentBlockList
                blocks={blocks}
                editing={false}
                blockIdPrefix="preview-block-"
                imageAlt={imageAlt}
                uploadingBlockId={null}
                // Nothing below is called while `editing` is off, but the list wants them.
                onUpdateBlock={updateBlock}
                onBlockText={(id, html) => updateBlock(id, { content: html })}
                onMoveBlock={moveBlock}
                onDeleteBlock={() => undefined}
                onPickPicture={() => undefined}
                onPickGalleryPictures={() => undefined}
                // A visitor's picture opens full screen, so the preview's does too.
                onOpenPicture={(url) => setViewerPicture(url)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Full-screen view of a picture of the preview */}
      {viewerPicture && previewing && (
        <PictureViewer images={[viewerPicture]} startIndex={0} alt={imageAlt} onClose={() => setViewerPicture(null)} />
      )}

      {/* The one way to publish; it lives in the bar so it is always in reach. */}
      <EditorSaveBar
        dirty={isDirty}
        uploading={uploading}
        saving={saving}
        onSave={handleSubmit}
        saveLabel={PUBLISH_LABEL}
        uploadingSaveLabel="กำลังอัปโหลด..."
        onPreview={togglePreview}
        previewing={previewing}
        containerClassName={SAVE_BAR_COLUMN_CLASS}
      />

      <ErrorModal
        isOpen={errorModal.isOpen}
        title={errorModal.title}
        message={errorModal.message}
        onClose={() => setErrorModal({ ...errorModal, isOpen: false })}
      />
    </div>
  );
}

export default function CreateContent() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-gray-50"><p className="text-gray-500">กำลังโหลด...</p></div>}>
      <CreateContentInner />
    </Suspense>
  );
}
