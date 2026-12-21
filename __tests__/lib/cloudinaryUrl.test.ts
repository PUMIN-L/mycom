// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  cloudinaryImageLoader,
  cloudinaryResized,
  cloudinaryResponsive,
  cloudinaryTrimmedLoader,
  RESPONSIVE_WIDTHS,
} from "@/app/lib/cloudinaryUrl";

const BASE = "https://res.cloudinary.com/demo/image/upload";

describe("cloudinaryResized", () => {
  it("asks Cloudinary for a width-limited, auto-format, auto-quality copy", () => {
    expect(cloudinaryResized(`${BASE}/v1712/samples/mycom/x.jpg`, 800)).toBe(
      `${BASE}/f_auto,q_auto,c_limit,w_800/v1712/samples/mycom/x.jpg`
    );
  });

  it("works without a version segment, and keeps a query string", () => {
    expect(cloudinaryResized(`${BASE}/samples/x.png?_a=1`, 480)).toBe(
      `${BASE}/f_auto,q_auto,c_limit,w_480/samples/x.png?_a=1`
    );
  });

  it("leaves a URL that already carries a transformation alone", () => {
    expect(cloudinaryResized(`${BASE}/w_800,f_jpg/v1/x.jpg`, 800)).toBeNull();
    expect(cloudinaryResized(`${BASE}/c_fill,h_200,w_200/x.jpg`, 800)).toBeNull();
  });

  it("takes the quality as an optional third argument — q_auto when it is left out", () => {
    expect(cloudinaryResized(`${BASE}/v1/x.jpg`, 800, "q_auto")).toBe(`${BASE}/f_auto,q_auto,c_limit,w_800/v1/x.jpg`);
    // The full-screen viewer asks for the picture at (nearly) its own size, at the best quality.
    expect(cloudinaryResized(`${BASE}/v1/x.jpg`, 4000, "q_auto:best")).toBe(
      `${BASE}/f_auto,q_auto:best,c_limit,w_4000/v1/x.jpg`
    );
  });

  it("still leaves a transformed URL, or another host, alone whatever the quality", () => {
    expect(cloudinaryResized(`${BASE}/w_800,f_jpg/v1/x.jpg`, 4000, "q_auto:best")).toBeNull();
    expect(cloudinaryResized("https://example.com/demo/image/upload/v1/x.jpg", 4000, "q_auto:best")).toBeNull();
  });

  it("only touches images on Cloudinary", () => {
    expect(cloudinaryResized("https://res.cloudinary.com/demo/raw/upload/v1/doc.pdf", 800)).toBeNull();
    expect(cloudinaryResized("/images/hero-bg.jpg", 800)).toBeNull();
    expect(cloudinaryResized("http://res.cloudinary.com/demo/image/upload/v1/x.jpg", 800)).toBeNull();
    expect(cloudinaryResized("https://example.com/demo/image/upload/v1/x.jpg", 800)).toBeNull();
    expect(cloudinaryResized("not a url", 800)).toBeNull();
  });
});

