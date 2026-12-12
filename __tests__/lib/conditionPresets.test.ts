/**
 * The quotation builder's ready-made conditions (app/quotation/conditionPresets.ts):
 * what is remembered from a saved quotation, and which chips the conditions area
 * offers. Pure — the page owns localStorage.
 */
import { describe, it, expect } from "vitest";
import {
  CONDITION_HISTORY_KEY,
  MAX_REMEMBERED_CONDITIONS,
  PRESET_CONDITIONS,
  conditionHistoryKey,
  parseConditionHistory,
  presetChoices,
  rememberConditions,
  type Condition,
} from "@/app/quotation/conditionPresets";

const c = (label: string, value: string): Condition => ({ label, value });

const DEFAULTS = [
  c("เงื่อนไขชำระเงิน", "ชำระเงิน 100% ก่อนส่งมอบสินค้า"),
  c("กำหนดส่งมอบ", "30-45 วัน หลังยืนยันการสั่งซื้อ"),
  c("การรับประกัน", "รับประกันสินค้า 1 ปี"),
];

describe("rememberConditions", () => {
  it("puts the conditions just saved first (in their own order), then the older history", () => {
    const history = [c("เก่า 1", "ก"), c("เก่า 2", "ข")];
    const out = rememberConditions(history, [c("ใหม่ 1", "ค"), c("ใหม่ 2", "ง")]);
    expect(out).toEqual([c("ใหม่ 1", "ค"), c("ใหม่ 2", "ง"), c("เก่า 1", "ก"), c("เก่า 2", "ข")]);
  });

  it("skips a condition with no label or no value (blank means spaces only too)", () => {
    const out = rememberConditions([], [c("", "แค่ค่า"), c("แค่หัวข้อ", ""), c("   ", "x"), c("y", "  \n "), c("ครบ", "ครบ")]);
    expect(out).toEqual([c("ครบ", "ครบ")]);
  });

  it("stores what it keeps trimmed", () => {
    expect(rememberConditions([], [c("  หัวข้อ  ", "\n ค่า \t")])).toEqual([c("หัวข้อ", "ค่า")]);
  });

  it("keeps one copy of a label + value, the newest, so a repeat moves up to the front", () => {
    const history = [c("ก", "1"), c("ข", "2"), c("ค", "3")];
    expect(rememberConditions(history, [c("ข", "2")])).toEqual([c("ข", "2"), c("ก", "1"), c("ค", "3")]);
  });

  it("de-duplicates after trimming, and within the conditions being saved", () => {
    const out = rememberConditions([c("ก", "1")], [c(" ก ", " 1"), c("ข", "2"), c("ข", "2 ")]);
    expect(out).toEqual([c("ก", "1"), c("ข", "2")]);
  });

  it("same label with a different value is a different condition", () => {
    const out = rememberConditions([c("การรับประกัน", "1 ปี")], [c("การรับประกัน", "2 ปี")]);
    expect(out).toEqual([c("การรับประกัน", "2 ปี"), c("การรับประกัน", "1 ปี")]);
  });

  it("cuts to 12 by default, dropping the oldest", () => {
    const history = Array.from({ length: 12 }, (_, i) => c(`เก่า ${i}`, "v"));
    const out = rememberConditions(history, [c("ใหม่", "v")]);
    expect(MAX_REMEMBERED_CONDITIONS).toBe(12);
    expect(out).toHaveLength(12);
    expect(out[0]).toEqual(c("ใหม่", "v"));
    expect(out[11]).toEqual(c("เก่า 10", "v"));
    expect(out).not.toContainEqual(c("เก่า 11", "v"));
  });

  it("cuts to a given max", () => {
    const out = rememberConditions([c("ก", "1"), c("ข", "2")], [c("ค", "3"), c("ง", "4")], 3);
    expect(out).toEqual([c("ค", "3"), c("ง", "4"), c("ก", "1")]);
    expect(rememberConditions([c("ก", "1")], [c("ข", "2")], 0)).toEqual([]);
  });

  it("returns the history unchanged when there is nothing worth remembering", () => {
    const history = [c("ก", "1")];
    expect(rememberConditions(history, [c("", ""), c("x", "")])).toEqual(history);
    expect(rememberConditions(history, [])).toEqual(history);
  });

  it("never keeps a condition equal to one in `skip` (the defaults), so only what was written is kept", () => {
    const custom = c("ติดตั้ง", "ฟรี");
    expect(rememberConditions([], [...DEFAULTS, custom], 12, DEFAULTS)).toEqual([custom]);
    // Only the defaults: nothing to remember.
    expect(rememberConditions([], DEFAULTS, 12, DEFAULTS)).toEqual([]);
    expect(rememberConditions([custom], DEFAULTS, 12, DEFAULTS)).toEqual([custom]);
  });

  it("`skip` compares trimmed, and clears defaults an older history already holds", () => {
    const custom = c("ติดตั้ง", "ฟรี");
    const spaced = c(` ${DEFAULTS[0].label}`, `${DEFAULTS[0].value}\n`);
    expect(rememberConditions([], [spaced, custom], 12, DEFAULTS)).toEqual([custom]);
    expect(rememberConditions([DEFAULTS[1], custom], [], 12, DEFAULTS)).toEqual([custom]);
  });

  it("a default whose label or value was edited is no longer a default, so it is kept", () => {
    const edited = c(DEFAULTS[2].label, "รับประกันสินค้า 2 ปี");
    const renamed = c("รับประกัน", DEFAULTS[2].value);
    expect(rememberConditions([], [DEFAULTS[0], edited, renamed], 12, DEFAULTS)).toEqual([edited, renamed]);
  });

  it("`skip` does not count against `max`", () => {
    const out = rememberConditions([], [...DEFAULTS, c("ก", "1"), c("ข", "2")], 2, DEFAULTS);
    expect(out).toEqual([c("ก", "1"), c("ข", "2")]);
  });

  it("does not touch its inputs and drops extra keys (a saved condition carries an id)", () => {
    const history = [c("ก", "1")];
    const conds = [{ id: "abc", label: "ข", value: "2" }];
    const out = rememberConditions(history, conds);
    expect(out).toEqual([c("ข", "2"), c("ก", "1")]);
    expect(Object.keys(out[0]).sort()).toEqual(["label", "value"]);
    expect(history).toEqual([c("ก", "1")]);
    expect(conds).toEqual([{ id: "abc", label: "ข", value: "2" }]);
  });
});

