"use client";

import SearchableDropdown, { type SearchableDropdownOption } from "../components/SearchableDropdown";
import { FILTER_ALL } from "./listHelpers";

// The two filters beside the search box of the customers tab and of the
// companies tab: เซลล์ผู้ดูแล and จังหวัด. One piece for both tabs, so they
// cannot drift apart — each tab keeps its own choices and its own state.

/** From this many salespeople on, the เซลล์ผู้ดูแล list gets a search box; a handful need none. */
const SEARCH_FROM = 8;

/** One dropdown in its box. The box is `relative z-[5]` so the closed button stays above the cards below it,
 *  and a ring marks a filter that is ON: the closed button then shows only a name, and a name alone does
 *  not say it is a filter. */
function FilterDropdown({
  label,
  options,
  value,
  onChange,
  searchable,
  widthClass,
}: {
  /** What a screen reader hears for the group ("กรองตามจังหวัด"). */
  label: string;
  options: SearchableDropdownOption[];
  value: string;
  onChange: (value: string) => void;
  searchable: boolean;
  widthClass: string;
}) {
  const on = value !== FILTER_ALL;
  return (
    <div
      role="group"
      aria-label={label}
      className={`relative z-[5] w-full sm:shrink-0 ${widthClass} rounded-lg ${on ? "ring-2 ring-orange-300" : ""}`}
    >
      <SearchableDropdown
        options={options}
        value={value}
        onChange={onChange}
        searchable={searchable}
        buttonClassName="h-full min-h-[46px] border-gray-200 bg-white"
      />
    </div>
  );
}

/**
 * The two dropdowns, as items of the search row (a flex-wrap row): full width
 * on a phone, fixed widths from 640 px, so the row wraps rather than squeezing
 * the search box or pushing the page wider. The province list is searchable
 * (77 provinces); the salespeople's only when there are many of them.
 */
export function CaretakerProvinceFilters({
  caretakerOptions,
  provinceOptions,
  salespersonId,
  province,
  onSalespersonChange,
  onProvinceChange,
}: {
  caretakerOptions: SearchableDropdownOption[];
  provinceOptions: SearchableDropdownOption[];
  salespersonId: string;
  province: string;
  onSalespersonChange: (value: string) => void;
  onProvinceChange: (value: string) => void;
}) {
  return (
    <>
      <FilterDropdown
        label="กรองตามผู้ดูแลบริษัท"
        options={caretakerOptions}
        value={salespersonId}
        onChange={onSalespersonChange}
        // Two fixed choices besides the people.
        searchable={caretakerOptions.length - 2 > SEARCH_FROM}
        widthClass="sm:w-52"
      />
      <FilterDropdown
        label="กรองตามจังหวัด"
        options={provinceOptions}
        value={province}
        onChange={onProvinceChange}
        searchable
        widthClass="sm:w-48"
      />
    </>
  );
}
