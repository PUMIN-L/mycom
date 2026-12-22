/**
 * BlockStartPanel — what an editor shows while its page has no block yet: six large
 * buttons that say what each kind of block is for, in place of the old row of small
 * buttons over "ไม่มีบล็อกใดแล้ว". It adds nothing itself: each button calls the same
 * handler the AddBlockBar's does, and the picture button shows the same spinner.
 */
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";

import BlockStartPanel from "@/app/components/contentBlocks/BlockStartPanel";
import AddBlockBar from "@/app/components/contentBlocks/AddBlockBar";
import { ADD_BLOCK_BUTTONS } from "@/app/components/contentBlocks/addBlockButtons";

afterEach(() => {
  cleanup();
});

function handlers() {
  return {
    onAddText: vi.fn(),
    onAddImage: vi.fn(),
    onAddTextImage: vi.fn(),
    onAddGallery: vi.fn(),
    onAddYoutube: vi.fn(),
    onAddSpecTable: vi.fn(),
  };
}

function panel(addingImage = false) {
  const h = handlers();
  const view = render(<BlockStartPanel addingImage={addingImage} {...h} />);
  return { ...h, ...view };
}

/** [the handler it calls, the name (as in AddBlockBar), its one line] */
const KINDS = [
  ["onAddText", "เพิ่มบล็อกข้อความ", "ย่อหน้า หัวข้อ รายการ และลิงก์"],
  ["onAddImage", "เพิ่มรูปภาพ", "รูปเดียว เต็มความกว้างหรือย่อได้"],
  ["onAddTextImage", "เพิ่มข้อความและรูปภาพ", "ข้อความคู่กับรูป ไว้ซ้ายหรือขวา"],
  ["onAddGallery", "เพิ่มแกลลอรี่ (Gallery)", "หลายรูปในกรอบเดียว สูงสุด 10 รูป"],
  ["onAddYoutube", "เพิ่มลิงก์ YouTube", "วิดีโอจากลิงก์ YouTube"],
  ["onAddSpecTable", "เพิ่มตารางสเปก", "หัวข้อกับค่า 2 ช่อง วางจาก Excel ได้"],
] as const;

describe("BlockStartPanel — what it says", () => {
  it("has the heading เริ่มจากเลือกบล็อกแรก", () => {
    panel();
    expect(screen.getByRole("heading", { name: "เริ่มจากเลือกบล็อกแรก" })).toBeInTheDocument();
  });

  it("is six buttons, in the order of the add bar", () => {
    panel();
    expect(screen.getAllByRole("button")).toHaveLength(6);
  });

  it.each(KINDS)("%s: its name and its one line", (_handler, name, line) => {
    panel();
    const button = screen.getByRole("button", { name: new RegExp(name.replace(/[()]/g, "\\$&")) });
    expect(within(button).getByText(name)).toBeInTheDocument();
    expect(within(button).getByText(line)).toBeInTheDocument();
  });

  it("every button has its icon", () => {
    panel();
    const icons = screen.getAllByRole("button").map((b) => b.querySelector("[aria-hidden='true']")?.textContent);
    expect(icons).toEqual(["📝", "🖼️", "📝🖼️", "🖼️🖼️", "▶️", "📋"]);
  });

  it("the names are the AddBlockBar's own: the same words, so the two cannot drift", () => {
    const bar = render(<AddBlockBar addingImage={false} {...handlers()} />);
    const barLabels = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    bar.unmount();
    panel();
    const panelButtons = screen.getAllByRole("button");
    expect(panelButtons).toHaveLength(barLabels.length);
    panelButtons.forEach((button, i) => {
      // "📝 เพิ่มบล็อกข้อความ" on the bar → "เพิ่มบล็อกข้อความ" in the panel.
      const name = barLabels[i].slice(barLabels[i].indexOf(" ") + 1);
      expect(button.textContent).toContain(name);
    });
  });
});