describe("PRESET_CONDITIONS", () => {
  it("is the three ready-made texts the chips offer, in this order, label + value only", () => {
    expect(PRESET_CONDITIONS).toEqual(DEFAULTS);
    for (const p of PRESET_CONDITIONS) expect(Object.keys(p).sort()).toEqual(["label", "value"]);
  });

  it("is what presetChoices offers first on a quotation that has no conditions", () => {
    expect(presetChoices(PRESET_CONDITIONS, [], [])).toEqual(DEFAULTS);
  });
});

describe("presetChoices", () => {
  it("is the three defaults first, then the history", () => {
    const history = [c("ติดตั้ง", "ฟรีในกรุงเทพฯ"), c("ราคา", "ยืนราคา 15 วัน")];
    expect(presetChoices(DEFAULTS, history, [])).toEqual([...DEFAULTS, ...history]);
  });

  it("leaves out whatever is already among the current conditions (label + value)", () => {
    const history = [c("ติดตั้ง", "ฟรี"), c("ราคา", "ยืนราคา 15 วัน")];
    const current = [{ label: DEFAULTS[1].label, value: DEFAULTS[1].value }, c("ติดตั้ง", "ฟรี")];
    expect(presetChoices(DEFAULTS, history, current)).toEqual([DEFAULTS[0], DEFAULTS[2], c("ราคา", "ยืนราคา 15 วัน")]);
  });

  it("a current condition with the same label but another value does not hide the choice", () => {
    const out = presetChoices(DEFAULTS, [], [c(DEFAULTS[2].label, "รับประกัน 2 ปี")]);
    expect(out).toEqual(DEFAULTS);
  });

  it("compares trimmed, so a condition typed with stray spaces still counts as present", () => {
    const out = presetChoices(DEFAULTS, [], [c(`  ${DEFAULTS[0].label}`, `${DEFAULTS[0].value}  \n`)]);
    expect(out).toEqual([DEFAULTS[1], DEFAULTS[2]]);
  });

  it("lists a label + value once even when it is both a default and in the history", () => {
    const history = [c(DEFAULTS[0].label, DEFAULTS[0].value), c("ราคา", "x"), c("ราคา", "x")];
    expect(presetChoices(DEFAULTS, history, [])).toEqual([...DEFAULTS, c("ราคา", "x")]);
  });

  it("is empty when everything on offer is already on the quotation", () => {
    expect(presetChoices(DEFAULTS, [], DEFAULTS)).toEqual([]);
  });

  it("never offers a blank condition", () => {
    expect(presetChoices([], [c("", "x"), c("y", " "), c("ก", "1")], [])).toEqual([c("ก", "1")]);
  });
});

describe("parseConditionHistory", () => {
  it("reads a stored array of { label, value }", () => {
    expect(parseConditionHistory([c("ก", "1"), c("ข", "2")])).toEqual([c("ก", "1"), c("ข", "2")]);
  });

  it("anything that is not an array is an empty history", () => {
    for (const bad of [null, undefined, "x", 5, true, {}, { label: "ก", value: "1" }]) {
      expect(parseConditionHistory(bad)).toEqual([]);
    }
  });

  it("skips entries of the wrong shape and blank ones, keeping the rest", () => {
    const raw = [null, 3, "x", [], { label: "ก" }, { value: "1" }, { label: 1, value: 2 }, { label: " ", value: "x" }, c("ข", "2")];
    expect(parseConditionHistory(raw)).toEqual([c("ข", "2")]);
  });

  it("trims, drops duplicates and never returns more than 12", () => {
    const many = Array.from({ length: 30 }, (_, i) => c(`หัวข้อ ${i}`, "v"));
    const out = parseConditionHistory([c(" ก ", " 1 "), c("ก", "1"), ...many]);
    expect(out[0]).toEqual(c("ก", "1"));
    expect(out).toHaveLength(12);
  });
});

describe("conditionHistoryKey", () => {
  it("is per signed-in user, like the remembered salesperson", () => {
    expect(CONDITION_HISTORY_KEY).toBe("quotation-condition-history-v1");
    expect(conditionHistoryKey("u1")).toBe("quotation-condition-history-v1:u1");
    expect(conditionHistoryKey("u2")).not.toBe(conditionHistoryKey("u1"));
    expect(conditionHistoryKey("")).toBe("quotation-condition-history-v1");
  });
});
