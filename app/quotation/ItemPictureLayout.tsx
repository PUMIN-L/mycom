"use client";
import { useState } from "react";
import { CHIP_BUTTON, CHIP_BUTTON_ON, HINT, SMALL_ACCENT_TEXT_BUTTON } from "./formStyles";
import { PICTURE_POSITIONS, PICTURE_SIZES, pictureLayoutOf, type PictureChoice } from "./itemPicture";
import PictureLayoutGuide from "./PictureLayoutGuide";

/** Under a pictured line's picture row: where the picture prints, how big, and the guide that explains the three places. */
export default function ItemPictureLayout({
  number,
  item,
  onChoose,
}: {
  /** The line's place, 1-based (for the groups' names). */
  number: number;
  item: PictureChoice;
  onChoose: (choice: PictureChoice) => void;
}) {
  const [guide, setGuide] = useState(false);
  const { position, size } = pictureLayoutOf(item);
  return (
    <div className="space-y-1.5">
      <div role="group" aria-label={`ตำแหน่งรูปในใบ รายการที่ ${number}`} className="flex flex-wrap items-center gap-1.5">
        <span aria-hidden="true" className={`${HINT} mr-0.5`}>ตำแหน่งรูปในใบ</span>
        {PICTURE_POSITIONS.map((p) => (
          <button key={p.value} type="button" aria-pressed={p.value === position} onClick={() => onChoose({ imagePosition: p.value })}
            className={p.value === position ? CHIP_BUTTON_ON : CHIP_BUTTON}>
            {p.number} {p.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div role="group" aria-label={`ขนาดรูป รายการที่ ${number}`} className="flex flex-wrap items-center gap-1.5">
          <span aria-hidden="true" className={`${HINT} mr-0.5`}>ขนาดรูป</span>
          {PICTURE_SIZES.map((s) => (
            <button key={s.value} type="button" aria-pressed={s.value === size} onClick={() => onChoose({ imageSize: s.value })}
              className={s.value === size ? CHIP_BUTTON_ON : CHIP_BUTTON}>
              {s.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setGuide(true)} className={SMALL_ACCENT_TEXT_BUTTON}>
          ดูว่าแต่ละแบบเป็นยังไง
        </button>
      </div>
      {guide && (
        <PictureLayoutGuide
          current={position}
          onClose={() => setGuide(false)}
          onUse={(imagePosition) => {
            onChoose({ imagePosition });
            setGuide(false);
          }}
        />
      )}
    </div>
  );
}
