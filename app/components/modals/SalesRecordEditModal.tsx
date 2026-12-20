"use client";
import React, { useState, useEffect } from "react";
import DatePicker from "../DatePicker";
import SearchableDropdown from "../SearchableDropdown";
import FormattedNumberInput from "../FormattedNumberInput";
import type { SalesRecord, SaleAccountingDoc } from "../../lib/types";
import SaleAccountingLockNotice from "../SaleAccountingLockNotice";
import { toLocalDateString } from "../../lib/dateFormat";
// Shared with the dashboard's own edit form so both read "is this bill mixed?"
// by the SAME rule the server matches machines with (productGroupKey).
import { type LoadedEquipment, isMixedModelBill } from "../../dashboard/types";
import { stripHtml } from "../../lib/stripHtml";
import { storedQty } from "../../dashboard/saleFormHelpers";
import { useLookupLists, type LookupSpec } from "../../lib/useLookupLists";
import LookupListsNotice from "../LookupListsNotice";

const COST_TYPE_OPTIONS = [
  { value: "product", label: "📦 ต้นทุนค่าสินค้า" },
  { value: "labor", label: "👷 ค่าแรง/ค่าบริการ" },
  { value: "transport", label: "🚚 ค่าเดินทาง/ขนส่ง" },
  { value: "other", label: "อื่นๆ" },
];

function fmtDec(val: number) {
  return new Intl.NumberFormat("th-TH").format(val);
}

const emptyForm = () => ({
  saleType: "equipment" as "equipment" | "service",
  salespersonId: "",
  customerId: "",
  companyId: "",
  productId: "",
  productName: "",
  categoryId: null as number | null,
  qty: 1,
  unitPrice: 0,
  totalAmount: 0,
  saleDate: toLocalDateString(new Date()),
  quotationRef: "",
  poRef: "",
  deliveryRef: "",
  invoiceRef: "",
  receiptRef: "",
  warrantyStartDate: "",
  warrantyEndDate: "",
  serialNumbers: [] as string[],
  /** The machines this sale already has, in the same order as `serialNumbers`.
   * Read-only: their `id` goes back to the server on save so each serial box
   * stays bound to the machine it was loaded from (id → serial → position in
   * `runEquipmentSync`), instead of being paired by position — which silently
   * moved one machine's service history onto another whenever the serials were
   * typed in any order but the rows' invisible creation order. */
  loadedEquipments: [] as LoadedEquipment[],
  note: "",
});

interface CostItemLocal {
  id?: number;
  costType: string;
  label: string;
  amount: number;
  note: string;
}

interface SalesRecordEditModalProps {
  editingId: string | null;
  onClose: () => void;
  onSaveSuccess: () => void;
  // Optional lookup data
  customers?: any[];
  companies?: any[];
  products?: any[];
  salespeople?: any[];
}

/** The rows these lists carry — only what this form reads. */
interface CustomerRow { id: string; name: string; companyId?: string }
interface CompanyRow { id: string; name: string }
interface ProductRow { id: string; title_th: string }
interface SalespersonRow { id: string; name: string }

/** The lists this form fills its search boxes from. Products and salespeople may answer a bare array or an object holding it. */
const LIST_SPECS: readonly LookupSpec<"customers" | "companies" | "products" | "salespeople">[] = [
  { name: "customers", url: "/api/customers?fields=list" },
  { name: "companies", url: "/api/companies" },
  { name: "products", url: "/api/products", key: "products" },
  { name: "salespeople", url: "/api/salespeople", key: "salespeople" },
];

/**
 * One body per sale (`key`): moving the dialog to another sale starts from
 * nothing — its costs, its lines, its document, what was typed — and an answer
 * still on its way for the old sale has no body left to land in.
 */
export default function SalesRecordEditModal(props: SalesRecordEditModalProps) {
  return <SalesRecordEditBody key={props.editingId ?? ""} {...props} />;
}

/**
 * "first": nothing has answered yet, the dialog is not shown. "failed": the sale
 * or its costs could not be read — a panel stands in place of the form. "retrying":
 * asked again from that panel.
 */
type RecordLoad = "first" | "ready" | "failed" | "retrying";

