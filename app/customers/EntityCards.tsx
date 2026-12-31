"use client";

import RowActions from "../components/RowActions";
import { customerNoteActivityAt, isNoteRecentlyUpdated } from "../lib/customerOrder";
import { displayDateTimeParts } from "../lib/dateFormat";
import type { Customer } from "../lib/types";
import { DefaultApproverPill, SignaturePill } from "./DefaultApproverPicker";
import { CallLink, CardFooter, CardList, ListCard, MailLink } from "./ListCards";
import { companyDistrict, companyProvince, companySalespersonName, customerProvince, customerSalespersonName } from "./listHelpers";
import type { Company, Salesperson } from "./types";

// The cards of the three lists the page loads itself (the equipment tab draws
// its own, beside the helpers it already has). They show what the table's row
// shows — the table's columns folded into a few lines — and open the same
// windows; what to do when one is clicked, edited or deleted is the page's.

/** "จังหวัด · เซลล์ผู้ดูแล": the parts that exist, with no stray separator. */
const joinLine = (...parts: (string | undefined | null)[]) => parts.filter(Boolean).join(" · ");

/** A note's date for a card: "10 มี.ค. 2026 12:00", the day without a leading zero. Null when there is none. */
function noteDateText(c: Customer): string | null {
  const p = displayDateTimeParts(customerNoteActivityAt(c));
  return p ? `${Number(p.day)} ${p.month} ${p.year} ${p.time}` : null;
}

export function CustomerCards({
  customers,
  now,
  provinces,
  caretakers,
  onOpen,
  onEdit,
  onDelete,
}: {
  customers: readonly Customer[];
  /** For the green "note changed in the last 12 hours" card. */
  now: number;
  /** Each company's province as stored, and its caretaker's name — both by company id. */
  provinces: ReadonlyMap<string, string>;
  caretakers: ReadonlyMap<string, string>;
  onOpen: (customer: Customer) => void;
  onEdit: (customer: Customer) => void;
  onDelete: (customer: Customer) => void;
}) {
  return (
    <CardList label="รายชื่อลูกค้า">
      {customers.map((c) => {
        const place = joinLine(customerProvince(c, provinces), customerSalespersonName(c, caretakers));
        const noteAt = noteDateText(c);
        return (
          <ListCard key={c.id} label={`ดูข้อมูล ${c.name}`} onOpen={() => onOpen(c)} highlighted={isNoteRecentlyUpdated(c, now)}>
            <div className="min-w-0">
              <p className="font-bold text-gray-900 break-words">{c.name}</p>
              {c.companyName && <p className="font-medium text-gray-700 break-words">{c.companyName}</p>}
              {c.department && <p className="text-sm text-gray-500">{c.department}</p>}
              {place && <p className="text-sm text-gray-500">{place}</p>}
              {c.lineId?.trim() && <p className="text-sm text-gray-500 line-clamp-2 break-words">LINE: {c.lineId.trim()}</p>}
              {c.otherContact?.trim() && <p className="text-sm text-gray-500 line-clamp-2 break-words">{c.otherContact.trim()}</p>}
            </div>
            {noteAt && (
              <p className="text-xs text-gray-500">
                บันทึกล่าสุด <span className="tabular-nums">{noteAt}</span>
              </p>
            )}
            <CardFooter
              actions={<RowActions size="card" name={c.name} onEdit={() => onEdit(c)} onDelete={() => onDelete(c)} />}
            >
              <CallLink phone={c.phone} />
              <MailLink email={c.email} />
            </CardFooter>
          </ListCard>
        );
      })}
    </CardList>
  );
}

