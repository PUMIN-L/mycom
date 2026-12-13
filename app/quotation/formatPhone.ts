/**
 * A Thai phone number as the quotation prints it: ten digits as 3-3-4 (a mobile), nine as 2-3-4 (a Bangkok landline); anything
 * else — an extension, a +66 number, too few digits — exactly as it was typed. It lived inside `page.tsx`; the quotation paper
 * (quotePaper.ts) prints phones the same way, so it moved here, unchanged.
 */
export function formatPhone(phone: string) {
  if (!phone) return phone;
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 9) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
  }
  return phone;
}