// Product photos carry wide white edges of different sizes, so the machines looked
// small and uneven in a small box. Cloudinary trims the edges before it resizes:
// `e_trim/` is a transformation component of its own, in front of the resize.
describe("cloudinaryResized — trim", () => {
  it("puts e_trim/ in front of its own component", () => {
    expect(cloudinaryResized(`${BASE}/v1712/samples/mycom/x.jpg`, 384, "q_auto", { trim: true })).toBe(
      `${BASE}/e_trim/f_auto,q_auto,c_limit,w_384/v1712/samples/mycom/x.jpg`
    );
  });

  it("keeps the quality it was given, and a query string", () => {
    expect(cloudinaryResized(`${BASE}/samples/x.png?_a=1`, 480, "q_auto:best", { trim: true })).toBe(
      `${BASE}/e_trim/f_auto,q_auto:best,c_limit,w_480/samples/x.png?_a=1`
    );
  });

  it("without the option nothing changes, for anybody", () => {
    expect(cloudinaryResized(`${BASE}/v1/x.jpg`, 800)).toBe(`${BASE}/f_auto,q_auto,c_limit,w_800/v1/x.jpg`);
    expect(cloudinaryResized(`${BASE}/v1/x.jpg`, 800, "q_auto", {})).toBe(`${BASE}/f_auto,q_auto,c_limit,w_800/v1/x.jpg`);
    expect(cloudinaryResized(`${BASE}/v1/x.jpg`, 800, "q_auto", { trim: false })).toBe(
      `${BASE}/f_auto,q_auto,c_limit,w_800/v1/x.jpg`
    );
  });

  it("still leaves a transformed URL, or another host, alone", () => {
    expect(cloudinaryResized(`${BASE}/w_800,f_jpg/v1/x.jpg`, 800, "q_auto", { trim: true })).toBeNull();
    expect(cloudinaryResized(`${BASE}/e_trim/v1/x.jpg`, 800, "q_auto", { trim: true })).toBeNull();
    expect(cloudinaryResized("https://example.com/demo/image/upload/v1/x.jpg", 800, "q_auto", { trim: true })).toBeNull();
    expect(cloudinaryResized("/images/x.png", 800, "q_auto", { trim: true })).toBeNull();
  });
});

describe("cloudinaryTrimmedLoader", () => {
  it("hands next/image a trimmed, Cloudinary-resized URL for the width it asks for", () => {
    expect(cloudinaryTrimmedLoader({ src: `${BASE}/v178/p.jpg`, width: 384 })).toBe(
      `${BASE}/e_trim/f_auto,q_auto,c_limit,w_384/v178/p.jpg`
    );
  });

  it("returns anything it cannot resize unchanged, never an optimizer URL", () => {
    expect(cloudinaryTrimmedLoader({ src: `${BASE}/w_800/v1/p.jpg`, width: 640 })).toBe(`${BASE}/w_800/v1/p.jpg`);
    expect(cloudinaryTrimmedLoader({ src: "/images/hero-bg.jpg", width: 640 })).toBe("/images/hero-bg.jpg");
  });

  it("is a different loader from the plain one, which does not trim", () => {
    expect(cloudinaryImageLoader({ src: `${BASE}/v1/p.jpg`, width: 384 })).not.toContain("e_trim");
  });
});

describe("cloudinaryResponsive", () => {
  it("offers every width in srcset, with a 1200 src", () => {
    const r = cloudinaryResponsive(`${BASE}/v1/x.jpg`)!;
    expect(r.src).toBe(`${BASE}/f_auto,q_auto,c_limit,w_1200/v1/x.jpg`);
    expect(r.srcSet.split(", ")).toEqual(
      RESPONSIVE_WIDTHS.map((w) => `${BASE}/f_auto,q_auto,c_limit,w_${w}/v1/x.jpg ${w}w`)
    );
  });

  it("is null for anything else", () => {
    expect(cloudinaryResponsive("/images/x.png")).toBeNull();
  });
});

describe("cloudinaryImageLoader", () => {
  it("hands next/image a Cloudinary-resized URL for the width it asks for", () => {
    expect(cloudinaryImageLoader({ src: `${BASE}/v1/p.jpg`, width: 640 })).toBe(
      `${BASE}/f_auto,q_auto,c_limit,w_640/v1/p.jpg`
    );
  });

  it("returns anything it cannot resize unchanged, never an optimizer URL", () => {
    expect(cloudinaryImageLoader({ src: `${BASE}/w_800/v1/p.jpg`, width: 640 })).toBe(`${BASE}/w_800/v1/p.jpg`);
    expect(cloudinaryImageLoader({ src: "/images/hero-bg.jpg", width: 640 })).toBe("/images/hero-bg.jpg");
  });
});