export function CompanyCards({
  companies,
  salespersonNames,
  customerCounts,
  customersLoaded,
  onOpen,
  onEdit,
  onDelete,
}: {
  companies: readonly Company[];
  /** Salesperson names by id — the เซลล์ผู้ดูแล. */
  salespersonNames: ReadonlyMap<string, string>;
  /** How many customers each company has, by company id. */
  customerCounts: ReadonlyMap<string, number>;
  /** Until the customers have loaded, the count is not known: "-", never a false 0. */
  customersLoaded: boolean;
  onOpen: (company: Company) => void;
  onEdit: (company: Company) => void;
  onDelete: (company: Company) => void;
}) {
  return (
    <CardList label="รายชื่อบริษัท">
      {companies.map((c) => {
        const place = joinLine(companyProvince(c), companyDistrict(c));
        const caretaker = companySalespersonName(c, salespersonNames);
        return (
          <ListCard key={c.id} label={`ดูข้อมูล ${c.name}`} onOpen={() => onOpen(c)}>
            <div className="min-w-0">
              <p className="font-bold text-gray-900 break-words">{c.name}</p>
              {/* Two lines of the note at most; the window has all of it. */}
              {c.note && <p className="text-sm text-gray-500 line-clamp-2 break-words">{c.note}</p>}
              {place && <p className="text-sm text-gray-500">{place}</p>}
              {caretaker && <p className="text-sm text-gray-500">เซลล์ผู้ดูแล: {caretaker}</p>}
              <p className="text-sm text-gray-500">
                ลูกค้า{" "}
                <span className="tabular-nums" data-testid="company-customer-count">
                  {customersLoaded ? (customerCounts.get(c.id) || 0).toLocaleString("th-TH") : "-"}
                </span>{" "}
                คน
              </p>
            </div>
            <CardFooter
              actions={<RowActions size="card" name={c.name} onEdit={() => onEdit(c)} onDelete={() => onDelete(c)} />}
            >
              <CallLink phone={c.phone} />
            </CardFooter>
          </ListCard>
        );
      })}
    </CardList>
  );
}

/**
 * How many companies a salesperson looks after, as a button that leads to
 * those companies (the page switches to the companies tab, filtered to them).
 * "0" is a real 0 and is a button too. Until the companies have loaded the
 * number is not known — "-", never a false 0, and not a button. A click (or
 * Enter / Space) here must not open the row or the card it sits in.
 */
export function CompanyCountButton({
  name,
  count,
  loaded,
  onClick,
  size,
}: {
  /** The salesperson's name, for the button's label. */
  name: string;
  count: number;
  loaded: boolean;
  onClick: () => void;
  size: "row" | "card";
}) {
  return (
    <span data-testid="salesperson-company-count">
      {loaded ? (
        <button
          type="button"
          aria-label={`ดูบริษัทที่ ${name} ดูแล`}
          title="ดูบริษัทที่ดูแล"
          onClick={(e) => {
            e.stopPropagation();
            onClick();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") e.stopPropagation();
          }}
          className={
            size === "card"
              ? "inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-orange-200 bg-orange-50 px-2.5 font-semibold tabular-nums text-orange-700 transition-colors hover:bg-orange-100"
              : "rounded-lg px-2 py-1 font-semibold tabular-nums text-orange-700 underline decoration-dotted underline-offset-2 transition-colors hover:bg-orange-50"
          }
        >
          {count.toLocaleString("th-TH")}
        </button>
      ) : (
        "-"
      )}
    </span>
  );
}

export function SalespersonCards({
  salespeople,
  defaultApproverId,
  companyCounts,
  companiesLoaded,
  onShowCompanies,
  onOpen,
  onEdit,
  onDelete,
}: {
  salespeople: readonly Salesperson[];
  /** The salesperson a new quotation names as its ผู้อนุมัติ, if any. */
  defaultApproverId: string | null;
  /** How many companies each looks after, by salesperson id (no entry: none). */
  companyCounts: ReadonlyMap<string, number>;
  /** Until the companies have loaded the count is not known: "-", never a false 0. */
  companiesLoaded: boolean;
  /** The number was pressed: show that person's companies. */
  onShowCompanies: (salesperson: Salesperson) => void;
  onOpen: (salesperson: Salesperson) => void;
  onEdit: (salesperson: Salesperson) => void;
  onDelete: (salesperson: Salesperson) => void;
}) {
  return (
    <CardList label="รายชื่อพนักงานขาย">
      {salespeople.map((s) => (
        <ListCard key={s.id} label={`ดูข้อมูล ${s.name}`} onOpen={() => onOpen(s)}>
          <div className="min-w-0">
            <p className="font-bold text-gray-900 break-words">{s.name}</p>
            {(s.id === defaultApproverId || s.signatureUrl) && (
              <div className="mt-1 flex flex-wrap gap-1.5">
                {s.id === defaultApproverId && <DefaultApproverPill />}
                {s.signatureUrl && <SignaturePill />}
              </div>
            )}
            <p className="mt-1 flex items-center gap-2 text-sm text-gray-500">
              บริษัทที่ดูแล
              <CompanyCountButton
                name={s.name}
                count={companyCounts.get(s.id) || 0}
                loaded={companiesLoaded}
                onClick={() => onShowCompanies(s)}
                size="card"
              />
            </p>
          </div>
          <CardFooter
            actions={<RowActions size="card" name={s.name} onEdit={() => onEdit(s)} onDelete={() => onDelete(s)} />}
          >
            <CallLink phone={s.phone} />
            <MailLink email={s.email} />
          </CardFooter>
        </ListCard>
      ))}
    </CardList>
  );
}
