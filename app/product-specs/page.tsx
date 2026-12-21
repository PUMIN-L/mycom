"use client";
import { Fragment, useState, useEffect, useMemo, useRef, useCallback } from "react";
import AdminHomeButton from "../components/AdminHomeButton";
import { useRouter } from "next/navigation";
import { useAuth } from "../context/AuthContext";
import Toast, { useToastMessage } from "../components/Toast";
import SearchableDropdown from "../components/SearchableDropdown";
import ConfirmDialog from "../components/ConfirmDialog";
import RowActions, { openOnKey } from "../components/RowActions";
import { thCompare } from "../lib/thCompare";
import { BILLING_LINE, PAPER_FONT_FACE_CSS } from "../accounting/billing-notes/billingPaperStyle";
import {
  SPEC_DETAIL_MAX,
  SPEC_NAME_MAX,
  copyName,
  detailNeedsClamp,
  entryKey,
  highlightParts,
  isSpecDirty,
  pickSelected,
  productEntries,
  productName,
  specErrors,
  specStats,
  specsOfEntry,
  tabCounts,
  type ProductEntry,
  type ProductListTab,
  type ProductSpec,
  type SpecDraft,
  type SpecProduct,
} from "./specHelpers";
import { LOGIN_PATH } from "../lib/loginPath";

// The page is master–detail (the owner's redesign, 2026-12-16): pick a product
// in the list on the left, see and manage its specs on the right — instead of
// one long table of every product's specs. The look is still the admin one of
// /customers: white rounded cards, one orange primary button, grey secondary
// ones.
const ROW_FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-300";
const SEARCH_INPUT =
  "w-full bg-gray-50 border border-gray-200 rounded-xl pl-10 pr-4 py-2.5 text-sm focus:bg-white focus:ring-2 focus:ring-orange-500 outline-none transition-all";
const PRIMARY_BUTTON =
  "bg-orange-500 hover:bg-orange-600 text-white px-5 py-2.5 rounded-xl font-medium transition-all shadow-sm hover:shadow-md flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed";
const SECONDARY_BUTTON =
  "bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 px-4 py-2.5 rounded-xl font-medium transition-all shadow-sm flex items-center gap-2";
const FIELD =
  "w-full bg-gray-50 border rounded-xl px-4 py-2.5 outline-none transition-all focus:bg-white focus:ring-2";
const CARD = "bg-white rounded-3xl shadow-sm border border-gray-100";
const TILE = "bg-white rounded-2xl shadow-sm border border-gray-100";

/** A spec shows this many lines of its detail before "ดูเพิ่ม". */
const DETAIL_LINES = 8;
/** The width from which the two cards sit side by side (Tailwind's `lg`). */
const WIDE_SCREEN = "(min-width: 1024px)";

// The editor's preview draws a small piece of the quotation paper (2026-12-16):
// the paper's own font, size, line height and black, so a spec's lines break
// where they will on the printed quotation. The font itself comes from
// PAPER_FONT_FACE_CSS (the same two @font-face rules as the paper's stylesheet),
// and the rules above and below the table head use the paper's rule colour.
const PREVIEW_PAPER_STYLE: React.CSSProperties = {
  fontFamily: '"CS ChatThai", var(--font-thai, system-ui), system-ui, sans-serif',
  fontSize: 15,
  lineHeight: 1.165,
  color: "#000000",
};
const PREVIEW_HEAD_STYLE: React.CSSProperties = {
  borderTop: `1px solid ${BILLING_LINE}`,
  borderBottom: `1px solid ${BILLING_LINE}`,
};

const LIST_TABS: { key: ProductListTab; label: string }[] = [
  { key: "all", label: "ทั้งหมด" },
  { key: "with", label: "มีสเปค" },
  { key: "without", label: "ยังไม่มีสเปค" },
];

const ICON_DOCUMENT = "M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z";
const ICON_CHECK = "M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z";
const ICON_ALERT = "M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z";
const ICON_SEARCH = "M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z";

function Icon({ path, className = "w-5 h-5" }: { path: string; className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d={path}></path>
    </svg>
  );
}

/** One number above the cards: a small orange icon, the number large, the
 *  label grey. A tile given `onClick` is a button. Three sit in one row at
 *  every width, so below `sm` a tile is compact — no icon, a smaller number
 *  and label (which may wrap onto two lines) — and from `sm` up it is the full
 *  one (2026-12-16: stacked on a phone, they pushed the list a screen down). */
