import type { CustomerEquipment } from "./types";

// Whether a machine with no warranty start date counts as "ข้อมูลไม่ครบ". It does
// not for the customer's own machine with the warranty alert switched off: there
// is no warranty of ours to date. A missing serial number counts for every
// machine. The SQL twin is INCOMPLETE_WHERE in crmStore.getAlerts.
export function expectsWarrantyStart(
  e: Pick<CustomerEquipment, "ownershipSource" | "warrantyAlertEnabled">
): boolean {
  // Reads hand the switch back as 0/1; "never set" means on.
  return !(e.ownershipSource === "customer_owned" && !(e.warrantyAlertEnabled ?? true));
}
