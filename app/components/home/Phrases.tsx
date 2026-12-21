// A text cut into PHRASES, so a narrow screen breaks a line between phrases and
// never in the middle of one. Thai is written without spaces and a browser breaks
// it wherever its word list allows, which can split a phrase that belongs together
// ("ไม่แน่ใจว่าต้อง / ใช้เครื่องไหน", "หลัง / การขาย"). The text says where a break
// may be: at a plain space, and at the zero-width space (the escape \u200b in the
// source — never the invisible character itself).
//
// Each phrase is an inline-block span. An inline-block moves to the next line as a
// whole when it does not fit, but still wraps inside itself when it is longer than
// the line. A no-wrap span would run off a 360px screen: the Chinese texts have no
// space at all, so a whole Chinese sentence is ONE phrase. Between two phrases
// goes a plain space where the text had a space, and a <wbr /> where it had only
// the zero-width space — so the zero-width character itself never reaches the page
// (a screen reader and a copy-and-paste see the words as they were). Where a space
// and a mark meet, or two of either follow each other, the gap is ONE (the space
// wins), and a mark or a space at the very start or end is dropped.
//
// The parent keeps its own text-balance / text-pretty. No hook, so it works in a
// Server or a Client Component alike.

import { Fragment } from "react";

export default function Phrases({ text }: { text: string }) {
  // Odd entries are the runs of spaces and marks, even entries the phrases between.
  const parts = text.split(/([ \u200b]+)/);
  const phrases: { text: string; gap: string }[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    if (parts[i] === "") continue; // only at the very start or end
    phrases.push({ text: parts[i], gap: i > 0 ? parts[i - 1] : "" });
  }

  return (
    <>
      {phrases.map((phrase, index) => (
        <Fragment key={index}>
          {index > 0 && (phrase.gap.includes(" ") ? " " : <wbr />)}
          <span className="inline-block">{phrase.text}</span>
        </Fragment>
      ))}
    </>
  );
}
