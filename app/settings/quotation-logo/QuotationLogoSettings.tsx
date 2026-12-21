"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import AdminHomeButton from "../../components/AdminHomeButton";
import ConfirmDialog from "../../components/ConfirmDialog";
import Toast, { useToastMessage } from "../../components/Toast";
import { useAuth } from "../../context/AuthContext";
import {
  BUILTIN_LOGO_ID,
  BUILTIN_LOGO_NAME,
  BUILTIN_LOGO_URL,
  type QuotationLogoChoice,
  type QuotationLogoLibraryAnswer,
} from "../../lib/quotationLogo";
import FromQuotationNote from "./FromQuotationNote";
import LogoCard from "./LogoCard";
import LogoPaperPreview from "./LogoPaperPreview";
import LogoUploadCard from "./LogoUploadCard";
import { LogoApiError, addLogo, changeLogo, loadLibrary, removeLogo } from "./logoClient";
import { LOGIN_PATH } from "../../lib/loginPath";

// The quotation logo library (the owner, 2026-12-16). The built-in PROFINLAB logo is always the first card and
// cannot be renamed or deleted; one logo is the DEFAULT for a NEW quotation — a saved quotation keeps its own, and
// each quotation can pick another on its page. Every call answers the whole library, and the page replaces its
// state with it.

/** The built-in logo, for the paper preview before the library has loaded. */
const BUILTIN_CHOICE: QuotationLogoChoice = {
  id: BUILTIN_LOGO_ID,
  url: BUILTIN_LOGO_URL,
  name: BUILTIN_LOGO_NAME,
  builtin: true,
};