describe("BlockStartPanel — the buttons", () => {
  it.each(KINDS)("%s is called once, with nothing, by its own button only", (handler, name) => {
    const h = panel();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(name.replace(/[()]/g, "\\$&")) }));
    expect(h[handler]).toHaveBeenCalledTimes(1);
    expect(h[handler]).toHaveBeenCalledWith();
    for (const other of KINDS.map((k) => k[0])) {
      if (other !== handler) expect(h[other]).not.toHaveBeenCalled();
    }
  });

  it.each(KINDS)("%s gets no place at all: the first block goes where the page puts it (the end)", (handler, name) => {
    const h = panel();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(name.replace(/[()]/g, "\\$&")) }));
    // Neither an id nor the click event: the page's add handlers take an optional "before which block".
    expect(h[handler].mock.calls[0][0]).toBeUndefined();
    expect(h[handler].mock.calls[0]).toHaveLength(0);
  });

  it("is a grid: one column on a phone, two from sm, three from lg", () => {
    panel();
    const grid = screen.getAllByRole("button")[0].parentElement as HTMLElement;
    expect(grid.className).toMatch(/(?:^|\s)grid(?:\s|$)/);
    expect(grid.className).toMatch(/(?:^|\s)grid-cols-1(?:\s|$)/);
    expect(grid.className).toMatch(/(?:^|\s)sm:grid-cols-2(?:\s|$)/);
    expect(grid.className).toMatch(/(?:^|\s)lg:grid-cols-3(?:\s|$)/);
  });

  it("the buttons are not submit buttons (the panel may sit in a form)", () => {
    panel();
    for (const b of screen.getAllByRole("button")) expect(b.getAttribute("type")).toBe("button");
  });
});

