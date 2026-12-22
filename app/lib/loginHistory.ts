// The shapes of a login record (a row of login_events) — what lib/loginEvents.ts
// writes. Pure types, no server imports.
//
// A login to a two-factor account is TWO requests, and each is stored as its
// own row: the password (outcome "password_ok") and then the code
// ("signed_in" by totp / backup). Both carry the same login attempt id
// (lib/twoFactorPending.ts), so the two rows of one login can be told apart
// from another login's. Nothing on screen reads them since the /settings box
// was removed (2026-12-22); the rows are still written because the new-device
// email's hourly / daily cap counts them.

export type LoginOutcome = "signed_in" | "password_ok";
/** What completed the step: the password alone, or a code after it. */
export type LoginMethod = "password" | "totp" | "backup";
/**
 * The new-device email for the step. null: none was due (a known browser, or
 * the code step — the email goes out at the password step only).
 */
export type LoginAlertStatus = "pending" | "sent" | "failed" | "capped" | "no_smtp";
