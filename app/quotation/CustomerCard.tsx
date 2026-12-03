"use client";

/**
 * Who the quotation is for, as a card — shown in the form instead of the five
 * typed fields once the salesperson has PICKED a customer or company from the
 * system. It only reads what is in the document (the page owns the data), and
 * is part of the FORM, never of `#quote-sheet`.
 *
 * แก้ไขรายละเอียด brings the five fields back; เปลี่ยนลูกค้า throws the customer
 * away (the page clears the fields and both ids) and returns to the search.
 */
export default function CustomerCard({
  contact,
  company,
  address,
  phone,
  email,
  onEdit,
  onChange,
}: {
  contact: string;
  company: string;
  address: string;
  phone: string;
  email: string;
  /** แก้ไขรายละเอียด: show the five fields. */
  onEdit: () => void;
  /** เปลี่ยนลูกค้า: clear this customer and go back to the search. */
  onChange: () => void;
}) {
  // A company picked with no contact yet: the company is the headline.
  const title = contact.trim() || company.trim();
  const companyLine = contact.trim() ? company.trim() : "";
  const reach = [phone.trim() && `โทร ${phone.trim()}`, email.trim() && `อีเมล ${email.trim()}`]
    .filter(Boolean)
    .join(" · ");

  return (
    <div data-testid="customer-card" className="rounded-xl border border-orange-100 bg-orange-50/40 p-3 space-y-2">
      <div className="space-y-0.5 text-sm text-gray-600 min-w-0">
        {title && <p className="font-bold text-gray-900 break-words">{title}</p>}
        {companyLine && <p className="break-words">{companyLine}</p>}
        {address.trim() && <p className="whitespace-pre-line break-words">{address.trim()}</p>}
        {reach && <p className="break-words">{reach}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onEdit}
          className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 text-sm font-semibold hover:bg-gray-50 transition"
        >
          แก้ไขรายละเอียด
        </button>
        <button
          type="button"
          onClick={onChange}
          className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 text-sm font-semibold hover:bg-gray-50 transition"
        >
          เปลี่ยนลูกค้า
        </button>
      </div>
    </div>
  );
}