describe("BlockStartPanel — while a picture uploads", () => {
  it("the picture button shows the spinner and กำลังอัปโหลด..., and is off", () => {
    const h = panel(true);
    const busy = screen.getByRole("button", { name: "กำลังอัปโหลด..." }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(busy.querySelector("svg.animate-spin")).not.toBeNull();
    expect(screen.queryByText("เพิ่มรูปภาพ")).toBeNull();
    fireEvent.click(busy);
    expect(h.onAddImage).not.toHaveBeenCalled();
  });

  it("the other five stay on", () => {
    panel(true);
    const buttons = screen.getAllByRole("button") as HTMLButtonElement[];
    expect(buttons.filter((b) => b.disabled)).toHaveLength(1);
  });

  it("when nothing is uploading, no button is off and nothing spins", () => {
    const { container } = panel(false);
    for (const b of screen.getAllByRole("button") as HTMLButtonElement[]) expect(b.disabled).toBe(false);
    expect(container.querySelector(".animate-spin")).toBeNull();
  });
});

// ─── the template card (editor step 4.2) ─────────────────────────────────────

const TEMPLATE_NAME = "เริ่มจากแม่แบบหน้าสินค้า";
const TEMPLATE_LINE = "จุดเด่น · รูปสินค้า · ข้อมูลทางเทคนิค (ตารางสเปก) · วิดีโอ — แก้หรือลบส่วนที่ไม่ใช้ได้ทีหลัง";

/** The panel as the two editors draw it: with the template card. */
function panelWithTemplate(addingImage = false) {
  const h = handlers();
  const onUseTemplate = vi.fn();
  const view = render(<BlockStartPanel addingImage={addingImage} {...h} onUseTemplate={onUseTemplate} />);
  return { ...h, onUseTemplate, ...view };
}

const templateCard = () => screen.getByRole("button", { name: new RegExp(TEMPLATE_NAME) }) as HTMLButtonElement;

describe("BlockStartPanel — without a template the panel is exactly what it was", () => {
  it("is the same HTML as before: the old heading, the grid of six buttons, nothing else", () => {
    const { container } = panel();
    const card =
      "flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-gray-300 bg-white px-4 py-6 text-center transition hover:border-orange-400 hover:bg-orange-50 disabled:cursor-not-allowed disabled:opacity-60";
    const button = (b: (typeof ADD_BLOCK_BUTTONS)[number]) =>
      `<button type="button" class="${card}"><span aria-hidden="true" class="text-4xl leading-none">${b.icon}</span><span class="text-base font-bold text-gray-900">${b.name}</span><span class="text-sm font-normal text-gray-500">${b.hint}</span></button>`;
    expect(container.innerHTML).toBe(
      '<div class="bg-white rounded-xl shadow-sm p-6 sm:p-8 border border-dashed border-gray-300">' +
        '<h2 class="mb-5 text-center text-lg font-bold text-gray-900">เริ่มจากเลือกบล็อกแรก</h2>' +
        '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">' +
        ADD_BLOCK_BUTTONS.map(button).join("") +
        "</div></div>"
    );
    expect(ADD_BLOCK_BUTTONS).toHaveLength(6);
  });

  it("has no template card and no sub-heading, and the old heading", () => {
    panel();
    expect(screen.queryByText(TEMPLATE_NAME)).toBeNull();
    expect(screen.queryByText("หรือเลือกบล็อกแรกเอง")).toBeNull();
    expect(screen.queryByText("✨")).toBeNull();
    expect(screen.getByRole("heading", { name: "เริ่มจากเลือกบล็อกแรก" })).toBeInTheDocument();
  });
});

describe("BlockStartPanel — with a template (onUseTemplate)", () => {
  it("the heading becomes เริ่มสร้างหน้านี้, and it is still a direct child of the panel", () => {
    const { container } = panelWithTemplate();
    const heading = screen.getByRole("heading", { name: "เริ่มสร้างหน้านี้" });
    expect(screen.queryByRole("heading", { name: "เริ่มจากเลือกบล็อกแรก" })).toBeNull();
    expect(heading.parentElement).toBe(container.firstElementChild);
  });

  it("the card is the first button: its icon ✨, its name and its one line", () => {
    panelWithTemplate();
    const card = templateCard();
    expect(screen.getAllByRole("button")[0]).toBe(card);
    expect(card.querySelector("[aria-hidden='true']")?.textContent).toBe("✨");
    expect(within(card).getByText(TEMPLATE_NAME)).toBeInTheDocument();
    expect(within(card).getByText(TEMPLATE_LINE)).toBeInTheDocument();
  });

  it("the card is a button that submits nothing, as wide as the grid, and orange-tinted", () => {
    panelWithTemplate();
    const card = templateCard();
    expect(card.getAttribute("type")).toBe("button");
    for (const name of ["w-full", "border-2", "border-orange-300", "bg-orange-50", "hover:bg-orange-100"]) {
      expect(card.className.split(/\s+/)).toContain(name);
    }
  });

  it("pressing the card calls onUseTemplate once, with nothing (not the click event), and no block handler", () => {
    const h = panelWithTemplate();
    fireEvent.click(templateCard());
    expect(h.onUseTemplate).toHaveBeenCalledTimes(1);
    expect(h.onUseTemplate.mock.calls[0]).toHaveLength(0);
    for (const [handler] of KINDS) expect(h[handler]).not.toHaveBeenCalled();
  });

  it("then a small grey heading, หรือเลือกบล็อกแรกเอง, and the six buttons after it", () => {
    panelWithTemplate();
    const sub = screen.getByText("หรือเลือกบล็อกแรกเอง");
    expect(sub.className).toContain("text-sm");
    expect(sub.className).toContain("text-gray-500");
    expect(templateCard().compareDocumentPosition(sub) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(7);
    expect(sub.compareDocumentPosition(buttons[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("the six buttons are still there, in the same order, and still call their handlers (once, with nothing)", () => {
    const h = panelWithTemplate();
    const buttons = screen.getAllByRole("button").slice(1);
    expect(buttons.map((b) => b.querySelector("[aria-hidden='true']")?.textContent)).toEqual(ADD_BLOCK_BUTTONS.map((b) => b.icon));
    for (const [handler, name] of KINDS) {
      fireEvent.click(screen.getByRole("button", { name: new RegExp(name.replace(/[()]/g, "\\$&")) }));
      expect(h[handler]).toHaveBeenCalledTimes(1);
      expect(h[handler]).toHaveBeenCalledWith();
    }
    expect(h.onUseTemplate).not.toHaveBeenCalled();
  });

  it("the six stay in their own grid: one column on a phone, two from sm, three from lg", () => {
    panelWithTemplate();
    const grid = screen.getAllByRole("button")[1].parentElement as HTMLElement;
    expect(grid.children).toHaveLength(6);
    expect(grid.className).toMatch(/(?:^|\s)grid-cols-1(?:\s|$)/);
    expect(grid.className).toMatch(/(?:^|\s)sm:grid-cols-2(?:\s|$)/);
    expect(grid.className).toMatch(/(?:^|\s)lg:grid-cols-3(?:\s|$)/);
  });

  it("every button is a button that submits nothing", () => {
    panelWithTemplate();
    for (const b of screen.getAllByRole("button")) expect(b.getAttribute("type")).toBe("button");
  });
});

describe("BlockStartPanel — a template while a picture uploads", () => {
  it("the card is off (a picture block is on its way), and pressing it does nothing", () => {
    const h = panelWithTemplate(true);
    const card = templateCard();
    expect(card.disabled).toBe(true);
    fireEvent.click(card);
    expect(h.onUseTemplate).not.toHaveBeenCalled();
  });

  it("the picture button spins and is off as before, so two buttons are off, the other five stay on", () => {
    panelWithTemplate(true);
    const buttons = screen.getAllByRole("button") as HTMLButtonElement[];
    expect(buttons.filter((b) => b.disabled)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "กำลังอัปโหลด..." })).toBeDisabled();
  });

  it("the card is on when nothing uploads", () => {
    panelWithTemplate(false);
    expect(templateCard().disabled).toBe(false);
  });
});
