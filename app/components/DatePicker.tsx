import React, { useState, useRef, useEffect } from 'react';
import ReactDatePicker from 'react-datepicker';
import type { ReactDatePickerCustomHeaderProps } from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';

interface DatePickerProps {
  selected?: Date | null;
  onChange: (date: Date | null) => void;
  className?: string;
  placeholderText?: string;
  isClearable?: boolean;
  /** Put on the text input, so a <label htmlFor> can name this field. */
  id?: string;
  /**
   * Optional, passed straight to react-datepicker: called when the calendar closes (a click on a day, Tab, Enter, Escape, a click outside).
   * react-datepicker calls `onChange` on EVERY typed prefix that parses (2026-12-1 is already a day), so a caller that must not act on
   * each keystroke keeps a draft in `onChange` and acts here.
   */
  onCalendarClose?: () => void;
}

const months = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
];

function CustomHeader({
  date,
  changeYear,
  changeMonth,
  decreaseMonth,
  increaseMonth,
  prevMonthButtonDisabled,
  nextMonthButtonDisabled,
  monthDate,
}: ReactDatePickerCustomHeaderProps & { monthDate?: Date }) {
  const targetDate = monthDate || date;
  const [showMonthDropdown, setShowMonthDropdown] = useState(false);
  const [showYearDropdown, setShowYearDropdown] = useState(false);
  
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 40 }, (_, i) => currentYear - 20 + i);

  const monthRef = useRef<HTMLDivElement>(null);
  const yearRef = useRef<HTMLDivElement>(null);
  const selectedYearRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (monthRef.current && !monthRef.current.contains(event.target as Node)) {
        setShowMonthDropdown(false);
      }
      if (yearRef.current && !yearRef.current.contains(event.target as Node)) {
        setShowYearDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Auto-scroll to selected year when dropdown opens
  useEffect(() => {
    if (showYearDropdown && selectedYearRef.current) {
      selectedYearRef.current.scrollIntoView({ block: 'center' });
    }
  }, [showYearDropdown]);

  return (
    <div className="flex items-center justify-between px-2 py-2 bg-white relative">
      <button
        type="button"
        onClick={(e) => { e.preventDefault(); decreaseMonth(); }}
        disabled={prevMonthButtonDisabled}
        className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600 disabled:opacity-50 transition-colors cursor-pointer"
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7" /></svg>
      </button>
      
      <div className="flex gap-1.5">
        <div className="relative" ref={monthRef}>
          <button
            type="button"
            onClick={() => { setShowMonthDropdown(!showMonthDropdown); setShowYearDropdown(false); }}
            className="px-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-sm font-semibold text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-1 min-w-[90px] justify-between"
          >
            <span>{months[targetDate.getMonth()]}</span>
            <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
          </button>
          {showMonthDropdown && (
            <div className="absolute top-full mt-1 left-0 w-32 bg-white border border-gray-100 rounded-xl shadow-xl z-50 max-h-64 overflow-y-auto py-1">
              {months.map((option, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={(e) => { e.preventDefault(); changeMonth(idx); setShowMonthDropdown(false); }}
                  className={`w-full text-left px-4 py-2 text-sm ${targetDate.getMonth() === idx ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-gray-700 hover:bg-gray-50 font-medium'}`}
                >
                  {option}
                </button>
              ))}
            </div>
          )}
        </div>
        
        <div className="relative" ref={yearRef}>
          <button
            type="button"
            onClick={() => { setShowYearDropdown(!showYearDropdown); setShowMonthDropdown(false); }}
            className="px-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-sm font-semibold text-gray-700 hover:bg-gray-100 transition-colors flex items-center gap-1"
          >
            <span>{targetDate.getFullYear()}</span>
            <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
          </button>
          {showYearDropdown && (
            <div className="absolute top-full mt-1 right-0 w-24 bg-white border border-gray-100 rounded-xl shadow-xl z-50 max-h-64 overflow-y-auto py-1 custom-scrollbar">
              {years.map((option) => (
                <button
                  key={option}
                  ref={targetDate.getFullYear() === option ? selectedYearRef : undefined}
                  type="button"
                  onClick={() => { changeYear(option); setShowYearDropdown(false); }}
                  className={`w-full text-left px-4 py-2 text-sm ${targetDate.getFullYear() === option ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-gray-700 hover:bg-gray-50 font-medium'}`}
                >
                  {option}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={(e) => { e.preventDefault(); increaseMonth(); }}
        disabled={nextMonthButtonDisabled}
        className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600 disabled:opacity-50 transition-colors cursor-pointer"
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7" /></svg>
      </button>
    </div>
  );
}

export default function DatePicker({ selected, onChange, className, placeholderText, isClearable, id, onCalendarClose }: DatePickerProps) {
  return (
    <ReactDatePicker
      id={id}
      selected={selected}
      onChange={onChange}
      onCalendarClose={onCalendarClose}
      dateFormat="yyyy-MM-dd"
      // text-gray-900 and the explicit placeholder colour are NOT decoration:
      // the input background is always light, but the text colour used to be
      // inherited. Dropped inside a dark container (the bulk-reschedule bar on
      // /crm/alerts is a dark bar with `text-white`) it inherited white-on-white and
      // the date became invisible while still being there. Pinning both means
      // this control can never be swallowed by whatever it is placed on.
      className={`w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all ${className || ""}`}
      placeholderText={placeholderText || "YYYY-MM-DD"}
      isClearable={isClearable}
      popperPlacement="bottom-start"
      portalId="root-portal"
      renderCustomHeader={(props) => <CustomHeader {...props} />}
    />
  );
}
