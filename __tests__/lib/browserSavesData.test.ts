/**
 * browserSavesData: the browser asks sites to save data (Save-Data / Lite
 * mode). Moved out of ShowcaseClient so the gallery and the full-screen viewer
 * ask the same question.
 */
import { describe, it, expect, afterEach } from "vitest";
import { browserSavesData } from "@/app/lib/browserSavesData";

afterEach(() => {
  Object.defineProperty(navigator, "connection", { value: undefined, configurable: true });
});

describe("browserSavesData", () => {
  it("is false when the browser reports nothing", () => {
    expect(browserSavesData()).toBe(false);
  });

  it("is true only when saveData is on", () => {
    Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
    expect(browserSavesData()).toBe(true);
    Object.defineProperty(navigator, "connection", { value: { saveData: false }, configurable: true });
    expect(browserSavesData()).toBe(false);
    Object.defineProperty(navigator, "connection", { value: {}, configurable: true });
    expect(browserSavesData()).toBe(false);
  });
});
