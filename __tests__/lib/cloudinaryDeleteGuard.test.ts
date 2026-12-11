// @vitest-environment node
/**
 * Only the live site may delete from Cloudinary. "Unused" is judged against
 * whichever database the app is connected to, so a test site on a test
 * database that shares the live site's Cloudinary keys sees EVERY live picture
 * as unused. The live site is VERCEL_ENV === "production" — nothing else
 * (preview, development, unset, a look-alike value).
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { cloudinaryDeletesAllowed, CLOUDINARY_DELETE_BLOCKED } from "@/app/lib/cloudinaryDeleteGuard";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("cloudinaryDeletesAllowed", () => {
  it("is true on the live site (VERCEL_ENV=production)", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(cloudinaryDeletesAllowed()).toBe(true);
  });

  it.each(["preview", "development", "", "Production", "PRODUCTION", " production", "prod"])(
    "is false when VERCEL_ENV is %j",
    (value) => {
      vi.stubEnv("VERCEL_ENV", value);
      expect(cloudinaryDeletesAllowed()).toBe(false);
    }
  );

  it("is false when VERCEL_ENV is not set at all (local development, tests)", () => {
    vi.stubEnv("VERCEL_ENV", undefined);
    expect(cloudinaryDeletesAllowed()).toBe(false);
  });

  it("reads the environment at the moment it is called, not when the module loaded", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(cloudinaryDeletesAllowed()).toBe(false);
    vi.stubEnv("VERCEL_ENV", "production");
    expect(cloudinaryDeletesAllowed()).toBe(true);
    vi.stubEnv("VERCEL_ENV", undefined);
    expect(cloudinaryDeletesAllowed()).toBe(false);
  });
});

describe("CLOUDINARY_DELETE_BLOCKED", () => {
  it("is the exact Thai sentence the owner sees", () => {
    expect(CLOUDINARY_DELETE_BLOCKED).toBe("ลบไฟล์บน Cloudinary ได้จากเว็บจริงเท่านั้น");
  });
});
