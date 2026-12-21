"use client";
import { useState, useRef, useEffect, use } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../../context/AuthContext";
import RichTextEditor from "../../components/RichTextEditor";
import type { RichTextChangeSource } from "../../components/RichTextEditor";
import Toast, { useToastMessage } from "../../components/Toast";
import ErrorModal from "../../components/ErrorModal";
import MultiSelectDropdown from "../../components/MultiSelectDropdown";
import SearchableDropdown from "../../components/SearchableDropdown";
import type { SearchableDropdownOption } from "../../components/SearchableDropdown";
import ImageDeleteConfirmDialog, { type OrphanedImage } from "../../components/ImageDeleteConfirmDialog";
import { stripHtml } from "../../lib/stripHtml";
import { useLeaveGuard } from "../../components/LeaveGuard";
import AdminHomeButton from "../../components/AdminHomeButton";
import { uploadFormData } from "../../lib/uploadClient";
import { errorMessageOf } from "../../lib/apiErrorMessage";
import { createCategory, withCategory, type ProductCategory } from "../../lib/productCategoryClient";
import { PRODUCTS_PATH } from "../../lib/catalogPaths";
import { LOGIN_PATH } from "../../lib/loginPath";

// What the toast says when the upload's answer has no reason of its own (the
// network, a proxy's error page) — Thai, never the browser's English.
const UPLOAD_IMAGE_FAILED = "อัปโหลดรูปไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";

/** Everything the unsaved-changes guard watches. The key ORDER here is the order
 *  of the fingerprint (a JSON string): the object loaded from the server, the one
 *  made after a save and the live form must all list the keys in this order. */
interface EditFormData {
  titleTh: string;
  titleEn: string;
  titleZh: string;
  descTh: string;
  descEn: string;
  descZh: string;
  imageUrl: string;
  selectedCategoryId: number | "new";
  selectedSupplierIds: string[];
  bestSellerRank: number | "";
  showBestSellerBadge: boolean;
  newCatTh: string;
  newCatEn: string;
  newCatZh: string;
}
type RichField = "titleTh" | "titleEn" | "titleZh" | "descTh" | "descEn" | "descZh" | "newCatTh" | "newCatEn" | "newCatZh";

