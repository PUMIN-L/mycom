/**
 * The LINE block of the contact section: the company's LINE Official Account,
 * with no personal LINE ID (owner, 2026-12-16). The QR is the owner's own image
 * file, shown inline so a visitor on a desktop can scan it without opening the
 * modal first.
 */
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("@/app/i18n/LanguageContext", () => ({
  useLanguage: () => ({ lang: "th", setLang: vi.fn() }),
  useT: () => (o: { th: string } | undefined) => o?.th ?? "",
}));

import Contact from "@/app/components/Contact";
import { LINE_URL, LINE_QR_IMAGE } from "@/app/lib/contact";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderContact() {
  return render(<Contact email="info@example.com" phone="02-000-0000" address="นนทบุรี" />);
}

describe("Contact — the LINE Official Account", () => {
  it("shows the Official Account button and the owner's QR image, and no LINE ID", () => {
    const { container } = renderContact();

    expect(screen.getByRole("button", { name: "LINE Official" })).toBeInTheDocument();

    const qr = screen.getByRole("img", { name: "LINE Official QR Code" });
    expect(qr.getAttribute("src")).toContain(LINE_QR_IMAGE);
    expect(qr.getAttribute("src")).not.toContain("/_next/image");

    // The QR is a link to the add-friend page too, named for a screen reader.
    const qrLink = screen.getByRole("link", { name: "LINE Official QR Code" });
    expect(qrLink.getAttribute("href")).toBe(LINE_URL);
    expect(qrLink).toHaveAttribute("target", "_blank");
    expect(qrLink.getAttribute("rel")).toContain("noopener");

    expect(container.innerHTML).not.toMatch(/puminkmutnb|line:\/\//);
  });

  it("opens the QR modal from the button on a desktop", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" });
    renderContact();

    fireEvent.click(screen.getByRole("button", { name: "LINE Official" }));

    expect(await screen.findByText("ติดต่อเราผ่าน LINE Official")).toBeInTheDocument();
  });

  it("goes straight to the Official Account link from the button on a phone", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)" });
    const assign = vi.fn();
    // next/image reads location.href to resolve the QR's relative src (the inline QR is on this
    // page), so the stub has to hand back a real address, unlike the Footer test's.
    vi.stubGlobal("location", {
      get href() { return "http://localhost/contact"; },
      set href(v: string) { assign(v); },
    });
    renderContact();

    fireEvent.click(screen.getByRole("button", { name: "LINE Official" }));

    expect(assign).toHaveBeenCalledWith(LINE_URL);
    expect(screen.queryByText("ติดต่อเราผ่าน LINE Official")).not.toBeInTheDocument();
  });
});