function SalesRecordEditBody({
  editingId,
  onClose,
  onSaveSuccess,
  customers: initialCustomers,
  companies: initialCompanies,
  products: initialProducts,
  salespeople: initialSalespeople,
}: SalesRecordEditModalProps) {
  const [form, setForm] = useState(emptyForm());
  const [formErrors, setFormErrors] = useState<Record<string, boolean>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [costItems, setCostItems] = useState<CostItemLocal[]>([]);
  const [showCostCalc, setShowCostCalc] = useState(false);
  const [costSubmitError, setCostSubmitError] = useState(false);

  // The lists come from props when given, else each is fetched on its own — one
  // that fails leaves the others in place and says so (LookupListsNotice). They
  // never touch the record: reloading a list cannot overwrite what was typed.
  const { lists, failed: listsFailed, waiting: listsWaiting, retry: retryLists } = useLookupLists(LIST_SPECS, {
    customers: initialCustomers,
    companies: initialCompanies,
    products: initialProducts,
    salespeople: initialSalespeople,
  });
  const customers = lists.customers as CustomerRow[];
  const companies = lists.companies as CompanyRow[];
  const products = lists.products as ProductRow[];
  const salespeople = lists.salespeople as SalespersonRow[];

  // A new sale has nothing to load.
  const [recordLoad, setRecordLoad] = useState<RecordLoad>(editingId ? "first" : "ready");
  const [recordAttempt, setRecordAttempt] = useState(0);
  /**
   * How many line items the record being edited actually has (0 = new record,
   * or not known). This form has ONE จำนวน and ONE ราคา/หน่วย, so a bill that
   * holds several products cannot be described by it: the server refuses such
   * an edit outright (`SaleScalarsNotAttributableError`, HTTP 400) rather than
   * letting the sale total drift away from SUM(line items), and these boxes are
   * locked so nobody types a figure that is about to be rejected. Every other
   * field — refs, dates, customer, warranty, note — stays editable.
   */
  const [lineCount, setLineCount] = useState(0);
  const multiLineBill = lineCount > 1;
  /**
   * The invoice / credit note that made the record being edited (null for a
   * hand-typed sale). Its amounts, date, customer, salesperson, product and
   * document numbers belong to the document — the server refuses a change
   * (409) — so they are locked here, with the banner saying why; costs, note,
   * delivery note, warranty and serials stay editable.
   */
  const [accountingDoc, setAccountingDoc] = useState<SaleAccountingDoc | null>(null);
  const locked = accountingDoc !== null;

  // The record, its costs and its lines — depends on the sale and on ลองใหม่ only.
  useEffect(() => {
    if (!editingId) return;
    let cancelled = false;
    async function loadRecord() {
      try {
        const fullRes = await fetch(`/api/admin/sales/${editingId}`);
        if (!fullRes.ok) throw new Error(`โหลดรายการขาย ${editingId} ไม่สำเร็จ (${fullRes.status})`);
        const fullRec = await fullRes.json();

        // The sale's costs are not optional: a form that opened with an empty
        // cost list would delete every stored cost on its next save (the cost
        // sheet it sends is the truth), so a cost list that cannot be read is
        // a failed load.
        const costsRes = await fetch(`/api/admin/sales/${editingId}/costs`);
        if (!costsRes.ok) throw new Error(`โหลดต้นทุนของ ${editingId} ไม่สำเร็จ (${costsRes.status})`);
        const costsData = await costsRes.json();
        if (!Array.isArray(costsData?.items)) throw new Error(`ต้นทุนของ ${editingId} ไม่ได้ส่งรายการกลับมา`);

        // A failed lookup falls back to 0, i.e. leaves the fields editable:
        // this is a hint, and the PUT is the authority that refuses what it
        // cannot express.
        let lines = 0;
        try {
          const itemsRes = await fetch(`/api/admin/sales/${editingId}/items`);
          const itemsData = itemsRes.ok ? await itemsRes.json() : null;
          lines = Array.isArray(itemsData?.items) ? itemsData.items.length : 0;
        } catch {
          /* a hint only */
        }

        if (cancelled) return;
        setLineCount(lines);
        setAccountingDoc(fullRec.accountingDoc ?? null);
        setForm({
          saleType: fullRec.saleType || "equipment",
          salespersonId: fullRec.salespersonId || "",
          customerId: fullRec.customerId || "",
          companyId: fullRec.companyId || "",
          productId: fullRec.productId || "",
          productName: fullRec.productName || "",
          categoryId: fullRec.categoryId,
          // A debit note's sale holds 0 (value added, no units): shown as it is.
          qty: storedQty(fullRec.qty),
          unitPrice: fullRec.unitPrice || 0,
          totalAmount: fullRec.totalAmount || 0,
          saleDate: fullRec.saleDate ? fullRec.saleDate.substring(0, 10) : "",
          quotationRef: fullRec.quotationRef || "",
          poRef: fullRec.poRef || "",
          deliveryRef: fullRec.deliveryRef || "",
          invoiceRef: fullRec.invoiceRef || "",
          receiptRef: fullRec.receiptRef || "",
          warrantyStartDate: fullRec.warrantyStartDate ? String(fullRec.warrantyStartDate).substring(0, 10) : "",
          warrantyEndDate: fullRec.warrantyEndDate ? String(fullRec.warrantyEndDate).substring(0, 10) : "",
          // Boxes and machines come from the SAME list, so box #i and
          // loadedEquipments[i] are always the same physical machine.
          serialNumbers: Array.isArray(fullRec.equipments)
            ? fullRec.equipments.map((eq: Record<string, unknown>) => String(eq?.serialNumber || ""))
            : Array.isArray(fullRec.serialNumbers) ? [...fullRec.serialNumbers] : [],
          loadedEquipments: Array.isArray(fullRec.equipments)
            ? fullRec.equipments.map((eq: Record<string, unknown>): LoadedEquipment => ({
                id: String(eq?.id || ""),
                serialNumber: String(eq?.serialNumber || ""),
                productId: String(eq?.productId || ""),
                productName: String(eq?.productName || ""),
              }))
            : [],
          note: fullRec.note || "",
        });
        setCostItems(costsData.items.map((it: Record<string, unknown>) => ({
          id: it.id as number | undefined, costType: String(it.costType ?? ""), label: String(it.label ?? ""),
          amount: Number(it.amount), note: String(it.note || ""),
        })));
        setShowCostCalc(costsData.items.length > 0);
        setRecordLoad("ready");
      } catch (err) {
        console.error(err);
        if (!cancelled) setRecordLoad("failed");
      }
    }
    void loadRecord();
    return () => {
      cancelled = true;
    };
  }, [editingId, recordAttempt]);

  const retryRecord = () => {
    setRecordLoad("retrying");
    setRecordAttempt((n) => n + 1);
  };

  const customerOptions = customers.map((c) => ({ value: c.id, label: c.name }));
  const companyOptions = companies.map((c) => ({ value: c.id, label: c.name }));
  const productOptions = products.map((p) => ({ value: p.id, label: stripHtml(p.title_th) }));
  const salespersonOptions = salespeople.map((s) => ({ value: s.id, label: s.name }));

  const costTotal = costItems.reduce((acc, curr) => acc + (Number(curr.amount) || 0), 0);
  const formProfit = form.totalAmount - costTotal;
  const formMargin = form.totalAmount > 0 ? (formProfit / form.totalAmount) * 100 : 0;

  const addLocalCostItem = () => {
    setCostItems([...costItems, { costType: "product", label: "", amount: 0, note: "" }]);
  };

  const updateLocalCostItem = (idx: number, field: keyof CostItemLocal, val: any) => {
    const newItems = [...costItems];
    newItems[idx] = { ...newItems[idx], [field]: val };
    setCostItems(newItems);
    setCostSubmitError(false);
  };

  const removeLocalCostItem = (idx: number) => {
    setCostItems(costItems.filter((_, i) => i !== idx));
  };

  const handleSave = async () => {
    if (isSaving || recordLoad !== "ready") return;
    const errors: Record<string, boolean> = {};
    // A sale a document made is asked for none of the fields the document owns
    // (they are locked and may be empty — an invoice's sale has no PO number on
    // it) nor the warranty dates (its machines hold their own).
    if (!locked) {
      if (!form.saleDate) errors.saleDate = true;
      if (!form.productName) errors.productName = true;
      if (!form.qty || form.qty < 1) errors.qty = true;
      if (form.unitPrice === undefined || form.unitPrice === null) errors.unitPrice = true;
      if (!form.poRef) errors.poRef = true;

      if (form.saleType === "equipment") {
        if (!form.warrantyStartDate) errors.warrantyStartDate = true;
        if (!form.warrantyEndDate) errors.warrantyEndDate = true;
      }
    }

    if (showCostCalc) {
      let hasCostError = false;
      costItems.forEach(ci => {
        if (!ci.amount || ci.amount <= 0) {
          hasCostError = true;
        }
      });
      if (hasCostError) {
        errors.costItems = true;
        setCostSubmitError(true);
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      alert("กรุณากรอกข้อมูลที่จำเป็นให้ครบถ้วน");
      return;
    }
    
    setFormErrors({});
    setIsSaving(true);
    
    try {
      const url = editingId ? `/api/admin/sales/${editingId}` : "/api/admin/sales";
      const method = editingId ? "PUT" : "POST";
      // `loadedEquipments` is form-local bookkeeping; it leaves as `equipments`.
      const { loadedEquipments, ...flat } = form;
      const payload: Omit<typeof flat, "qty"> & {
        qty?: number;
        equipments?: { id?: string; serialNumber: string }[];
      } = { ...flat };

      if (payload.saleType === "equipment" && Array.isArray(payload.serialNumbers)) {
        const cap = Math.max(1, payload.qty || 1);
        // ZIP FIRST, THEN SLICE — ids and serials cut as one list. Two arrays
        // sliced separately is how box #2's serial would land on machine #1.
        const paired = payload.serialNumbers.map((sn, i) => {
          const existingId = loadedEquipments[i]?.id;
          return existingId ? { id: existingId, serialNumber: sn } : { serialNumber: sn };
        });
        payload.equipments = paired.slice(0, cap);
        payload.serialNumbers = payload.serialNumbers.slice(0, cap);
      }
      // A sale a document made keeps its stored quantity: a debit note's is 0
      // (value added, no units), which this PUT refuses for a hand-typed sale —
      // so it is left out and the server keeps the one it has.
      if (locked) delete payload.qty;

      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (res.ok || res.status === 207) {
        const savedData = await res.json();
        const savedRecord = method === "POST" ? savedData.record : savedData;
        const recordId = savedRecord?.id || editingId;

        if (recordId) {
          // The sale itself is saved at this point; its costs go in a second
          // request, which can fail on its own — an expired session, a cost
          // the server refuses. That request used to be fired and forgotten:
          // the modal said "saved", the costs were silently not, and every
          // margin built on them was wrong. Now a failure is said out loud.
          // The modal still closes as before: for a NEW sale the record exists
          // now, and pressing save again from here would create a second one.
          let costError: string | null = null;
          try {
            const validCostItems = costItems.filter(ci => ci.amount > 0);
            const costRes = await fetch(`/api/admin/sales/${recordId}/costs/sync`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(validCostItems),
            });
            if (!costRes.ok) {
              const body = await costRes.json().catch(() => null);
              costError =
                costRes.status === 401
                  ? "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่"
                  : typeof body?.error === "string" && body.error
                    ? body.error
                    : `รหัสข้อผิดพลาด ${costRes.status}`;
            }
          } catch {
            costError = "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้";
          }
          if (costError) {
            alert(
              `บันทึกรายการขายแล้ว แต่บันทึกต้นทุนไม่สำเร็จ (${costError})\n` +
                "กรุณาเปิดรายการนี้เพื่อแก้ไข แล้วบันทึกต้นทุนอีกครั้ง"
            );
          }
        }

        onSaveSuccess();
      } else {
        const err = await res.json();
        alert(err.error || "เกิดข้อผิดพลาด");
      }
    } catch { 
      alert("เกิดข้อผิดพลาด");
    } finally {
      setIsSaving(false);
    }
  };

  // Hidden until the first load is done — the lists and the record each answered once.
  if (recordLoad === "first" || listsWaiting) return null;
  const recordFailed = recordLoad === "failed" || recordLoad === "retrying";

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[200] flex items-center justify-center p-4 animate-fade-in" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-white">
          <h3 className="text-xl font-bold text-gray-800">{editingId ? "แก้ไขรายการขาย" : "บันทึกยอดขาย"}</h3>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition-colors">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="p-6 space-y-5 overflow-y-auto min-h-0">
          {recordFailed ? (
            // The sale or its costs could not be read. An empty form here would
            // look like the sale, and saving it would delete every stored cost.
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-red-700">โหลดรายการขายไม่สำเร็จ กรุณาลองใหม่</span>
              <span className="flex items-center gap-3">
                {recordLoad === "retrying" && <span className="text-xs text-red-600">กำลังโหลด...</span>}
                <button
                  type="button"
                  onClick={retryRecord}
                  disabled={recordLoad === "retrying"}
                  className="px-3 py-1.5 text-xs font-semibold bg-white border border-red-200 text-red-700 rounded-lg hover:bg-red-100 transition-colors disabled:opacity-50"
                >
                  ลองใหม่
                </button>
              </span>
            </div>
          ) : (
          <>
            <LookupListsNotice failed={listsFailed} onRetry={retryLists} />
            {accountingDoc && <SaleAccountingLockNotice doc={accountingDoc} />}
            <fieldset disabled={locked} className="contents">
            <div className="flex gap-6 mb-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="saleType" value="equipment" checked={form.saleType === "equipment"} onChange={(e) => { const v = e.target.value; setForm(prev => ({ ...prev, saleType: v as any })); }} className="w-4 h-4 text-indigo-600 focus:ring-indigo-500" />
                <span className="text-sm font-semibold text-gray-800">💻 ขายเครื่อง</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="radio" name="saleType" value="service" checked={form.saleType === "service"} onChange={(e) => { const v = e.target.value; setForm(prev => ({ ...prev, saleType: v as any })); }} className="w-4 h-4 text-amber-600 focus:ring-amber-500" />
                <span className="text-sm font-semibold text-gray-800">🔧 ขายงาน Service</span>
              </label>
            </div>
            </fieldset>
            
            <fieldset disabled={locked} className="contents">
            <div className="grid grid-cols-2 gap-4 relative z-[60]">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">วันที่ขาย <span className="text-red-500">*</span></label>
                <DatePicker
                    selected={form.saleDate ? new Date(form.saleDate) : null}
                    onChange={(date) => { const v = date ? toLocalDateString(date) : ""; setForm(prev => ({ ...prev, saleDate: v })); }}
                    className={`w-full px-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all ${formErrors.saleDate ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200" : "bg-gray-50 border-gray-200 focus:ring-indigo-500/20 focus:border-indigo-500"}`}
                  />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">เซลล์</label>
                <SearchableDropdown options={salespersonOptions} value={form.salespersonId} onChange={(v) => setForm(prev => ({ ...prev, salespersonId: v }))} placeholder="เลือกเซลล์..." />
              </div>
            </div>
            </fieldset>

            {multiLineBill && !locked && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-sm text-amber-900">
                <p className="font-bold">ใบขายนี้มีสินค้า {lineCount} รายการ</p>
                <p className="mt-1 leading-relaxed">
                  ช่องชื่อสินค้า จำนวน ราคาต่อหน่วย และยอดรวม จึงถูกล็อกไว้ — ฟอร์มนี้แก้ได้ครั้งละ 1 สินค้า
                  ถ้าแก้จากที่นี่ ยอดขายรวมจะไม่ตรงกับรายการสินค้าในบิล
                  ดูรายการสินค้าทั้งหมดได้ที่ลูกศร ▸ หน้าแถวในตาราง &quot;รายการขาย&quot; ในหน้า Dashboard
                  ถ้าต้องแก้จำนวน ราคา หรือตัวสินค้า ให้ลบใบขายนี้แล้วสร้างใหม่จากใบเสนอราคาเดิม
                  ส่วนวันที่ขาย ลูกค้า เลขที่ PO / Invoice / ใบส่งของ / ใบเสร็จ การรับประกัน และหมายเหตุ แก้ได้ตามปกติ
                </p>
              </div>
            )}

            {/* `<fieldset disabled>` is how this project disables a field group
                (it is also the only way to disable a SearchableDropdown), and
                `display: contents` keeps the surrounding layout untouched. */}
            <fieldset disabled={multiLineBill || locked} className="contents">
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1.5">ชื่อสินค้าที่แสดง <span className="text-red-500">*</span></label>
              <input
                type="text"
                required
                value={form.productName}
                onChange={(e) => { const v = e.target.value; setForm(prev => ({ ...prev, productName: v })); }}
                placeholder="ชื่อเครื่อง / สินค้า / บริการ"
                className={`w-full px-3 py-2.5 border rounded-xl text-sm focus:ring-2 outline-none disabled:bg-gray-100 disabled:text-gray-500 ${formErrors.productName ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200" : "border-gray-200 focus:ring-indigo-200 focus:border-indigo-400"}`}
              />
            </div>
            </fieldset>
            
            <fieldset disabled={locked} className="contents">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">ลูกค้า</label>
                <SearchableDropdown
                  options={customerOptions}
                  value={form.customerId}
                  onChange={(v) => {
                    const c = customers.find((x) => x.id === v);
                    setForm(prev => ({ ...prev, customerId: v, companyId: c?.companyId || prev.companyId }));
                  }}
                  placeholder="เลือกลูกค้า..."
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">บริษัท</label>
                <SearchableDropdown options={companyOptions} value={form.companyId} onChange={(v) => setForm(prev => ({ ...prev, companyId: v }))} placeholder="เลือกบริษัท..." />
              </div>
            </div>
            </fieldset>

            <fieldset disabled={multiLineBill || locked} className="contents">
            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">จำนวน <span className="text-red-500">*</span></label>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={form.qty || ""}
                  onChange={(e) => {
                    const val = e.target.value;
                    const q = val === "" ? 0 : Math.max(0, parseInt(val, 10) || 0);
                    setForm(prev => ({ ...prev, qty: q, totalAmount: q * prev.unitPrice }));
                  }}
                  onWheel={(e) => e.currentTarget.blur()}
                  placeholder="1"
                  className={`w-full px-3 py-2.5 border rounded-xl text-sm focus:ring-2 outline-none disabled:bg-gray-100 disabled:text-gray-500 ${formErrors.qty ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200" : "border-gray-200 focus:ring-indigo-200 focus:border-indigo-400"}`}
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">ราคาต่อหน่วย (฿) <span className="text-red-500">*</span></label>
                <FormattedNumberInput
                  value={form.unitPrice || 0}
                  onChange={(val) => {
                    setForm(prev => ({ ...prev, unitPrice: val, totalAmount: (prev.qty || 1) * val }));
                  }}
                  placeholder="0"
                  className={`w-full px-3 py-2.5 border rounded-xl text-sm focus:ring-2 outline-none font-medium text-gray-800 disabled:bg-gray-100 disabled:text-gray-500 ${formErrors.unitPrice ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200" : "border-gray-200 focus:ring-indigo-200 focus:border-indigo-400"}`}
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">ยอดรวม (฿)</label>
                <FormattedNumberInput
                  value={form.totalAmount || 0}
                  onChange={(val) => setForm(prev => ({ ...prev, totalAmount: val }))}
                  placeholder="0"
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400 outline-none bg-gray-50 font-semibold text-gray-800 disabled:text-gray-500"
                />
              </div>
            </div>
            </fieldset>

            {/* Cost Calculator Section */}
            <div className="border border-dashed border-emerald-300 rounded-xl bg-emerald-50/50 p-4 relative z-50">
              <div className="flex justify-between items-center mb-3">
                <button
                  type="button"
                  onClick={() => { setShowCostCalc(!showCostCalc); if (!showCostCalc && costItems.length === 0) addLocalCostItem(); }}
                  className="text-sm font-semibold text-emerald-700 hover:text-emerald-800"
                >
                  💰 {showCostCalc ? "ซ่อน" : "เปิด"} ตัวช่วยคำนวณต้นทุน
                </button>
                {(form.totalAmount > 0 || costTotal > 0) && (
                  <div className="flex items-center gap-3 text-sm">
                    <span className="text-gray-500">กำไร: <span className={`font-bold ${formProfit >= 0 ? "text-emerald-700" : "text-red-600"}`}>฿{fmtDec(formProfit)}</span></span>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${formMargin >= 20 ? "bg-emerald-100 text-emerald-700" : formMargin >= 10 ? "bg-amber-100 text-amber-700" : formMargin >= 0 ? "bg-red-100 text-red-700" : "bg-red-200 text-red-800"}`}>
                      Margin {formMargin.toFixed(1)}%
                    </span>
                  </div>
                )}
              </div>
              {showCostCalc && (
                <div className="space-y-2">
                  {costItems.map((ci, idx) => (
                    <div key={idx} className="flex gap-2 items-start">
                      <SearchableDropdown
                        options={COST_TYPE_OPTIONS}
                        value={ci.costType}
                        onChange={(v) => updateLocalCostItem(idx, "costType", v)}
                        placeholder="ประเภท..."
                        className="w-44 shrink-0"
                        buttonClassName="h-[38px] border-gray-200"
                      />
                      <input type="text" value={ci.label} onChange={(e) => updateLocalCostItem(idx, "label", e.target.value)} placeholder="รายละเอียด" className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-emerald-200 outline-none" />
                      <FormattedNumberInput value={ci.amount || 0} onChange={(val) => updateLocalCostItem(idx, "amount", val)} placeholder="0" className={`w-28 px-3 py-2 border rounded-lg text-sm text-right font-medium outline-none ${costSubmitError && (!ci.amount || ci.amount <= 0) ? "border-red-400 bg-red-50 focus:ring-2 focus:ring-red-200" : "border-gray-200 focus:ring-2 focus:ring-emerald-200"}`} />
                      <button type="button" onClick={() => removeLocalCostItem(idx)} className="p-2 text-gray-400 hover:text-red-500 transition-colors shrink-0">✕</button>
                    </div>
                  ))}
                  <div className="flex justify-between items-center pt-2">
                    <button type="button" onClick={addLocalCostItem} className="text-sm text-emerald-600 hover:text-emerald-700 font-medium">+ เพิ่มรายการต้นทุน</button>
                    <div className="text-sm font-semibold text-gray-700">รวมต้นทุน: <span className="text-amber-700">฿{fmtDec(costTotal)}</span></div>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">อ้างอิงใบเสนอราคา</label>
                <input type="text" value={form.quotationRef} onChange={(e) => setForm(prev => ({ ...prev, quotationRef: e.target.value }))} placeholder="เลขที่ใบเสนอราคา" className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400 outline-none" />
              </div>
              <fieldset disabled={locked} className="contents">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">อ้างอิงใบ PO <span className="text-red-500">*</span></label>
                <input type="text" value={form.poRef} onChange={(e) => setForm(prev => ({ ...prev, poRef: e.target.value }))} placeholder="เลขที่ใบ PO" className={`w-full px-3 py-2.5 border rounded-xl text-sm focus:ring-2 outline-none disabled:bg-gray-100 disabled:text-gray-500 ${formErrors.poRef ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200" : "border-gray-200 focus:ring-indigo-200 focus:border-indigo-400"}`} />
              </div>
              </fieldset>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">อ้างอิงใบส่งสินค้า</label>
                <input type="text" value={form.deliveryRef} onChange={(e) => setForm(prev => ({ ...prev, deliveryRef: e.target.value }))} placeholder="เลขที่ใบส่งสินค้า" className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400 outline-none" />
              </div>
              <fieldset disabled={locked} className="contents">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">อ้างอิงใบ Invoice</label>
                <input type="text" value={form.invoiceRef} onChange={(e) => setForm(prev => ({ ...prev, invoiceRef: e.target.value }))} placeholder="เลขที่ใบ Invoice" className={`w-full px-3 py-2.5 border rounded-xl text-sm focus:ring-2 outline-none disabled:bg-gray-100 disabled:text-gray-500 ${formErrors.invoiceRef ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200" : "border-gray-200 focus:ring-indigo-200 focus:border-indigo-400"}`} />
              </div>
              </fieldset>
              <fieldset disabled={locked} className="contents">
              <div>
                <label className="block text-sm font-semibold text-gray-700 mb-1.5">อ้างอิงใบเสร็จ</label>
                <input type="text" value={form.receiptRef} onChange={(e) => setForm(prev => ({ ...prev, receiptRef: e.target.value }))} placeholder="เลขที่ใบเสร็จ" className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400 outline-none disabled:bg-gray-100 disabled:text-gray-500" />
              </div>
              </fieldset>
            </div>

            {form.saleType === "equipment" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 relative z-40">
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">วันเริ่มรับประกัน <span className="text-red-500">*</span></label>
                  <DatePicker
                    selected={form.warrantyStartDate ? new Date(form.warrantyStartDate) : null}
                    onChange={(date) => { const v = date ? toLocalDateString(date) : ""; setForm(prev => ({ ...prev, warrantyStartDate: v })); }}
                    placeholderText="ไม่ระบุ"
                    isClearable
                    className={`w-full px-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all ${formErrors.warrantyStartDate ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200" : "bg-gray-50 border-gray-200 focus:ring-indigo-500/20 focus:border-indigo-500"}`}
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-gray-700 mb-1.5">วันหมดรับประกัน <span className="text-red-500">*</span></label>
                  <DatePicker
                    selected={form.warrantyEndDate ? new Date(form.warrantyEndDate) : null}
                    onChange={(date) => { const v = date ? toLocalDateString(date) : ""; setForm(prev => ({ ...prev, warrantyEndDate: v })); }}
                    placeholderText="ไม่ระบุ"
                    isClearable
                    className={`w-full px-4 py-2.5 border rounded-xl text-sm focus:outline-none focus:ring-2 transition-all ${formErrors.warrantyEndDate ? "border-red-500 bg-red-50 focus:border-red-500 focus:ring-red-200" : "bg-gray-50 border-gray-200 focus:ring-indigo-500/20 focus:border-indigo-500"}`}
                  />
                </div>
              </div>
            )}

            {form.saleType === "equipment" && form.qty > 0 && (
              <div className="p-5 bg-gray-50 border border-gray-100 rounded-2xl">
                <label className="block text-sm font-semibold text-gray-700 mb-3">หมายเลขซีเรียล</label>
                {form.loadedEquipments.length > 0 && (
                  <p className="text-xs text-gray-500 mb-3">
                    แต่ละช่องผูกกับ «เครื่องเดิม» ที่ระบุไว้ใต้ช่องนั้นแล้ว —
                    ประวัติซ่อม/สอบเทียบของเครื่องจะไม่สลับกัน แม้จะยังไม่มี Serial
                  </p>
                )}
                {/* One product + one warranty pair cannot describe a bill of
                    several รุ่น, so the server leaves each machine's model and
                    dates alone there. Without this line that refusal is a
                    silent no-op the admin never sees. */}
                {editingId && isMixedModelBill(form.loadedEquipments) && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-3">
                    ใบขายนี้มีเครื่องหลายรุ่นในบิลเดียว — การแก้ «สินค้า» และ «วันที่รับประกัน»
                    ด้านบนจะ<strong>ไม่</strong>ถูกเขียนทับลงเครื่องแต่ละเครื่อง
                    (กันไม่ให้เครื่องคนละรุ่นได้รุ่น/วันประกันผิด) ช่อง Serial
                    ด้านล่างยังบันทึกได้ตามปกติ ถ้าต้องแก้รุ่นหรือวันประกันของเครื่องใดเครื่องหนึ่ง
                    ให้แก้รายเครื่องที่หน้า «ลูกค้า → อุปกรณ์»
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {Array.from({ length: Math.min(form.qty, 50) }).map((_, i) => {
                    // Which physical machine this box is bound to — without it
                    // two blank-serial machines print identically.
                    const loaded = form.loadedEquipments[i];
                    return (
                    <div key={i} className="bg-white p-2 rounded-xl border border-gray-200">
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-gray-500 font-bold bg-gray-100 px-2 py-1 rounded-md shrink-0">#{i + 1}</span>
                        <input type="text" value={(form.serialNumbers && form.serialNumbers[i]) || ""} onChange={(e) => { const val = e.target.value; setForm(prev => { const newSn = [...(prev.serialNumbers || [])]; newSn[i] = val; return { ...prev, serialNumbers: newSn }; }); }} placeholder="Serial Number..." className="w-full px-2 py-1 text-sm focus:outline-none bg-transparent" />
                      </div>
                      {editingId && (
                        <p className="text-xs text-gray-400 pl-1 pt-1 leading-snug">
                          {loaded
                            ? `เครื่องเดิม: ${loaded.productName || "ไม่ระบุรุ่น"}${loaded.serialNumber ? ` • S/N เดิม ${loaded.serialNumber}` : " • ยังไม่มี Serial"}`
                            : "เครื่องใหม่ (เพิ่มจากการเพิ่มจำนวน)"}
                        </p>
                      )}
                    </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
          )}
        </div>
        <div className="p-6 border-t border-gray-100 flex justify-end gap-3 sticky bottom-0 bg-white z-10 rounded-b-2xl">
          {recordFailed ? (
            // No save button anywhere while the sale is not loaded.
            <button onClick={onClose} className="px-5 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-xl font-semibold hover:bg-gray-50 transition-all text-sm shadow-sm">
              ปิด
            </button>
          ) : (
            <>
              <button onClick={onClose} className="px-5 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-xl font-semibold hover:bg-gray-50 transition-all text-sm shadow-sm">
                ยกเลิก
              </button>
              <button onClick={handleSave} disabled={isSaving} className="px-5 py-2.5 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 transition-all text-sm shadow-sm flex items-center gap-2 disabled:opacity-50">
                {isSaving ? "กำลังบันทึก..." : "บันทึกข้อมูล"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