function StatTile({
  id,
  icon,
  label,
  loading,
  onClick,
  children,
}: {
  id: string;
  icon: string;
  label: string;
  loading: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  const className = `${TILE} p-3 sm:p-4 flex items-center gap-3 sm:gap-4 text-left w-full`;
  const body = (
    <>
      <span data-testid="stat-icon" className="hidden sm:inline-flex bg-orange-100 text-orange-600 p-2.5 rounded-xl shrink-0">
        <Icon path={icon} className="w-6 h-6" />
      </span>
      <span className="min-w-0 flex-1">
        {loading ? (
          <span data-testid="stat-value" className="block h-7 sm:h-8 w-12 sm:w-14 bg-gray-200 rounded animate-pulse"></span>
        ) : (
          <span data-testid="stat-value" className="block text-2xl sm:text-3xl font-bold text-gray-900 tabular-nums leading-tight">{children}</span>
        )}
        <span data-testid="stat-label" className="block text-xs sm:text-sm text-gray-500 mt-0.5">{label}</span>
      </span>
    </>
  );
  return onClick ? (
    <button type="button" data-testid={id} onClick={onClick} className={`${className} hover:border-orange-300 hover:shadow-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300`}>
      {body}
    </button>
  ) : (
    <div data-testid={id} className={className}>{body}</div>
  );
}

/** `text` with what the search found marked — built from plain text pieces,
 *  never as HTML. */
function Highlight({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightParts(text, query).map((part, i) =>
        part.hit ? (
          <mark key={i} className="bg-yellow-100 text-inherit rounded px-0.5">{part.text}</mark>
        ) : (
          <Fragment key={i}>{part.text}</Fragment>
        )
      )}
    </>
  );
}

/** What a list row and the card header call an entry. */
function entryLabel(entry: ProductEntry): string {
  if (!entry.known) return "ไม่พบสินค้า";
  return entry.name || "(ไม่มีชื่อ)";
}

type EditorMode = "new" | "edit" | "copy";
interface Editor {
  mode: EditorMode;
  id?: string;
  /** What the form opened with — closing asks first only if this changed. */
  original: SpecDraft;
  draft: SpecDraft;
}

const EDITOR_TITLE: Record<EditorMode, string> = {
  new: "เพิ่มสเปคใหม่",
  edit: "แก้ไขสเปค",
  copy: "ทำสำเนาสเปค",
};

/** The API's error message, or `fallback` when it sent none. */
async function errorMessageOf(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    return typeof body?.error === "string" && body.error ? body.error : fallback;
  } catch {
    return fallback;
  }
}