export default function QuotationLogoSettings() {
  const router = useRouter();
  const { isLoggedIn, isLoading } = useAuth();
  // The router through a ref: `reload` must never change, or the effect that runs it would run again on every
  // render that hands back a new router.
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const { toast, show: showToast, close: closeToast } = useToastMessage();

  const [library, setLibrary] = useState<QuotationLogoLibraryAnswer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Only the newest answer counts: every call takes a number when it starts, and an answer older than the last one
  // shown is dropped — a slow rename answering after a quick delete must not bring the deleted card back.
  const startedRef = useRef(0);
  const shownRef = useRef(0);
  const hasLibraryRef = useRef(false);

  // The logo whose picture was clicked (or just uploaded); null follows the default.
  const [previewId, setPreviewId] = useState<string | null>(null);
  // The cards with a request running, as a ref for the guard (a double click, a held Enter) and as state to draw.
  const busyRef = useRef(new Set<string>());
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<QuotationLogoChoice | null>(null);

  useEffect(() => {
    if (!isLoading && !isLoggedIn) router.replace(LOGIN_PATH);
  }, [isLoggedIn, isLoading, router]);

  const show = useCallback((seq: number, answer: QuotationLogoLibraryAnswer) => {
    if (seq < shownRef.current) return;
    shownRef.current = seq;
    hasLibraryRef.current = true;
    setLibrary(answer);
    setLoadError(null);
  }, []);

  const reload = useCallback(async () => {
    const seq = ++startedRef.current;
    try {
      show(seq, await loadLibrary());
    } catch (error) {
      if (error instanceof LogoApiError && error.status === 401) {
        routerRef.current.replace(LOGIN_PATH);
        return;
      }
      // A library already on screen stays (the reload after a 404 is only a refresh); a first load has nothing to show.
      if (!hasLibraryRef.current) {
        setLoadError(error instanceof Error && error.message ? error.message : "โหลดโลโก้ไม่สำเร็จ");
      }
    }
  }, [show]);

  useEffect(() => {
    if (isLoggedIn) void reload();
  }, [isLoggedIn, reload]);

  const retryLoad = () => {
    setLoadError(null);
    void reload();
  };

  /**
   * One change to one logo. The card's buttons wait while it runs; a failure shows the server's words in a toast and
   * keeps the old state (a 404 — the logo is gone already — also loads the library again, so the stale card goes).
   * True when it worked.
   */
  async function change(id: string, request: () => Promise<QuotationLogoLibraryAnswer>, success: string): Promise<boolean> {
    if (busyRef.current.has(id)) return false;
    busyRef.current.add(id);
    setBusyIds(new Set(busyRef.current));
    const seq = ++startedRef.current;
    try {
      show(seq, await request());
      showToast(success);
      return true;
    } catch (error) {
      if (error instanceof LogoApiError && error.status === 404) void reload();
      showToast(error instanceof Error && error.message ? error.message : "บันทึกโลโก้ไม่สำเร็จ", "error");
      return false;
    } finally {
      busyRef.current.delete(id);
      setBusyIds(new Set(busyRef.current));
    }
  }

  const makeDefault = (id: string) => {
    void change(id, () => changeLogo(id, { isDefault: true }), "ตั้งเป็นโลโก้ค่าเริ่มต้นแล้ว");
  };
  const rename = (id: string, name: string) => change(id, () => changeLogo(id, { name }), "เปลี่ยนชื่อโลโก้แล้ว");
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const { id } = deleteTarget;
    await change(id, () => removeLogo(id), "ลบโลโก้แล้ว");
    setDeleteTarget(null);
  };

  /** Adds an uploaded picture to the library; throws an Error with the reason when the library refuses it. */
  const addUploaded = async (url: string, name: string) => {
    const seq = ++startedRef.current;
    const { library: next, addedId } = await addLogo(url, name);
    show(seq, next);
    // It does NOT become the default by itself: it is only the one the paper preview shows.
    setPreviewId(addedId);
    showToast("อัปโหลดโลโก้แล้ว");
  };

  if (isLoading || !isLoggedIn) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-50">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-orange-500 border-t-transparent"></div>
      </div>
    );
  }

  const logos = library?.logos ?? [];
  const defaultId = library?.defaultId ?? BUILTIN_LOGO_ID;
  // What the paper preview shows: the clicked logo while it is still in the library, else the default.
  const previewed =
    logos.find((logo) => logo.id === previewId) ?? logos.find((logo) => logo.id === defaultId) ?? BUILTIN_CHOICE;
  const uploadedCount = library ? logos.filter((logo) => !logo.builtin).length : null;

  return (
    <div className="min-h-screen bg-gray-50 py-8 font-sans sm:py-12">
      {toast && <Toast message={toast.message} type={toast.type} onClose={closeToast} />}
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <div className="mb-2 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <h1 className="text-3xl font-bold text-gray-900 sm:text-4xl">โลโก้ใบเสนอราคา</h1>
          <AdminHomeButton className="w-fit" />
        </div>
        <Link href="/settings" className="text-sm font-medium text-orange-600 hover:text-orange-700">
          ← ตั้งค่าระบบ
        </Link>

        <div className="mt-4 space-y-1 text-sm text-gray-600">
          <p>โลโก้ที่ติดป้าย &quot;ค่าเริ่มต้น&quot; ใช้กับใบเสนอราคาที่สร้างใหม่</p>
          <p>ใบเสนอราคาที่บันทึกแล้วยังใช้โลโก้เดิมของใบนั้น</p>
          <p>เปลี่ยนโลโก้เฉพาะใบได้ในหน้าใบเสนอราคา</p>
        </div>

        {/* useSearchParams needs a Suspense boundary; the rest of the page does not wait for it. */}
        <Suspense fallback={null}>
          <FromQuotationNote />
        </Suspense>

        <div className="mt-6">
          <LogoUploadCard uploadedCount={uploadedCount} onAdd={addUploaded} />
        </div>

        <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-start">
          <section aria-label="คลังโลโก้" className="min-w-0 flex-1">
            {library ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {logos.map((logo) => (
                  <LogoCard
                    key={logo.id}
                    logo={logo}
                    isDefault={logo.id === defaultId}
                    isPreviewed={logo.id === previewed.id}
                    busy={busyIds.has(logo.id)}
                    onPreview={() => setPreviewId(logo.id)}
                    onMakeDefault={() => makeDefault(logo.id)}
                    onRename={(name) => rename(logo.id, name)}
                    onDelete={() => setDeleteTarget(logo)}
                  />
                ))}
              </div>
            ) : loadError !== null ? (
              <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-6 py-10 text-center">
                <p className="font-semibold text-red-700">{loadError}</p>
                <button
                  type="button"
                  onClick={retryLoad}
                  className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-red-700 shadow-sm ring-1 ring-red-200 hover:bg-red-100"
                >
                  ↻ โหลดอีกครั้ง
                </button>
              </div>
            ) : (
              <div data-testid="logo-skeleton" aria-busy="true" className="grid animate-pulse grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-52 rounded-2xl bg-gray-200"></div>
                ))}
              </div>
            )}
          </section>

          <LogoPaperPreview logoUrl={previewed.url} logoName={previewed.name} />
        </div>
      </div>

      {deleteTarget && (
        <ConfirmDialog
          title="ลบโลโก้นี้ออกจากคลัง?"
          message="ใบเสนอราคาที่บันทึกด้วยโลโก้นี้แล้วยังพิมพ์ได้เหมือนเดิม ถ้าเป็นค่าเริ่มต้นอยู่ ใบเสนอราคาใหม่จะกลับไปใช้โลโก้เดิมของระบบ"
          confirmText="ลบ"
          loading={busyIds.has(deleteTarget.id)}
          onConfirm={() => void confirmDelete()}
          onCancel={() => {
            if (!busyIds.has(deleteTarget.id)) setDeleteTarget(null);
          }}
        />
      )}
    </div>
  );
}
