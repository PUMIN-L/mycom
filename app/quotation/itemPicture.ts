// Where a quotation item's picture sits on the paper, and how big it is — the owner's choice per item. Pure.

export type PicturePosition = "right" | "name" | "below";
export type PictureSize = "small" | "medium" | "large";

/** The two OPTIONAL keys of an item. Absent (saved before) = "below" / "large", the picture as it always printed. */
export interface PictureChoice {
  imagePosition?: PicturePosition;
  imageSize?: PictureSize;
}

/** What a new line, and a picture put on a line that never had one, starts with. */
export const NEW_PICTURE = { imagePosition: "right", imageSize: "medium" } as const satisfies PictureChoice;

/** The three places, numbered as the owner calls them — the one list the chips and the guide both read. */
export const PICTURE_POSITIONS: readonly {
  value: PicturePosition;
  number: number;
  label: string;
  recommended?: true;
  lines: readonly [string, string];
}[] = [
  {
    value: "right",
    number: 1,
    label: "ขวาของสเปค",
    recommended: true,
    lines: ["รูปอยู่ข้างชื่อเครื่องเสมอ สเปคยาวแค่ไหนรูปก็ไม่เลื่อนลง และประหยัดที่ที่สุด", "ข้อควรรู้: ช่วงที่อยู่ข้างรูป ช่องสเปคจะแคบลง"],
  },
  {
    value: "name",
    number: 2,
    label: "ใต้ชื่อเครื่อง",
    lines: ["รูปอยู่ใต้ชื่อ แล้วค่อยเป็นสเปค สเปคกว้างเต็มช่อง", "ข้อควรรู้: ใช้ที่ในหน้ามากกว่าแบบ 1"],
  },
  {
    value: "below",
    number: 3,
    label: "ใต้สเปค",
    lines: ["รูปอยู่ท้ายสเปค แบบที่เคยใช้มา", "ข้อควรรู้: ถ้าสเปคยาว รูปจะเลื่อนลงล่าง หรือไปอยู่หน้าถัดไป"],
  },
];

export const PICTURE_SIZES: readonly { value: PictureSize; label: string }[] = [
  { value: "small", label: "เล็ก" },
  { value: "medium", label: "กลาง" },
  { value: "large", label: "ใหญ่" },
];

/** An item's two keys read safely: a saved document is client data, so anything unknown is as absent. */
export function pictureLayoutOf(item: { imagePosition?: unknown; imageSize?: unknown }): { position: PicturePosition; size: PictureSize } {
  return {
    position: PICTURE_POSITIONS.find((p) => p.value === item.imagePosition)?.value ?? "below",
    size: PICTURE_SIZES.find((s) => s.value === item.imageSize)?.value ?? "large",
  };
}

/**
 * The update that puts a picture on a line: a line that had NO picture and neither key also gets `NEW_PICTURE`. A line
 * with a picture, or with a choice made, keeps what it has.
 */
export function withNewPicture<F extends { imageUrl?: string }>(item: PictureChoice & { imageUrl?: string }, fill: F): F & PictureChoice {
  if (!fill.imageUrl || item.imageUrl || item.imagePosition !== undefined || item.imageSize !== undefined) return fill;
  return { ...fill, ...NEW_PICTURE };
}

/** A chip (or the guide) picked: only that key is written — and what is already in effect returns the very same item. */
export function chooseItemPicture<T extends PictureChoice>(item: T, choice: PictureChoice): T {
  const now = pictureLayoutOf(item);
  const same =
    (choice.imagePosition === undefined || choice.imagePosition === now.position) &&
    (choice.imageSize === undefined || choice.imageSize === now.size);
  return same ? item : { ...item, ...choice };
}