export default function ProductSpecsPage() {
  const router = useRouter();
  const { isLoggedIn, isLoading } = useAuth();
  const [specs, setSpecs] = useState<ProductSpec[]>([]);
  const [products, setProducts] = useState<SpecProduct[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(true);
  // Kept apart: no specs is an empty list, a failed load is not — it used to
  // say "ยังไม่มีข้อมูลสเปค" either way.
  const [loadError, setLoadError] = useState(false);
  const [productsFailed, setProductsFailed] = useState(false);
  const hasLoadedRef = useRef(false);
  const loadSeqRef = useRef(0);
  // The router through a ref: loadData must never change, or the effect that
  // runs it would run again on every render that hands back a new router.
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  // The toast clears itself (an error after 8 s, a success after 3 s) and has a
  // ✕. One timer at a time, so a second toast is not cut short by the first's.
  const { toast, show: showToast, close: closeToast } = useToastMessage();

  const [query, setQuery] = useState("");
  // null = the owner has not picked a tab yet: the list then opens on มีสเปค
  // when any product has a spec, else on ทั้งหมด (see `tab` below).
  const [listTab, setListTab] = useState<ProductListTab | null>(null);
  // The entry whose specs are on the right: a product's id, or the key of a
  // product that is gone. Kept in step with the list below (see `selectedKey`).
  // "" until the first load: the page then picks one for the owner.
  const [selectedState, setSelectedState] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // On a phone the specs card is below the list: choosing a product brings it
  // up. The tick says "a product was just chosen"; the effect below reacts.
  const specsCardRef = useRef<HTMLElement>(null);
  const [scrollTick, setScrollTick] = useState(0);

  const [editor, setEditor] = useState<Editor | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  /** What had focus when the editor opened (a row, a button) — it gets it
   *  back on close, rather than the keyboard landing at the top of the page. */
  const returnFocusRef = useRef<HTMLElement | null>(null);
  // On a short screen the form scrolls, and ยกเลิก / บันทึก sit below the
  // fields: a refusal (shown on top) or "กรุณาเลือกสินค้า" (the first field)
  // went by unseen. Each failed save brings the first problem into view —
  // from an effect, so after the message is on the page.
  const editorBodyRef = useRef<HTMLDivElement>(null);
  const [revealProblem, setRevealProblem] = useState(0);
  useEffect(() => {
    if (!revealProblem) return;
    editorBodyRef.current?.querySelector<HTMLElement>("[data-problem]")?.scrollIntoView?.({ block: "nearest" });
  }, [revealProblem]);

  const [deleteTarget, setDeleteTarget] = useState<ProductSpec | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const deletingRef = useRef(false);

  useEffect(() => {
    if (!isLoading && !isLoggedIn) {
      router.replace(LOGIN_PATH);
    }
  }, [isLoggedIn, isLoading, router]);

  const loadData = useCallback(async () => {
    // Only the latest load is applied: a save and then a quick delete start
    // two, and the first answering last would bring the deleted spec back.
    const seq = ++loadSeqRef.current;
    const isLatest = () => seq === loadSeqRef.current;
    try {
      const [specsRes, productsRes] = await Promise.all([fetch("/api/product-specs"), fetch("/api/products")]);
      if (!isLatest()) return;
      if (specsRes.status === 401) {
        routerRef.current.replace(LOGIN_PATH);
        return;
      }
      // The products first, and whatever the specs do: the editor's product
      // picker needs them even when the list could not load.
      let productsOk = productsRes.ok;
      if (productsOk) {
        const productsBody = await productsRes.json().catch(() => null);
        productsOk = Array.isArray(productsBody);
        if (productsOk && isLatest()) setProducts(productsBody);
      }
      if (!isLatest()) return;
      setProductsFailed(!productsOk);
      if (!specsRes.ok) throw new Error(`specs ${specsRes.status}`);
      const specsBody = await specsRes.json();
      if (!isLatest()) return;
      setSpecs(Array.isArray(specsBody?.data) ? specsBody.data : []);
      setLoadError(false);
      hasLoadedRef.current = true;
    } catch (error) {
      if (!isLatest()) return;
      console.error("Failed to load specs", error);
      // A reload after a save that fails keeps the list on screen and says
      // so; only a first load with nothing to show becomes the error state.
      if (hasLoadedRef.current) showToast("โหลดข้อมูลล่าสุดไม่สำเร็จ กรุณาลองใหม่", "error");
      else setLoadError(true);
    } finally {
      if (isLatest()) setIsLoadingData(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (isLoggedIn) loadData();
  }, [isLoggedIn, loadData]);

  const retryLoad = () => {
    setLoadError(false);
    setIsLoadingData(true);
    loadData();
  };

  // ── The list, the selection and the specs on the right ────────────────────
  // Most products have no spec (61 of 75 at the owner's last count), and a list
  // that opened on them would hide the ones the owner edits — so until a tab is
  // picked, the list shows the products with a spec (2026-12-16). Every spec
  // belongs to some product, known or not, so "a product has a spec" is
  // "there is a spec". With none at all, ทั้งหมด is where there is something to start from.
  const tab: ProductListTab = listTab ?? (specs.length > 0 ? "with" : "all");
  const entries = useMemo(() => productEntries(products, specs, { query, tab }), [products, specs, query, tab]);
  const counts = useMemo(() => tabCounts(products, specs, query), [products, specs, query]);
  const stats = useMemo(() => specStats(products, specs), [products, specs]);
  // The selected product stays selected while it is in the list; when a search,
  // a tab, a reload or a delete takes it out, the first product with specs
  // takes its place. Written back during render (React's way to adjust state
  // to what changed) so the choice does not jump back later.
  const selectedKey = pickSelected(entries, selectedState);
  if (selectedKey !== selectedState) setSelectedState(selectedKey);
  const selectedEntry = entries.find((e) => e.key === selectedKey);
  const selectedSpecs = useMemo(
    () => (selectedEntry ? specsOfEntry(specs, selectedEntry, query) : []),
    [specs, selectedEntry, query]
  );
  const sortedProducts = useMemo(
    () => [...products].sort((a, b) => thCompare(productName(a), productName(b))),
    [products]
  );
  const productNameOf = (id: string) => productName(products.find((p) => p.id === id));
  const hasQuery = query.trim() !== "";
  const resetFilters = () => {
    setQuery("");
    setListTab("all");
  };
  const selectEntry = (key: string) => {
    setSelectedState(key);
    setScrollTick((n) => n + 1);
  };
  // The tile's number counts every product, whatever the search says; a click
  // clears the search so the list shows that many, not the few it had left
  // (2026-12-16).
  const showWithoutSpecs = () => {
    setQuery("");
    setListTab("without");
  };
  // The list scrolls inside its card, and the selected product can be below or
  // above what is in view: after a click, the page's own pick, a save, a search
  // or a tab, move the list — its own scrollTop, never the window or the page
  // (scrollIntoView would drag the whole page along) — just enough to show it
  // (2026-12-16). Without layout (jsdom) every measure is 0 and nothing moves.
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !item) return;
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [selectedKey, tab, query, isLoadingData]);
  useEffect(() => {
    if (scrollTick === 0) return;
    // Below `lg` the cards stack. Without matchMedia (or on a wide screen)
    // there is nothing to scroll to.
    if (typeof window.matchMedia !== "function" || window.matchMedia(WIDE_SCREEN).matches) return;
    specsCardRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [scrollTick]);

  // ── Editor ────────────────────────────────────────────────────────────────
  const openEditor = (mode: EditorMode, draft: SpecDraft, id?: string) => {
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setEditor({ mode, id, original: draft, draft });
    setSubmitAttempted(false);
    setSaveError(null);
    setConfirmDiscard(false);
  };
  const openNew = (productId = "") => openEditor("new", { productId, name: "", detail: "" });
  const openEdit = (s: ProductSpec) => openEditor("edit", { productId: s.productId, name: s.name, detail: s.detail }, s.id);
  // A copy starts as a NEW spec of the same product, under a heading not
  // taken yet ("… (สำเนา)"), ready to have the lines that differ changed.
  const openCopy = (s: ProductSpec) =>
    openEditor("copy", {
      productId: s.productId,
      name: copyName(s.name, specs.filter((x) => x.productId === s.productId).map((x) => x.name)),
      detail: s.detail,
    });
  const setDraft = (patch: SpecDraft) => setEditor((ed) => (ed ? { ...ed, draft: { ...ed.draft, ...patch } } : ed));
  const closeEditor = () => {
    setEditor(null);
    setConfirmDiscard(false);
    const back = returnFocusRef.current;
    returnFocusRef.current = null;
    if (back?.isConnected) back.focus();
  };
  /** Esc, the backdrop, ✕ and ยกเลิก: asks first when there is typing to lose. */
  const requestClose = () => {
    if (!editor || savingRef.current) return;
    if (isSpecDirty(editor.original, editor.draft)) setConfirmDiscard(true);
    else closeEditor();
  };

  const errors = editor ? specErrors(editor.draft) : {};

  // Esc and the backdrop ask before throwing typing away; a refresh or a
  // closed tab gets the browser's own warning (as on the product pages).
  const editorDirty = editor ? isSpecDirty(editor.original, editor.draft) : false;
  useEffect(() => {
    if (!editorDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [editorDirty]);

  const handleSave = async () => {
    if (!editor || savingRef.current) return;
    setSubmitAttempted(true);
    if (Object.keys(specErrors(editor.draft)).length > 0) {
      setRevealProblem((n) => n + 1);
      return;
    }
    // Guarded by a ref as well as the disabled button: a double click or a
    // held Ctrl+Enter used to save the same spec twice.
    savingRef.current = true;
    setIsSaving(true);
    setSaveError(null);
    let saved = false;
    let savedProductId = "";
    try {
      const { draft, id } = editor;
      const res = await fetch(id ? `/api/product-specs/${encodeURIComponent(id)}` : "/api/product-specs", {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: draft.productId, name: (draft.name || "").trim(), detail: draft.detail || "" }),
      });
      if (!res.ok) throw new Error(await errorMessageOf(res, "บันทึกสเปคไม่สำเร็จ"));
      saved = true;
      // Shown at once, as the API stored it (its text is sanitized), not after
      // the reload: on a slow line, a second copy made meanwhile got the same
      // "(สำเนา)" heading as the first. The reload below then confirms it.
      const stored = (await res.json().catch(() => null))?.data as Partial<ProductSpec> | undefined;
      // The product the spec now belongs to — the form's, which an edit may
      // have changed.
      savedProductId = stored?.productId || draft.productId || "";
      if (stored?.id) {
        setSpecs((prev) =>
          id
            ? prev.map((s) => (s.id === id ? { ...s, ...stored } : s))
            : [...prev, { createdAt: new Date().toISOString(), ...stored } as ProductSpec]
        );
      }
    } catch (error) {
      setSaveError(error instanceof Error && error.message ? error.message : "บันทึกสเปคไม่สำเร็จ");
      setRevealProblem((n) => n + 1);
    } finally {
      // Released when the SAVE is done, not after the reload below: a spec
      // opened meanwhile would otherwise sit at "กำลังบันทึก...".
      savingRef.current = false;
      setIsSaving(false);
    }
    if (saved) {
      closeEditor();
      showToast("บันทึกสเปคแล้ว");
      // Show what was saved: select its product (a spec added or moved to
      // another product, from the form's picker), and leave the ยังไม่มีสเปค
      // tab — that product has a spec now, so the tab would hide it
      // (2026-12-16). Under มีสเปค and ทั้งหมด it is in the list already.
      if (savedProductId) setSelectedState(entryKey(products, savedProductId));
      setListTab((t) => (t === "without" ? "all" : t));
      loadData();
    }
  };

  const onEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // The product picker's panel is portaled to <body>: React still bubbles
    // its keys here, but they are the picker's, not the form's.
    if (!e.currentTarget.contains(e.target as Node)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      requestClose();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleSave();
    }
  };

  // ── Delete ────────────────────────────────────────────────────────────────
  const handleDelete = async () => {
    if (!deleteTarget || deletingRef.current) return;
    deletingRef.current = true;
    setIsDeleting(true);
    let deleted = false;
    try {
      const res = await fetch(`/api/product-specs/${encodeURIComponent(deleteTarget.id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await errorMessageOf(res, "ลบสเปคไม่สำเร็จ"));
      deleted = true;
    } catch (error) {
      showToast(error instanceof Error && error.message ? error.message : "ลบสเปคไม่สำเร็จ", "error");
    } finally {
      deletingRef.current = false;
      setIsDeleting(false);
    }
    if (deleted) {
      // Gone at once — a row left until the reload could be deleted again
      // (and answer "ไม่พบสเปกนี้").
      const goneId = deleteTarget.id;
      setSpecs((prev) => prev.filter((s) => s.id !== goneId));
      setDeleteTarget(null);
      showToast("ลบสเปคแล้ว");
      loadData();
    }
  };

  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (isLoading || !isLoggedIn) {
    return <div className="flex h-screen items-center justify-center bg-gray-50"><div className="w-8 h-8 border-4 border-orange-500 border-t-transparent rounded-full animate-spin"></div></div>;
  }

  const detailLines = (editor?.draft.detail || "").split("\n").length;
  // What the editor's preview shows: the chosen product's name (as the picker
  // and the list name it), and the detail exactly as typed — a detail of only
  // blanks prints nothing, so it counts as empty.
  const previewName = editor ? productNameOf(editor.draft.productId || "") : "";
  const previewDetail = editor?.draft.detail || "";
  const previewHasDetail = previewDetail.trim() !== "";

  return (
    <div className="min-h-screen bg-[#F8FAFC] py-12 font-sans">
      {toast && <Toast message={toast.message} type={toast.type} onClose={closeToast} />}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header — the same as /customers. */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-10 gap-4">
          <div>
            <h1 className="text-4xl font-extrabold text-gray-900 tracking-tight">สเปคสินค้า</h1>
            <p className="text-gray-500 mt-2 text-lg">ข้อความสเปคของแต่ละสินค้า สำหรับเลือกเติมลงใบเสนอราคา</p>
          </div>
          <AdminHomeButton />
        </div>

        {productsFailed && !loadError && (
          <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <span>โหลดรายชื่อสินค้าไม่สำเร็จ ชื่อสินค้าจึงยังไม่แสดง</span>
            <button type="button" onClick={retryLoad} className="font-semibold text-amber-900 hover:underline">ลองใหม่</button>
          </div>
        )}

        {loadError ? (
          <div role="alert" className={`${CARD} py-16 px-6 flex flex-col items-center gap-3 text-center`}>
            <p className="text-gray-800 font-semibold">โหลดสเปคไม่สำเร็จ</p>
            <p className="text-sm text-gray-500">ตรวจสอบการเชื่อมต่อแล้วลองใหม่อีกครั้ง</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={retryLoad} className={PRIMARY_BUTTON}>ลองใหม่</button>
              {/* The products still load when the specs do not, so a spec can still
                  be added (the old page's add button was above this block; the
                  new one is inside the right card, which is not shown here). */}
              <button type="button" onClick={() => openNew()} className={SECONDARY_BUTTON}>+ เพิ่มสเปค</button>
            </div>
          </div>
        ) : (
          <>
            {/* The totals. Without the product list, "products with / without a
                spec" mean nothing, so those two tiles wait for it. */}
            <div
              data-testid="stat-tiles"
              className={`grid ${productsFailed ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-3"} gap-3 sm:gap-4 mb-6`}
            >
              <StatTile id="stat-specs" icon={ICON_DOCUMENT} label="สเปคทั้งหมด" loading={isLoadingData}>
                {stats.specs.toLocaleString("th-TH")}
              </StatTile>
              {!productsFailed && (
                <>
                  <StatTile id="stat-with" icon={ICON_CHECK} label="สินค้าที่มีสเปค" loading={isLoadingData}>
                    {stats.withSpecs.toLocaleString("th-TH")}
                    <span className="text-sm sm:text-base font-medium text-gray-400">{" / "}{stats.products.toLocaleString("th-TH")}</span>
                  </StatTile>
                  <StatTile id="stat-without" icon={ICON_ALERT} label="สินค้าที่ยังไม่มีสเปค" loading={isLoadingData} onClick={showWithoutSpecs}>
                    {stats.without.toLocaleString("th-TH")}
                  </StatTile>
                </>
              )}
            </div>

            <div className="flex flex-col lg:flex-row lg:items-start gap-6">
              {/* Left: the products — a search, three tabs, the list. */}
              <section aria-label="รายการสินค้า" data-testid="products-card" className={`${CARD} lg:w-80 lg:shrink-0 lg:sticky lg:top-6 p-4`}>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">
                    <Icon path={ICON_SEARCH} className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    placeholder="ค้นหาสินค้า หัวข้อ หรือรายละเอียด..."
                    aria-label="ค้นหาสเปค"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className={SEARCH_INPUT}
                  />
                </div>

                <div role="tablist" aria-label="กรองรายการสินค้า" className="mt-3 flex gap-1 rounded-xl bg-gray-100 p-1">
                  {LIST_TABS.map((t) => {
                    const active = tab === t.key;
                    return (
                      <button
                        key={t.key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setListTab(t.key)}
                        className={`flex-1 min-w-0 flex items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 ${active ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"}`}
                      >
                        {t.label}{" "}
                        {!isLoadingData && (
                          <span className={`tabular-nums ${active ? "text-orange-600" : "text-gray-400"}`}>{counts[t.key].toLocaleString("th-TH")}</span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3">
                  {isLoadingData ? (
                    <div data-testid="list-skeleton" aria-busy="true" className="space-y-2 animate-pulse">
                      {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="h-11 rounded-xl bg-gray-100"></div>
                      ))}
                    </div>
                  ) : entries.length === 0 ? (
                    <p className="px-2 py-6 text-center text-sm text-gray-400">ไม่มีรายการ</p>
                  ) : (
                    <ul ref={listRef} aria-label="รายชื่อสินค้า" className="relative max-h-72 lg:max-h-[calc(100vh-14rem)] overflow-y-auto space-y-0.5 pr-1">
                      {entries.map((e) => {
                        const selected = e.key === selectedKey;
                        const label = entryLabel(e);
                        return (
                          <li key={e.key}>
                            <button
                              type="button"
                              data-testid="product-entry"
                              aria-current={selected ? "true" : undefined}
                              title={label}
                              onClick={() => selectEntry(e.key)}
                              className={`relative w-full flex items-center justify-between gap-3 rounded-xl pl-4 pr-3 py-2.5 text-left transition-colors ${ROW_FOCUS} ${selected ? "bg-orange-50 text-orange-900" : "text-gray-700 hover:bg-gray-50"}`}
                            >
                              {selected && <span aria-hidden="true" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-orange-500"></span>}
                              <span
                                data-testid="product-entry-name"
                                className={`min-w-0 text-sm line-clamp-2 wrap-break-word ${selected ? "font-semibold" : "font-medium"} ${e.known ? "" : selected ? "italic" : "italic text-gray-500"}`}
                              >
                                {label}
                              </span>
                              {/* What the search found in it (all of it with no search). */}
                              {e.total === 0 ? (
                                <span data-testid="product-entry-count" className="shrink-0 text-xs text-gray-400">ยังไม่มี</span>
                              ) : (
                                <span data-testid="product-entry-count" className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 tabular-nums">{e.matched}</span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>

              {/* Right: the selected product and its specs. */}
              <section ref={specsCardRef} aria-label="สเปคของสินค้าที่เลือก" data-testid="specs-card" className={`${CARD} flex-1 min-w-0 p-6 scroll-mt-6`}>
                {isLoadingData ? (
                  <div data-testid="specs-skeleton" aria-busy="true" className="animate-pulse space-y-4">
                    <div className="h-7 w-64 max-w-full rounded bg-gray-200"></div>
                    {[0, 1].map((i) => (
                      <div key={i} className="rounded-2xl border border-gray-100 p-5 space-y-3">
                        <div className="h-5 w-40 rounded bg-gray-200"></div>
                        <div className="h-4 w-full rounded bg-gray-100"></div>
                        <div className="h-4 w-3/4 rounded bg-gray-100"></div>
                      </div>
                    ))}
                  </div>
                ) : selectedEntry ? (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <h2 className={`text-xl font-bold wrap-break-word ${selectedEntry.known ? "text-gray-900" : "text-gray-500 italic"}`}>{entryLabel(selectedEntry)}</h2>
                          <span className="shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full bg-orange-50 border border-orange-200 text-orange-700 tabular-nums">
                            {selectedEntry.total} สเปค
                          </span>
                        </div>
                        {!selectedEntry.known && <p className="mt-1 text-sm text-gray-500">สินค้านี้ถูกลบหรือโหลดชื่อไม่สำเร็จ</p>}
                      </div>
                      {/* Not for a product with no spec: its empty state below has the
                          add button, and two orange buttons on one card is one too
                          many (2026-12-16). */}
                      {selectedEntry.known && selectedEntry.total > 0 && (
                        <button type="button" onClick={() => openNew(selectedEntry.productId)} className={PRIMARY_BUTTON}>
                          + เพิ่มสเปค
                        </button>
                      )}
                    </div>

                    {hasQuery && !selectedEntry.nameMatches && (
                      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-gray-50 px-4 py-2.5 text-sm text-gray-600">
                        <span>{`แสดง ${selectedSpecs.length} จาก ${selectedEntry.total} สเปคที่ตรงกับคำค้น`}</span>
                        <button type="button" onClick={() => setQuery("")} className="font-semibold text-orange-600 hover:text-orange-700">ล้างคำค้น</button>
                      </div>
                    )}

                    {selectedEntry.total === 0 ? (
                      <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-gray-200 bg-gray-50/60 px-4 py-12 text-center">
                        <p className="font-semibold text-gray-800">สินค้านี้ยังไม่มีสเปค</p>
                        <p className="text-sm text-gray-500">สเปคที่เพิ่มจะเลือกเติมได้ในใบเสนอราคาของสินค้านี้</p>
                        <button type="button" onClick={() => openNew(selectedEntry.productId)} className={PRIMARY_BUTTON}>+ เพิ่มสเปคแรกให้สินค้านี้</button>
                      </div>
                    ) : (
                      <div className="mt-5 space-y-3">
                        {selectedSpecs.map((s) => {
                          const clamp = detailNeedsClamp(s.detail, DETAIL_LINES);
                          const open = expanded.has(s.id);
                          return (
                            <article
                              key={s.id}
                              data-testid="spec-card"
                              tabIndex={0}
                              aria-label={`แก้ไขสเปค ${s.name}`}
                              onClick={() => openEdit(s)}
                              // Built inside the event, not during render: openEdit touches a ref.
                              onKeyDown={(e) => openOnKey(() => openEdit(s))(e)}
                              className={`group rounded-2xl border border-gray-100 bg-white p-5 cursor-pointer hover:border-orange-200 hover:shadow-md transition-all ${ROW_FOCUS}`}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <h3 className="min-w-0 font-semibold text-gray-900 wrap-break-word">
                                  <Highlight text={s.name} query={query} />
                                </h3>
                                <div className="shrink-0 -mt-1 -mr-1">
                                  <RowActions
                                    name={s.name}
                                    onCopy={() => openCopy(s)}
                                    onEdit={() => openEdit(s)}
                                    onDelete={() => setDeleteTarget(s)}
                                  />
                                </div>
                              </div>
                              {/* line-clamp-8 is DETAIL_LINES, written out for Tailwind to find. */}
                              <p
                                className={`mt-2 text-sm leading-relaxed text-gray-600 whitespace-pre-line wrap-break-word ${clamp && !open ? "line-clamp-8" : ""}`}
                                data-testid="spec-detail"
                              >
                                <Highlight text={s.detail} query={query} />
                              </p>
                              {clamp && (
                                <button
                                  type="button"
                                  aria-expanded={open}
                                  onClick={(e) => { e.stopPropagation(); toggleExpanded(s.id); }}
                                  className="mt-2 text-xs font-semibold text-orange-600 hover:text-orange-700"
                                >
                                  {open ? "ย่อ" : "ดูเพิ่ม"}
                                </button>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-3 py-14 text-center text-gray-500">
                    {hasQuery || tab !== "all" ? (
                      <>
                        <p>{hasQuery ? "ไม่พบสินค้าที่ตรงกับคำค้น" : "ไม่มีสินค้าในหมวดนี้"}</p>
                        <button type="button" onClick={resetFilters} className="px-4 py-2 bg-gray-100 text-gray-700 rounded-xl hover:bg-gray-200 transition-all text-sm font-semibold">
                          {hasQuery ? "ล้างคำค้น" : "ดูทุกสินค้า"}
                        </button>
                      </>
                    ) : (
                      <>
                        <p>ยังไม่มีสเปค</p>
                        <button type="button" onClick={() => openNew()} className={PRIMARY_BUTTON}>+ เพิ่มสเปคแรก</button>
                      </>
                    )}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
      </div>

      {/* Editor — new, edit or copy. */}
      {editor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-gray-900/40 backdrop-blur-sm" onClick={requestClose} data-testid="spec-editor-backdrop"></div>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="spec-editor-title"
            onKeyDown={onEditorKeyDown}
            className="relative bg-white rounded-3xl shadow-2xl w-full max-w-2xl lg:max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-8 py-5 border-b border-gray-100 flex justify-between items-center">
              <h2 id="spec-editor-title" className="text-2xl font-bold text-gray-800">{EDITOR_TITLE[editor.mode]}</h2>
              <button type="button" onClick={requestClose} aria-label="ปิด" className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors">
                <svg aria-hidden="true" className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
              </button>
            </div>

            {/* Below `lg` one column: the fields, then the preview. From `lg` two:
                the fields on the left, the preview on the right (2026-12-16). */}
            <div ref={editorBodyRef} className="overflow-y-auto flex-1 px-8 py-6 space-y-5 lg:space-y-0 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-8">
              <div className="min-w-0 space-y-5">
                {saveError && (
                  <div role="alert" data-problem="" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{saveError}</div>
                )}
                <div>
                  <span className="block text-sm font-semibold text-gray-700 mb-1.5">สินค้า <span className="text-red-500">*</span></span>
                  <SearchableDropdown
                    className="w-full"
                    buttonClassName={`h-[46px] !px-4 !rounded-xl !shadow-none !text-base ${submitAttempted && errors.productId ? "!border-red-500 !bg-red-50" : "!border-gray-200 !bg-gray-50"}`}
                    placeholder="-- เลือกสินค้า --"
                    value={editor.draft.productId || ""}
                    onChange={(val) => setDraft({ productId: val })}
                    options={sortedProducts.map((p) => ({ value: p.id, label: productName(p) }))}
                  />
                  {submitAttempted && errors.productId && <p data-problem="" className="mt-1 text-sm text-red-600">{errors.productId}</p>}
                </div>
                <div>
                  <label htmlFor="spec-name" className="block text-sm font-semibold text-gray-700 mb-1.5">หัวข้อสเปค <span className="text-red-500">*</span></label>
                  <input
                    id="spec-name"
                    type="text"
                    autoFocus
                    maxLength={SPEC_NAME_MAX}
                    placeholder="เช่น สเปค 5kN"
                    className={`${FIELD} ${submitAttempted && errors.name ? "border-red-500 bg-red-50 focus:ring-red-500" : "border-gray-200 focus:ring-orange-500"}`}
                    value={editor.draft.name || ""}
                    onChange={(e) => setDraft({ name: e.target.value })}
                  />
                  <p className="mt-1 text-xs text-gray-400">ชื่อนี้คือสิ่งที่เห็นในช่องเลือกสเปคของใบเสนอราคา</p>
                  {submitAttempted && errors.name && <p data-problem="" className="mt-1 text-sm text-red-600">{errors.name}</p>}
                </div>
                <div>
                  <label htmlFor="spec-detail" className="block text-sm font-semibold text-gray-700 mb-1.5">รายละเอียด <span className="text-red-500">*</span></label>
                  <textarea
                    id="spec-detail"
                    // Grows with the text (8–18 rows): a spec is often a dozen
                    // lines, and five rows meant scrolling inside the box.
                    rows={Math.min(18, Math.max(8, detailLines + 1))}
                    maxLength={SPEC_DETAIL_MAX}
                    placeholder="กรอกรายละเอียดสเปค บรรทัดละหนึ่งรายการ..."
                    className={`${FIELD} resize-y leading-relaxed ${submitAttempted && errors.detail ? "border-red-500 bg-red-50 focus:ring-red-500" : "border-gray-200 focus:ring-orange-500"}`}
                    value={editor.draft.detail || ""}
                    onChange={(e) => setDraft({ detail: e.target.value })}
                  />
                  <div className="mt-1 flex justify-between gap-3 text-xs">
                    <span className="text-red-600 text-sm" data-problem={submitAttempted && errors.detail ? "" : undefined}>{submitAttempted && errors.detail ? errors.detail : ""}</span>
                    <span className="text-gray-400 tabular-nums shrink-0" data-testid="spec-detail-count">
                      {(editor.draft.detail || "").length.toLocaleString("th-TH")} / {SPEC_DETAIL_MAX.toLocaleString("th-TH")}
                    </span>
                  </div>
                </div>
              </div>
              {/* The preview: how the spec will sit on the quotation paper, as it is
                  typed. Only the detail is printed under the product's name — the
                  heading is for picking the spec in the quotation builder. */}
              <aside data-testid="spec-preview" aria-label="ตัวอย่างบนใบเสนอราคา" className="min-w-0 lg:sticky lg:top-0 lg:self-start">
                <style>{PAPER_FONT_FACE_CSS}</style>
                <p className="text-xs font-semibold text-gray-500">ตัวอย่างบนใบเสนอราคา</p>
                <p className="mt-0.5 text-xs text-gray-400">หน้าตาจริงเมื่อเลือกสเปคนี้ในใบเสนอราคา</p>
                <div
                  data-testid="spec-preview-paper"
                  style={PREVIEW_PAPER_STYLE}
                  className="mt-3 max-h-[60vh] overflow-y-auto rounded-lg border border-gray-200 bg-white p-4 shadow-sm"
                >
                  <table className="w-full table-fixed border-collapse">
                    <thead>
                      <tr style={PREVIEW_HEAD_STYLE}>
                        <th className="w-9 py-1 text-center font-normal">#</th>
                        <th className="py-1 text-left font-normal">รายละเอียด</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="pt-1 text-center align-top">1</td>
                        <td className="pt-1 align-top wrap-anywhere">
                          <div data-testid="spec-preview-name" className={previewName ? "" : "text-gray-400"}>
                            {previewName || "ชื่อสินค้า"}
                          </div>
                          <div data-testid="spec-preview-detail" className={`whitespace-pre-line ${previewHasDetail ? "" : "text-gray-400"}`}>
                            {previewHasDetail ? previewDetail : "รายละเอียดสเปคจะแสดงที่นี่"}
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-xs text-gray-400">หัวข้อสเปคใช้สำหรับเลือกในใบเสนอราคา ไม่พิมพ์ลงกระดาษ</p>
              </aside>
            </div>

            <div className="px-8 py-5 border-t border-gray-100 bg-gray-50/50 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-gray-400">Ctrl + Enter บันทึก · Esc ปิด</span>
              <div className="flex gap-3">
                <button type="button" onClick={requestClose} disabled={isSaving} className="px-6 py-2.5 font-semibold text-gray-600 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 transition-all shadow-sm disabled:opacity-60">ยกเลิก</button>
                <button type="button" onClick={handleSave} disabled={isSaving} className={PRIMARY_BUTTON}>
                  {isSaving ? "กำลังบันทึก..." : "บันทึก"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {confirmDiscard && editor && (
        <ConfirmDialog
          title="ยังไม่ได้บันทึก"
          message="สิ่งที่แก้ไว้จะหายไป ปิดหน้าต่างนี้เลยไหม?"
          confirmText="ปิดโดยไม่บันทึก"
          cancelText="กลับไปแก้ต่อ"
          onConfirm={closeEditor}
          onCancel={() => setConfirmDiscard(false)}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title="ยืนยันการลบสเปค"
          message={`ลบ "${deleteTarget.name}"${productNameOf(deleteTarget.productId) ? ` ของ ${productNameOf(deleteTarget.productId)}` : ""}? ลบแล้วกู้คืนไม่ได้`}
          confirmText="ลบ"
          loading={isDeleting}
          onConfirm={handleDelete}
          onCancel={() => { if (!deletingRef.current) setDeleteTarget(null); }}
        />
      )}
    </div>
  );
}
