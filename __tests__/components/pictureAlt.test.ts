/**
 * pictureAlt — what a picture's alt text is on a content page: the description the admin typed
 * for it (editor step 3.4) when there is one, else what it always was (the page's title, for a
 * gallery's pictures with "– รูปที่ N" after it).
 */
import { describe, it, expect } from "vitest";

import { pictureAlt } from "@/app/components/contentBlocks/pictureAlt";

const TITLE = "เครื่องชั่ง PR224";

describe("pictureAlt", () => {
  it("the description, when it has any text", () => {
    expect(pictureAlt("มองจากด้านหน้า", TITLE)).toBe("มองจากด้านหน้า");
  });

  it("the description is trimmed", () => {
    expect(pictureAlt("  มองจากด้านหน้า \n", TITLE)).toBe("มองจากด้านหน้า");
  });

  it("no description: the fallback, exactly as it was given", () => {
    expect(pictureAlt(undefined, TITLE)).toBe(TITLE);
    expect(pictureAlt("", TITLE)).toBe(TITLE);
    expect(pictureAlt("   \t ", TITLE)).toBe(TITLE);
    expect(pictureAlt(undefined, `${TITLE} – รูปที่ 2`)).toBe(`${TITLE} – รูปที่ 2`);
  });

  it("something that is not text (stale or hand-made data) is no description", () => {
    expect(pictureAlt(null as unknown as string, TITLE)).toBe(TITLE);
    expect(pictureAlt(5 as unknown as string, TITLE)).toBe(TITLE);
    expect(pictureAlt({} as unknown as string, TITLE)).toBe(TITLE);
  });
});
