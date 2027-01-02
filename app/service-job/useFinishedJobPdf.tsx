"use client";

import { useRef, useState, type ComponentProps } from "react";
import { flushSync } from "react-dom";
import { paperToPdf } from "../quotation/paperPdf";
import { displayText } from "../lib/stripHtml";
import type { ServiceJob } from "../lib/types";
import JobSheetPaper, { type JobSheetPaperHandle } from "./JobSheetPaper";
import { SHEET_COMPANY_FALLBACK, jobFileBase, nextPaint, sheetContacts } from "./jobSheetShared";

// The PDF of a FINISHED sheet, made from the register: the same paper (JobSheetPaper) and the same exporter (paperToPdf) as the builder, with each
// machine's งานที่ทำ as recorded when the job was closed. Everything is fetched fresh; the paper is mounted off the screen only while the PDF is made.

type PaperData = Omit<ComponentProps<typeof JobSheetPaper>, "ref" | "printable" | "jumps">;

async function getJson(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(url);
  return res.json();
}

/** What the paper of this sheet says. Throws rather than hand back a paper with something missing. */
async function loadPaper(jobId: string): Promise<PaperData> {
  const [job, companies, customers, profile] = await Promise.all([
    getJson(`/api/service-jobs/${encodeURIComponent(jobId)}`) as Promise<ServiceJob>,
    getJson("/api/companies"),
    getJson("/api/customers?fields=list"),
    // Only our own address and phone: they have a fallback.
    getJson("/api/settings/company-profile").catch(() => null),
  ]);
  if (job?.id !== jobId || job.status !== "completed" || !Array.isArray(job.equipments)) throw new Error("sheet");
  if (!Array.isArray(companies) || !Array.isArray(customers)) throw new Error("lists");
  const company = companies.find((c: { id: string }) => c.id === job.companyId);
  if (!company || !customers.some((c: { id: string }) => c.id === job.customerId)) throw new Error("customer");
  return {
    jobNo: job.jobNo || "",
    jobDate: job.jobDate || "",
    technicianName: job.technicianName || "",
    companyName: company.name || "",
    contacts: sheetContacts(job.customerId, job.additionalContactIds ?? [], customers),
    machines: job.equipments.map((e) => ({
      productName: displayText(e.productName || ""),
      serialNumber: e.serialNumber || "",
      equipmentId: e.equipmentId,
      // What was recorded on closing ("" too); a machine with no record keeps what the sheet was issued with.
      workNote: displayText(e.workDone ?? e.workNote ?? ""),
    })),
    profile: {
      address: profile?.addressDisplay || SHEET_COMPANY_FALLBACK.address,
      phone: profile?.phone || SHEET_COMPANY_FALLBACK.phone,
    },
    status: job.status,
  };
}

/** `savePdf(jobId)` — one at a time. `paperNode` must be rendered by the page. */
export function useFinishedJobPdf(onError: () => void) {
  const [busyId, setBusyId] = useState("");
  const [paper, setPaper] = useState<PaperData | null>(null);
  const busyRef = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<JobSheetPaperHandle>(null);

  async function savePdf(jobId: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(jobId);
    try {
      const data = await loadPaper(jobId);
      flushSync(() => setPaper(data));
      await nextPaint();
      // The font in, the parts measured, the sheets dealt.
      await paperRef.current?.prepareForPrint();
      // THIS paper's element, never a document-wide search.
      const element = boxRef.current?.querySelector<HTMLElement>('[data-testid="job-paper"]');
      if (!element) throw new Error("paper");
      const pdf = await paperToPdf(element);
      pdf.save(`${jobFileBase(data.jobNo)}-สรุปงาน.pdf`);
    } catch {
      onError();
    } finally {
      setPaper(null);
      setBusyId("");
      busyRef.current = false;
    }
  }

  // Off the screen but laid out — never display:none: the paper measures itself.
  const paperNode = paper && (
    <div ref={boxRef} aria-hidden="true" style={{ position: "fixed", left: -10000, top: 0, width: 900 }}>
      <JobSheetPaper ref={paperRef} {...paper} printable={false} />
    </div>
  );

  return { busyId, savePdf, paperNode };
}