export default function EditProduct({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter();
  const { isLoggedIn, isLoading } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Unwrap params using `use()`
  const resolvedParams = use(params);
  const productId = resolvedParams.id;

  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [allProducts, setAllProducts] = useState<any[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<string[]>([]);
  const [loadingProduct, setLoadingProduct] = useState(true);

  const [titleTh, setTitleTh] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [titleZh, setTitleZh] = useState("");
  const [descTh, setDescTh] = useState("");
  const [descEn, setDescEn] = useState("");
  const [descZh, setDescZh] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | "new">(0);
  const [newCatTh, setNewCatTh] = useState("");
  const [newCatEn, setNewCatEn] = useState("");
  const [newCatZh, setNewCatZh] = useState("");
  const [bestSellerRank, setBestSellerRank] = useState<number | "">("");
  const [showBestSellerBadge, setShowBestSellerBadge] = useState<boolean>(true);
  const [imageUrl, setImageUrl] = useState("");
  const [imagePreview, setImagePreview] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { toast, show: showToast, close: closeToast } = useToastMessage();
  const [errorModal, setErrorModal] = useState<{ isOpen: boolean; title?: string; message: string }>({
    isOpen: false,
    message: ""
  });
  const [orphanedImages, setOrphanedImages] = useState<OrphanedImage[]>([]);

  // ── Unsaved-changes guard (beforeunload only) ──
  // Everything a save sends, and the new category's names too (a change to them
  // was lost without a word). The baseline is set from what was LOADED, and again
  // from what was SAVED — never from the render's own state, which a callback
  // made earlier would see as the empty form.
  const editData: EditFormData = {
    titleTh, titleEn, titleZh, descTh, descEn, descZh, imageUrl, selectedCategoryId, selectedSupplierIds, bestSellerRank,
    showBestSellerBadge, newCatTh, newCatEn, newCatZh,
  };
  const { setSnapshot: setEditSnapshot, patchSnapshot } = useLeaveGuard(editData);

  // A rich-text field's onChange. When the editor rewrites the text it was
  // given (it tidies stored HTML as it opens it) the new text is also the new
  // baseline: nobody typed it. No source at all (a mock, an old caller) counts
  // as the admin's own change.
  const onRich = (key: RichField, set: (html: string) => void) => (html: string, source?: RichTextChangeSource) => {
    set(html);
    if (source !== undefined && source !== "user") patchSnapshot({ [key]: html });
  };

  // Redirect if not logged in
  useEffect(() => {
    if (!isLoading && !isLoggedIn) {
      router.replace(LOGIN_PATH);
    }
  }, [isLoggedIn, isLoading, router]);

  // Fetch categories and suppliers
  useEffect(() => {
    const fetchData = async () => {
      try {
        const [catRes, supRes, prodRes] = await Promise.all([
          fetch("/api/products/categories"),
          fetch("/api/suppliers"),
          fetch("/api/products")
        ]);
        if (catRes.ok) {
          const data = await catRes.json();
          setCategories(data);
        }
        if (supRes.ok) {
          const supData = await supRes.json();
          setSuppliers(supData);
        }
        if (prodRes.ok) {
          const prodData = await prodRes.json();
          setAllProducts(prodData);
        }
      } catch (err) {
        console.error("Error fetching data:", err);
      } finally {
        setLoadingCategories(false);
      }
    };
    fetchData();
  }, []);

  // Fetch product data
  useEffect(() => {
    const fetchProduct = async () => {
      if (!productId) return;
      try {
        const res = await fetch(`/api/products/${productId}`);
        if (!res.ok) {
          throw new Error("ไม่พบสินค้านี้");
        }
        const data = await res.json();
        // What the form holds once loaded — also the baseline the guard compares
        // with. (This effect's own `setEditSnapshot()` would close over the first
        // render's EMPTY form, which made the page "unsaved" the moment it opened.)
        const loaded: EditFormData = {
          titleTh: data.title_th || "",
          titleEn: data.title_en || "",
          titleZh: data.title_zh || "",
          descTh: data.desc_th || "",
          descEn: data.desc_en || "",
          descZh: data.desc_zh || "",
          imageUrl: data.image || "",
          selectedCategoryId: data.categoryId,
          selectedSupplierIds: data.supplierIds || [],
          bestSellerRank: data.bestSellerRank ?? "",
          showBestSellerBadge: data.showBestSellerBadge !== false,
          newCatTh: "",
          newCatEn: "",
          newCatZh: "",
        };
        setTitleTh(loaded.titleTh);
        setTitleEn(loaded.titleEn);
        setTitleZh(loaded.titleZh);
        setDescTh(loaded.descTh);
        setDescEn(loaded.descEn);
        setDescZh(loaded.descZh);
        setSelectedCategoryId(loaded.selectedCategoryId);
        setImageUrl(loaded.imageUrl);
        setImagePreview(loaded.imageUrl);
        setSelectedSupplierIds(loaded.selectedSupplierIds);
        setBestSellerRank(loaded.bestSellerRank);
        setShowBestSellerBadge(loaded.showBestSellerBadge);
        setEditSnapshot(loaded);
      } catch (err) {
        // Nothing was loaded, so nothing is snapshotted.
        console.error("Error fetching product:", err);
        showToast("ไม่พบข้อมูลสินค้า", "error");
        router.push(PRODUCTS_PATH);
      } finally {
        setLoadingProduct(false);
      }
    };
    fetchProduct();
  }, [productId, router]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const response = await uploadFormData(formData);

      if (!response.ok) {
        // The reason the answer carries (the picture is too big, the session ended…).
        showToast(await errorMessageOf(response, UPLOAD_IMAGE_FAILED), "error");
        return;
      }

      const data = await response.json();
      setImageUrl(data.url);
      setImagePreview(data.url);
    } catch (error) {
      showToast(UPLOAD_IMAGE_FAILED, "error");
      console.error(error);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async () => {
    if (!stripHtml(titleTh).trim() && !stripHtml(titleEn).trim()) {
      showToast("กรุณากรอกชื่อสินค้าอย่างน้อย 1 ภาษา", "error");
      return;
    }
    if (!imageUrl) {
      showToast("กรุณาอัปโหลดรูปภาพสินค้า", "error");
      return;
    }

    if (stripHtml(titleTh).length > 255 || stripHtml(titleEn).length > 255 || stripHtml(titleZh).length > 255) {
      setErrorModal({ isOpen: true, message: "ชื่อสินค้าต้องมีความยาวไม่เกิน 255 ตัวอักษร" });
      return;
    }
    if (stripHtml(descTh).length > 10000 || stripHtml(descEn).length > 10000 || stripHtml(descZh).length > 10000) {
      setErrorModal({ isOpen: true, message: "รายละเอียดสินค้าต้องมีความยาวไม่เกิน 10,000 ตัวอักษร" });
      return;
    }

    setIsSubmitting(true);

    try {
      let finalCategoryId = selectedCategoryId;
      const madeCategory = selectedCategoryId === "new";

      // 1. Create new category if selected
      if (madeCategory) {
        if (!newCatTh.trim() || !newCatEn.trim()) {
          throw new Error("กรุณากรอกชื่อหมวดหมู่ใหม่ให้ครบถ้วน (อย่างน้อยไทยและอังกฤษ)");
        }

        // The server's reason when it refuses (e.g. a name over 255 characters).
        const newCat = await createCategory({ th: newCatTh, en: newCatEn, zh: newCatZh });
        finalCategoryId = newCat.id;
        // The category exists from here on, whatever happens to the product
        // save below: the form now says "this category" instead of "new", or
        // pressing save again would create the same category a second time.
        setCategories((list) => withCategory(list, newCat));
        setSelectedCategoryId(newCat.id);
        setNewCatTh("");
        setNewCatEn("");
        setNewCatZh("");
      }

      // 2. Update the product
      const productData = {
        categoryId: finalCategoryId,
        image: imageUrl,
        title_th: titleTh || titleEn,
        title_en: titleEn || titleTh,
        title_zh: titleZh || titleEn || titleTh,
        desc_th: descTh,
        desc_en: descEn,
        desc_zh: descZh,
        supplierIds: selectedSupplierIds,
        bestSellerRank: bestSellerRank === "" ? null : Number(bestSellerRank),
        showBestSellerBadge: showBestSellerBadge,
      };
      
      const response = await fetch(`/api/products/${productId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(productData),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || "แก้ไขสินค้าไม่สำเร็จ");
      }

      // Saved: this is the baseline now, so nothing asks "leave without saving?"
      // in the second before the page goes to the product list (/products), nor
      // while the old-picture question is open. Built from the values the save used (the
      // closure still holds "new" for the category when one was just made, and
      // the form has already moved on to its id and emptied the new names).
      setEditSnapshot({
        titleTh, titleEn, titleZh, descTh, descEn, descZh, imageUrl,
        selectedCategoryId: finalCategoryId,
        selectedSupplierIds, bestSellerRank, showBestSellerBadge,
        newCatTh: madeCategory ? "" : newCatTh,
        newCatEn: madeCategory ? "" : newCatEn,
        newCatZh: madeCategory ? "" : newCatZh,
      });

      showToast("บันทึกการแก้ไขสำเร็จ", "success");

      // Check if the server returned orphaned images (old image that was replaced)
      const resData = await response.json();
      if (resData.orphanedImages?.length > 0) {
        setOrphanedImages(resData.orphanedImages.map((url: string) => ({
          url,
          reason: "เปลี่ยนรูปสินค้า"
        })));
      } else {
        setTimeout(() => {
          router.push(PRODUCTS_PATH);
        }, 1000);
      }
    } catch (error: any) {
      console.error(error);
      setErrorModal({ isOpen: true, message: error.message || "เกิดข้อผิดพลาดในการบันทึกข้อมูล กรุณาลองใหม่อีกครั้ง" });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading || loadingProduct) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <svg className="animate-spin h-10 w-10 text-orange-500" viewBox="0 0 24 24" fill="none">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
        </svg>
      </div>
    );
  }

  // ── Category dropdown options ─────────────────────────────────────────────
  // Same list, same order as the <select> this replaced: every category, then
  // "+ เพิ่มหมวดหมู่ใหม่..." last. `stripHtml` because the names are authored in
  // RichTextEditor, exactly as the old <option> bodies did it.
  const categoryOptions: SearchableDropdownOption[] = [
    ...categories.map((cat) => ({
      value: String(cat.id),
      label: `${stripHtml(cat.name_th)} / ${stripHtml(cat.name_en)}`,
    })),
    { value: "new", label: "+ เพิ่มหมวดหมู่ใหม่..." },
  ];
  /**
   * This product may point at a category that is no longer in the list (the
   * category was deleted, or the categories fetch failed). SearchableDropdown
   * shows its placeholder for a value it has no option for, which would read as
   * "nothing chosen" and hide the link the product still carries — and the save
   * below sends that same id straight back. Prepending a synthetic option keeps
   * it visible and labelled — same trick as `app/customers/EquipmentTab.tsx`
   * (~line 279). Kept identical to `create-product/page.tsx`.
   */
  if (
    typeof selectedCategoryId === "number" &&
    selectedCategoryId > 0 &&
    !categories.some((cat) => cat.id === selectedCategoryId)
  ) {
    categoryOptions.unshift({
      value: String(selectedCategoryId),
      label: `หมวดหมู่เดิม (#${selectedCategoryId})`,
      subLabel: "ไม่พบในรายการหมวดหมู่ปัจจุบัน",
    });
  }

  return (
    <div className="min-h-screen bg-gray-50 py-12">
      {toast && <Toast message={toast.message} type={toast.type} onClose={closeToast} />}
      <main className="max-w-4xl mx-auto px-4">
        {/* A page load, so the unsaved-form warning (beforeunload) still asks. */}
        <AdminHomeButton guard={(href) => window.location.assign(href)} className="mb-4" />
        <h1 className="text-4xl font-bold mb-2 text-gray-900">แก้ไขสินค้า</h1>
        <p className="text-gray-600 mb-8">
          Edit product — แก้ไขข้อมูลสินค้าและอัปเดตรูปภาพ
        </p>

        {/* Category Selector */}
        <div className="bg-white rounded-lg shadow p-6 mb-6">
          <label className="block text-sm font-semibold mb-2 text-gray-700">
            📁 หมวดหมู่สินค้า
          </label>
          {loadingCategories ? (
            <div className="text-gray-400 text-sm">กำลังโหลดหมวดหมู่...</div>
          ) : (
            <div className="space-y-4">
              {/* Every dropdown in this project is `SearchableDropdown`, never a
                  native <select> (AGENTS.md, ARCHITECTURE.md §11): the OPERATING
                  SYSTEM paints a native one, so on a dark-mode machine it opens
                  as a dark grey popup in the middle of this white form. The
                  search box stays (`searchable` defaults true) — the category
                  list is admin-editable from this very control and grows.
                  buttonClassName restates the old <select>'s px-4 py-2, base
                  text size and orange focus ring so the box, height and spacing
                  are unchanged. No validation is lost in the swap: the <select>
                  carried no `required` and no `:invalid` styling, and the only
                  save-time check this control feeds — the newCatTh/newCatEn
                  guard for the "new" branch in `handleSubmit` — is untouched. */}
              <SearchableDropdown
                options={categoryOptions}
                value={String(selectedCategoryId)}
                onChange={(val) => {
                  setSelectedCategoryId(val === "new" ? "new" : Number(val));
                }}
                placeholder="เลือกหมวดหมู่..."
                buttonClassName="px-4 py-2 text-base focus:outline-none focus:ring-2 focus:ring-orange-500"
              />

              {/* New Category Inputs */}
              {selectedCategoryId === "new" && (
                <div className="p-4 bg-orange-50 border border-orange-100 rounded-lg space-y-3">
                  <p className="text-sm font-semibold text-orange-800">สร้างหมวดหมู่ใหม่</p>
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1">🇹🇭 ภาษาไทย</label>
                    <RichTextEditor
                      value={newCatTh}
                      onChange={onRich("newCatTh", setNewCatTh)}
                      placeholder="ชื่อหมวดหมู่ภาษาไทย..."
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1">🇬🇧 English</label>
                    <RichTextEditor
                      value={newCatEn}
                      onChange={onRich("newCatEn", setNewCatEn)}
                      placeholder="Category name in English..."
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1">🇨🇳 中文</label>
                    <RichTextEditor
                      value={newCatZh}
                      onChange={onRich("newCatZh", setNewCatZh)}
                      placeholder="分类名称..."
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Suppliers Section */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 space-y-6 mb-6">
          <h2 className="text-xl font-bold text-gray-800 border-b border-gray-100 pb-4">ซัพพลายเออร์</h2>
          <div className="space-y-3">
            <label className="block text-sm font-semibold text-gray-700">เลือกซัพพลายเออร์ (เลือกได้มากกว่า 1)</label>
            {suppliers.length === 0 ? (
              <p className="text-sm text-gray-500">ยังไม่มีซัพพลายเออร์ในระบบ</p>
            ) : (
              <MultiSelectDropdown
                options={suppliers.map(sup => ({
                  value: sup.id,
                  label: sup.companyName
                }))}
                values={selectedSupplierIds}
                onChange={setSelectedSupplierIds}
                placeholder="เลือกซัพพลายเออร์..."
              />
            )}
          </div>
        </div>

        {/* Product Image */}
        <div className="bg-white rounded-lg shadow p-6 mb-6">
          <label className="block text-sm font-semibold mb-2 text-gray-700">
            🖼️ รูปภาพสินค้า
          </label>
          <div className="flex flex-col items-center gap-4">
            {imagePreview ? (
              <div className="relative">
                {/* We use next/image or standard img for preview. Using img for blob/external url consistency here */}
                <img
                  src={imagePreview}
                  alt="Preview"
                  className="max-w-full max-h-80 rounded-lg border border-gray-200"
                />
                <button
                  onClick={() => {
                    setImageUrl("");
                    setImagePreview("");
                  }}
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-red-500 text-white hover:bg-red-600 flex items-center justify-center text-sm font-bold shadow"
                >
                  ✕
                </button>
              </div>
            ) : (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="w-full h-48 border-2 border-dashed border-gray-300 rounded-lg flex flex-col items-center justify-center gap-2 cursor-pointer hover:border-orange-400 hover:bg-orange-50 transition"
              >
                {isUploading ? (
                  <>
                    <svg className="animate-spin h-8 w-8 text-orange-500" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                    <span className="text-gray-500 font-medium">กำลังอัปโหลด...</span>
                  </>
                ) : (
                  <>
                    <svg className="w-10 h-10 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    <span className="text-gray-500 font-medium">คลิกเพื่ออัปโหลดรูปภาพใหม่</span>
                    <span className="text-gray-400 text-xs">PNG, JPG, WEBP</span>
                  </>
                )}
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageUpload}
              className="hidden"
            />
          </div>
        </div>

        {/* Best Seller Inputs */}
        <div className="bg-white rounded-lg shadow p-6 mb-6">
          <label className="block text-sm font-semibold mb-4 text-gray-700">
            🌟 สินค้าขายดี (Best Seller)
          </label>
          <div className="flex flex-col sm:flex-row gap-6 sm:items-center">
            <div className="flex flex-col gap-1">
              <label className="text-sm font-medium text-gray-700">อันดับ Best Seller</label>
              <SearchableDropdown
                options={[
                  { value: "", label: "ไม่มีลำดับ", subLabel: "ไม่เป็นสินค้าขายดี" },
                  ...Array.from({ length: 50 }, (_, i) => {
                    const rank = i + 1;
                    const existing = allProducts.find(p => p.bestSellerRank === rank);
                    return {
                      value: String(rank),
                      label: `อันดับ ${rank}`,
                      subLabel: existing ? (existing.id === productId ? "(อันดับปัจจุบัน)" : `ใช้งานอยู่โดย: ${stripHtml(existing.title_th || existing.title_en || "ไม่มีชื่อ")}`) : "ว่าง",
                      disabled: !!existing && existing.id !== productId
                    };
                  })
                ]}
                value={bestSellerRank === "" ? "" : String(bestSellerRank)}
                onChange={(val) => setBestSellerRank(val === "" ? "" : Number(val))}
                placeholder="เลือกอันดับ..."
                className="w-56"
              />
            </div>
            
            <div className="flex items-center gap-2 mt-2 sm:mt-0 pt-2 sm:pt-4">
              <input
                type="checkbox"
                id="showBadge"
                checked={showBestSellerBadge}
                onChange={(e) => setShowBestSellerBadge(e.target.checked)}
                className="w-5 h-5 text-orange-500 border-gray-300 rounded focus:ring-orange-500"
              />
              <label htmlFor="showBadge" className="text-sm font-medium text-gray-700 cursor-pointer select-none">
                แสดงป้าย Best Seller 🌟
              </label>
            </div>
          </div>
        </div>

        {/* Title Inputs */}
        <div className="bg-white rounded-lg shadow p-6 mb-6">
          <label className="block text-sm font-semibold mb-4 text-gray-700">
            📝 ชื่อสินค้า
          </label>
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">🇹🇭 ภาษาไทย</label>
              <RichTextEditor
                value={titleTh}
                onChange={onRich("titleTh", setTitleTh)}
                placeholder="ชื่อสินค้าภาษาไทย..."
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">🇬🇧 English</label>
              <RichTextEditor
                value={titleEn}
                onChange={onRich("titleEn", setTitleEn)}
                placeholder="Product name in English..."
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">🇨🇳 中文</label>
              <RichTextEditor
                value={titleZh}
                onChange={onRich("titleZh", setTitleZh)}
                placeholder="产品名称..."
              />
            </div>
          </div>
        </div>

        {/* Description Inputs */}
        <div className="bg-white rounded-lg shadow p-6 mb-6">
          <label className="block text-sm font-semibold mb-4 text-gray-700">
            📋 รายละเอียดสินค้า
          </label>
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">🇹🇭 ภาษาไทย</label>
              <RichTextEditor
                value={descTh}
                onChange={onRich("descTh", setDescTh)}
                placeholder="รายละเอียดสินค้าภาษาไทย..."
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">🇬🇧 English</label>
              <RichTextEditor
                value={descEn}
                onChange={onRich("descEn", setDescEn)}
                placeholder="Product description in English..."
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 mb-1">🇨🇳 中文</label>
              <RichTextEditor
                value={descZh}
                onChange={onRich("descZh", setDescZh)}
                placeholder="产品描述..."
              />
            </div>
          </div>
        </div>

        {/* Submit */}
        <button
          onClick={handleSubmit}
          disabled={isSubmitting}
          className="w-full px-8 py-4 bg-orange-500 text-white font-bold text-lg rounded-lg hover:bg-orange-600 transition disabled:opacity-60 flex items-center justify-center gap-2"
        >
          {isSubmitting ? (
            <>
              <svg className="animate-spin h-5 w-5 text-white" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              กำลังบันทึก...
            </>
          ) : (
            "💾 บันทึกการแก้ไข"
          )}
        </button>

        {/* Back Link */}
        <div className="mt-4 text-center">
          <a href={PRODUCTS_PATH} className="text-gray-600 hover:text-gray-900">
            ← กลับหน้าจัดการสินค้า
          </a>
        </div>
      </main>

      <ErrorModal
        isOpen={errorModal.isOpen}
        title={errorModal.title}
        message={errorModal.message}
        onClose={() => setErrorModal({ ...errorModal, isOpen: false })}
      />

      {/* Image deletion confirmation dialog */}
      {orphanedImages.length > 0 && (
        <ImageDeleteConfirmDialog
          images={orphanedImages}
          onComplete={() => {
            setOrphanedImages([]);
            setTimeout(() => router.push(PRODUCTS_PATH), 500);
          }}
        />
      )}
    </div>
  );
}
