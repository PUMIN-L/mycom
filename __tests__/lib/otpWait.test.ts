/** otpWait — reading a 429's Retry-After and saying a wait in Thai, for the countdown before a code may be asked again. */
import { describe, it, expect } from "vitest";
import { retryAfterSecondsOf, waitText } from "@/app/lib/otpWait";

const res = (status: number, retryAfter?: string) =>
  new Response(null, { status, headers: retryAfter === undefined ? {} : { "Retry-After": retryAfter } });

describe("retryAfterSecondsOf", () => {
  it("is the whole number of seconds of a 429", () => {
    expect(retryAfterSecondsOf(res(429, "27"))).toBe(27);
    expect(retryAfterSecondsOf(res(429, "3600"))).toBe(3600);
  });

  it("is undefined for any other status, header or not", () => {
    expect(retryAfterSecondsOf(res(503, "27"))).toBeUndefined();
    expect(retryAfterSecondsOf(res(200, "27"))).toBeUndefined();
  });

  it("is undefined without a whole positive number", () => {
    for (const bad of [undefined, "", "0", "-5", "1.5", "soon", "Wed, 21 Oct 2026 07:28:00 GMT"]) {
      expect(retryAfterSecondsOf(res(429, bad))).toBeUndefined();
    }
  });

  it("does not throw on a response with no headers (test mocks of fetch)", () => {
    expect(retryAfterSecondsOf({ status: 429 } as Response)).toBeUndefined();
  });
});

describe("waitText", () => {
  it("is in seconds below a minute", () => {
    expect(waitText(1)).toBe("1 วินาที");
    expect(waitText(59)).toBe("59 วินาที");
  });

  it("is minutes and two-digit seconds from a minute up", () => {
    expect(waitText(60)).toBe("1 นาที 00 วินาที");
    expect(waitText(303)).toBe("5 นาที 03 วินาที");
    expect(waitText(3600)).toBe("60 นาที 00 วินาที");
  });
});
