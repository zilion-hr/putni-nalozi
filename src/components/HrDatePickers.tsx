"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import {
  buildCalendarMonthGrid,
  formatCurrentMonthIsoLocal,
  formatIsoDateTimeToInputHr,
  formatIsoDateToInputHr,
  formatIsoMonthToHr,
  formatNowDateTimeIsoLocal,
  formatTodayIsoLocal,
  HR_MONTHS_FULL,
  HR_WEEKDAYS_SHORT,
  parseHrDateInput,
  parseHrDateTimeInput,
  parseHrMonthInput,
} from "@/lib/hr-date";

interface PopoverCoords {
  top: number;
  left: number;
  placement: "above" | "below";
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function computePopoverCoords(
  anchorEl: HTMLElement | null,
  popoverWidth: number,
  estimatedHeight: number
): PopoverCoords | null {
  if (!anchorEl || typeof window === "undefined") return null;
  const rect = anchorEl.getBoundingClientRect();
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - popoverWidth - 8));
  const spaceBelow = window.innerHeight - rect.bottom;

  if (spaceBelow >= estimatedHeight + 12) {
    return { top: rect.bottom + 6, left, placement: "below" };
  }
  if (rect.top >= estimatedHeight + 12) {
    return { top: rect.top - 6, left, placement: "above" };
  }
  return {
    top: Math.max(8, window.innerHeight - estimatedHeight - 8),
    left,
    placement: "below",
  };
}

function buildYearOptions(focusYear: number): number[] {
  const currentYear = new Date().getFullYear();
  const years = new Set<number>();
  for (let y = currentYear - 10; y <= currentYear + 10; y++) {
    years.add(y);
  }
  years.add(focusYear);
  return Array.from(years).sort((a, b) => a - b);
}

function useOutsideAndReposition(
  open: boolean,
  anchorRef: React.RefObject<HTMLDivElement | null>,
  popoverRef: React.RefObject<HTMLDivElement | null>,
  popoverWidth: number,
  estimatedHeight: number,
  onClose: () => void,
  onCoordsUpdate: (coords: PopoverCoords | null) => void
) {
  useEffect(() => {
    if (!open) return;

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (anchorRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      onClose();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    const handleReposition = () => {
      onCoordsUpdate(
        computePopoverCoords(anchorRef.current, popoverWidth, estimatedHeight)
      );
    };

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);

    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [
    open,
    anchorRef,
    popoverRef,
    popoverWidth,
    estimatedHeight,
    onClose,
    onCoordsUpdate,
  ]);
}

function extractInitialYearMonth(isoValue: string): {
  year: number;
  month0: number;
} {
  const match = /^(\d{4})-(\d{2})/.exec((isoValue || "").trim());
  if (match) {
    const year = Number(match[1]);
    const month0 = Number(match[2]) - 1;
    if (year >= 1900 && year <= 2100 && month0 >= 0 && month0 <= 11) {
      return { year, month0 };
    }
  }
  const now = new Date();
  return { year: now.getFullYear(), month0: now.getMonth() };
}

export interface HrDateInputProps {
  id?: string;
  value: string;
  onChange: (isoDate: string) => void;
  className?: string;
  wrapperClassName?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  allowClear?: boolean;
  ariaLabel?: string;
}

export function HrDateInput({
  id,
  value,
  onChange,
  className = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900",
  wrapperClassName = "relative w-full",
  placeholder = "DD.MM.GGGG",
  required = false,
  disabled = false,
  allowClear = false,
  ariaLabel,
}: HrDateInputProps) {
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [viewYear, setViewYear] = useState(() => extractInitialYearMonth(value).year);
  const [viewMonth0, setViewMonth0] = useState(
    () => extractInitialYearMonth(value).month0
  );

  const formattedValue = formatIsoDateToInputHr(value);
  const displayValue = isEditing ? draft : formattedValue;
  const todayIso = formatTodayIsoLocal();

  const closePopover = useCallback(() => {
    setOpen(false);
  }, []);

  useOutsideAndReposition(
    open,
    anchorRef,
    popoverRef,
    288,
    336,
    closePopover,
    setCoords
  );

  const openPopover = () => {
    if (disabled) return;
    const init = extractInitialYearMonth(value);
    setViewYear(init.year);
    setViewMonth0(init.month0);
    setCoords(computePopoverCoords(anchorRef.current, 288, 336));
    setOpen(true);
  };

  const togglePopover = () => {
    if (open) {
      setOpen(false);
    } else {
      openPopover();
    }
  };

  const gridCells = useMemo(
    () => buildCalendarMonthGrid(viewYear, viewMonth0),
    [viewYear, viewMonth0]
  );

  const yearOptions = useMemo(() => buildYearOptions(viewYear), [viewYear]);

  const shiftMonth = (delta: number) => {
    const shifted = new Date(viewYear, viewMonth0 + delta, 1);
    setViewYear(shifted.getFullYear());
    setViewMonth0(shifted.getMonth());
  };

  const handleSelectDay = (iso: string) => {
    setIsEditing(false);
    onChange(iso);
    setOpen(false);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setDraft(next);
    if (next.trim() === "") {
      if (allowClear || !required) {
        onChange("");
      }
      return;
    }
    const parsed = parseHrDateInput(next);
    if (parsed) {
      onChange(parsed);
      const ym = extractInitialYearMonth(parsed);
      setViewYear(ym.year);
      setViewMonth0(ym.month0);
    }
  };

  const commitDraft = () => {
    const trimmed = draft.trim();
    if (trimmed === "") {
      if (allowClear || !required) {
        onChange("");
      }
    } else {
      const parsed = parseHrDateInput(trimmed);
      if (parsed) {
        onChange(parsed);
      }
    }
    setIsEditing(false);
  };

  return (
    <div ref={anchorRef} className={wrapperClassName}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        value={displayValue}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        onFocus={() => {
          setIsEditing(true);
          setDraft(formattedValue);
        }}
        onChange={handleInputChange}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            if (open) e.preventDefault();
            commitDraft();
            setOpen(false);
          } else if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            openPopover();
          } else if (e.key === "Escape") {
            setIsEditing(false);
            setOpen(false);
          }
        }}
        className={`${className} pr-9`}
      />

      <button
        type="button"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={togglePopover}
        aria-label="Otvori hrvatski kalendar"
        title="Odaberi datum"
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:pointer-events-none disabled:opacity-50 transition"
      >
        <Calendar className="w-4 h-4" />
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: 288,
              transform:
                coords.placement === "above" ? "translateY(-100%)" : undefined,
            }}
            className="z-[9999] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl text-slate-900 select-none"
          >
            {/* Header: Month + Year Navigation */}
            <div className="flex items-center justify-between gap-1.5 mb-2.5">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Prethodni mjesec"
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1 flex-1 min-w-0">
                <select
                  aria-label="Mjesec"
                  value={viewMonth0}
                  onChange={(e) => setViewMonth0(Number(e.target.value))}
                  className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                >
                  {HR_MONTHS_FULL.map((name, idx) => (
                    <option key={name} value={idx}>
                      {name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Godina"
                  value={viewYear}
                  onChange={(e) => setViewYear(Number(e.target.value))}
                  className="w-[68px] rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs font-semibold text-slate-800 font-mono focus:border-blue-500 focus:outline-none"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Sljedeći mjesec"
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Weekdays (Monday-first) */}
            <div className="grid grid-cols-7 gap-1 mb-1">
              {HR_WEEKDAYS_SHORT.map((dayName, idx) => (
                <div
                  key={dayName}
                  className={`text-center text-[10px] font-bold uppercase tracking-wider py-1 ${
                    idx >= 5 ? "text-rose-500/80" : "text-slate-400"
                  }`}
                >
                  {dayName}
                </div>
              ))}
            </div>

            {/* 6x7 Day Grid */}
            <div className="grid grid-cols-7 gap-1">
              {gridCells.map((cell) => {
                const isSelected = value === cell.iso;
                const isToday = todayIso === cell.iso;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => handleSelectDay(cell.iso)}
                    className={`h-8 rounded-lg text-xs font-medium transition flex items-center justify-center ${
                      isSelected
                        ? "bg-slate-900 text-white font-bold shadow-xs"
                        : isToday
                        ? "bg-blue-50 text-blue-700 border border-blue-300 font-bold hover:bg-blue-100"
                        : cell.inCurrentMonth
                        ? "text-slate-800 hover:bg-slate-100"
                        : "text-slate-300 hover:bg-slate-50 hover:text-slate-500"
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* Footer */}
            <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setViewYear(now.getFullYear());
                  setViewMonth0(now.getMonth());
                  handleSelectDay(todayIso);
                }}
                className="rounded-lg bg-blue-50 hover:bg-blue-100 px-2.5 py-1 text-[11px] font-semibold text-blue-700 transition"
              >
                Danas
              </button>

              <div className="flex items-center gap-1.5">
                {allowClear && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditing(false);
                      onChange("");
                      setOpen(false);
                    }}
                    className="rounded-lg border border-slate-200 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition"
                  >
                    Očisti
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg border border-slate-200 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition"
                >
                  Zatvori
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export interface HrDateTimeInputProps {
  id?: string;
  value: string;
  onChange: (isoDateTime: string) => void;
  className?: string;
  wrapperClassName?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}

const QUICK_TIMES = ["07:00", "08:00", "12:00", "16:00", "18:00", "20:00"] as const;

export function HrDateTimeInput({
  id,
  value,
  onChange,
  className = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900",
  wrapperClassName = "relative w-full",
  placeholder = "DD.MM.GGGG SS:MM",
  required = false,
  disabled = false,
  ariaLabel,
}: HrDateTimeInputProps) {
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [viewYear, setViewYear] = useState(() => extractInitialYearMonth(value).year);
  const [viewMonth0, setViewMonth0] = useState(
    () => extractInitialYearMonth(value).month0
  );

  const formattedValue = formatIsoDateTimeToInputHr(value);
  const displayValue = isEditing ? draft : formattedValue;
  const todayIso = formatTodayIsoLocal();

  const { activeDateIso, hourNum, minNum } = useMemo(() => {
    const raw = (value || "").trim();
    const dtMatch = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(raw);
    if (dtMatch) {
      return {
        activeDateIso: dtMatch[1],
        hourNum: Math.min(23, Math.max(0, Number(dtMatch[2]))),
        minNum: Math.min(59, Math.max(0, Number(dtMatch[3]))),
      };
    }
    const dMatch = /^(\d{4}-\d{2}-\d{2})$/.exec(raw);
    return {
      activeDateIso: dMatch ? dMatch[1] : "",
      hourNum: 8,
      minNum: 0,
    };
  }, [value]);

  const currentTimeStr = `${pad2(hourNum)}:${pad2(minNum)}`;

  const closePopover = useCallback(() => {
    setOpen(false);
  }, []);

  useOutsideAndReposition(
    open,
    anchorRef,
    popoverRef,
    300,
    430,
    closePopover,
    setCoords
  );

  const openPopover = () => {
    if (disabled) return;
    const init = extractInitialYearMonth(value);
    setViewYear(init.year);
    setViewMonth0(init.month0);
    setCoords(computePopoverCoords(anchorRef.current, 300, 430));
    setOpen(true);
  };

  const togglePopover = () => {
    if (open) {
      setOpen(false);
    } else {
      openPopover();
    }
  };

  const gridCells = useMemo(
    () => buildCalendarMonthGrid(viewYear, viewMonth0),
    [viewYear, viewMonth0]
  );

  const yearOptions = useMemo(() => buildYearOptions(viewYear), [viewYear]);

  const shiftMonth = (delta: number) => {
    const shifted = new Date(viewYear, viewMonth0 + delta, 1);
    setViewYear(shifted.getFullYear());
    setViewMonth0(shifted.getMonth());
  };

  const handleSelectDay = (isoDate: string) => {
    setIsEditing(false);
    onChange(`${isoDate}T${currentTimeStr}`);
    const ym = extractInitialYearMonth(isoDate);
    setViewYear(ym.year);
    setViewMonth0(ym.month0);
  };

  const handleTimeChange = (nextHour: number, nextMinute: number) => {
    setIsEditing(false);
    const targetDate = activeDateIso || todayIso;
    onChange(`${targetDate}T${pad2(nextHour)}:${pad2(nextMinute)}`);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setDraft(next);
    if (next.trim() === "") {
      if (!required) onChange("");
      return;
    }
    if (/\d{1,2}:\d{2}/.test(next)) {
      const parsed = parseHrDateTimeInput(next, currentTimeStr);
      if (parsed) {
        onChange(parsed);
        const ym = extractInitialYearMonth(parsed);
        setViewYear(ym.year);
        setViewMonth0(ym.month0);
      }
    }
  };

  const commitDraft = () => {
    const trimmed = draft.trim();
    if (trimmed === "") {
      if (!required) onChange("");
    } else {
      const parsed = parseHrDateTimeInput(trimmed, currentTimeStr);
      if (parsed) {
        onChange(parsed);
      }
    }
    setIsEditing(false);
  };

  return (
    <div ref={anchorRef} className={wrapperClassName}>
      <input
        id={id}
        type="text"
        value={displayValue}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        onFocus={() => {
          setIsEditing(true);
          setDraft(formattedValue);
        }}
        onChange={handleInputChange}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            if (open) e.preventDefault();
            commitDraft();
            setOpen(false);
          } else if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            openPopover();
          } else if (e.key === "Escape") {
            setIsEditing(false);
            setOpen(false);
          }
        }}
        className={`${className} pr-9`}
      />

      <button
        type="button"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={togglePopover}
        aria-label="Otvori hrvatski kalendar i odabir vremena"
        title="Odaberi datum i vrijeme"
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:pointer-events-none disabled:opacity-50 transition"
      >
        <Calendar className="w-4 h-4" />
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: 300,
              transform:
                coords.placement === "above" ? "translateY(-100%)" : undefined,
            }}
            className="z-[9999] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl text-slate-900 select-none"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-1.5 mb-2.5">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                aria-label="Prethodni mjesec"
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1 flex-1 min-w-0">
                <select
                  aria-label="Mjesec"
                  value={viewMonth0}
                  onChange={(e) => setViewMonth0(Number(e.target.value))}
                  className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                >
                  {HR_MONTHS_FULL.map((name, idx) => (
                    <option key={name} value={idx}>
                      {name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Godina"
                  value={viewYear}
                  onChange={(e) => setViewYear(Number(e.target.value))}
                  className="w-[68px] rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs font-semibold text-slate-800 font-mono focus:border-blue-500 focus:outline-none"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => shiftMonth(1)}
                aria-label="Sljedeći mjesec"
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Weekdays */}
            <div className="grid grid-cols-7 gap-1 mb-1">
              {HR_WEEKDAYS_SHORT.map((dayName, idx) => (
                <div
                  key={dayName}
                  className={`text-center text-[10px] font-bold uppercase tracking-wider py-1 ${
                    idx >= 5 ? "text-rose-500/80" : "text-slate-400"
                  }`}
                >
                  {dayName}
                </div>
              ))}
            </div>

            {/* Days */}
            <div className="grid grid-cols-7 gap-1">
              {gridCells.map((cell) => {
                const isSelected = activeDateIso === cell.iso;
                const isToday = todayIso === cell.iso;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => handleSelectDay(cell.iso)}
                    className={`h-8 rounded-lg text-xs font-medium transition flex items-center justify-center ${
                      isSelected
                        ? "bg-slate-900 text-white font-bold shadow-xs"
                        : isToday
                        ? "bg-blue-50 text-blue-700 border border-blue-300 font-bold hover:bg-blue-100"
                        : cell.inCurrentMonth
                        ? "text-slate-800 hover:bg-slate-100"
                        : "text-slate-300 hover:bg-slate-50 hover:text-slate-500"
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* 24h Time Bar */}
            <div className="mt-3 pt-2.5 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  Vrijeme (24h)
                </span>
                <div className="flex items-center gap-1">
                  <select
                    aria-label="Sat"
                    value={hourNum}
                    onChange={(e) =>
                      handleTimeChange(Number(e.target.value), minNum)
                    }
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-mono font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {pad2(h)}
                      </option>
                    ))}
                  </select>
                  <span className="text-xs font-bold text-slate-400">:</span>
                  <select
                    aria-label="Minute"
                    value={minNum}
                    onChange={(e) =>
                      handleTimeChange(hourNum, Number(e.target.value))
                    }
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-mono font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                  >
                    {Array.from({ length: 60 }, (_, m) => (
                      <option key={m} value={m}>
                        {pad2(m)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-1">
                {QUICK_TIMES.map((qt) => {
                  const active = currentTimeStr === qt;
                  return (
                    <button
                      key={qt}
                      type="button"
                      onClick={() => {
                        const [qh, qm] = qt.split(":").map(Number);
                        handleTimeChange(qh, qm);
                      }}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-mono font-medium transition border ${
                        active
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {qt}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Footer */}
            <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setIsEditing(false);
                  setViewYear(now.getFullYear());
                  setViewMonth0(now.getMonth());
                  onChange(formatNowDateTimeIsoLocal(now));
                }}
                className="rounded-lg bg-blue-50 hover:bg-blue-100 px-2.5 py-1 text-[11px] font-semibold text-blue-700 transition"
              >
                Sada
              </button>

              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg bg-slate-900 hover:bg-slate-800 px-3 py-1 text-[11px] font-semibold text-white transition"
              >
                Potvrdi
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

export interface HrMonthInputProps {
  id?: string;
  value: string;
  onChange: (isoMonth: string) => void;
  className?: string;
  wrapperClassName?: string;
  placeholder?: string;
  allowClear?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}

export function HrMonthInput({
  id,
  value,
  onChange,
  className = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900",
  wrapperClassName = "relative w-full",
  placeholder = "Odaberite mjesec...",
  allowClear = true,
  disabled = false,
  ariaLabel,
}: HrMonthInputProps) {
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [viewYear, setViewYear] = useState(() => extractInitialYearMonth(value).year);

  const formattedValue = formatIsoMonthToHr(value);
  const displayValue = isEditing ? draft : formattedValue;
  const currentMonthIso = formatCurrentMonthIsoLocal();

  const closePopover = useCallback(() => {
    setOpen(false);
  }, []);

  useOutsideAndReposition(
    open,
    anchorRef,
    popoverRef,
    276,
    260,
    closePopover,
    setCoords
  );

  const openPopover = () => {
    if (disabled) return;
    const init = extractInitialYearMonth(value);
    setViewYear(init.year);
    setCoords(computePopoverCoords(anchorRef.current, 276, 260));
    setOpen(true);
  };

  const togglePopover = () => {
    if (open) {
      setOpen(false);
    } else {
      openPopover();
    }
  };

  const yearOptions = useMemo(() => buildYearOptions(viewYear), [viewYear]);

  const handleSelectMonth = (monthIndex0: number) => {
    setIsEditing(false);
    onChange(`${viewYear}-${pad2(monthIndex0 + 1)}`);
    setOpen(false);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    setDraft(next);
    if (next.trim() === "") {
      if (allowClear) onChange("");
      return;
    }
    const parsed = parseHrMonthInput(next);
    if (parsed) {
      onChange(parsed);
      setViewYear(extractInitialYearMonth(parsed).year);
    }
  };

  const commitDraft = () => {
    const trimmed = draft.trim();
    if (trimmed === "") {
      if (allowClear) onChange("");
    } else {
      const parsed = parseHrMonthInput(trimmed);
      if (parsed) {
        onChange(parsed);
      }
    }
    setIsEditing(false);
  };

  return (
    <div ref={anchorRef} className={wrapperClassName}>
      <input
        id={id}
        type="text"
        spellCheck={false}
        value={displayValue}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={ariaLabel}
        onClick={() => {
          if (!disabled && !open) {
            openPopover();
          }
        }}
        onFocus={() => {
          setIsEditing(true);
          setDraft(formattedValue);
        }}
        onChange={handleInputChange}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            if (open) e.preventDefault();
            commitDraft();
            setOpen(false);
          } else if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            openPopover();
          } else if (e.key === "Escape") {
            setIsEditing(false);
            setOpen(false);
          }
        }}
        className={`${className} pr-9`}
      />

      <button
        type="button"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={togglePopover}
        aria-label="Odaberi hrvatski mjesec i godinu"
        title="Odaberi mjesec"
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:pointer-events-none disabled:opacity-50 transition"
      >
        <Calendar className="w-4 h-4" />
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: 276,
              transform:
                coords.placement === "above" ? "translateY(-100%)" : undefined,
            }}
            className="z-[9999] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl text-slate-900 select-none"
          >
            {/* Year Header */}
            <div className="flex items-center justify-between gap-2 mb-3">
              <button
                type="button"
                onClick={() => setViewYear((y) => y - 1)}
                aria-label="Prethodna godina"
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <select
                aria-label="Godina"
                value={viewYear}
                onChange={(e) => setViewYear(Number(e.target.value))}
                className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-bold font-mono text-slate-800 text-center focus:border-blue-500 focus:outline-none"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setViewYear((y) => y + 1)}
                aria-label="Sljedeća godina"
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* 3x4 Croatian Months Grid */}
            <div className="grid grid-cols-3 gap-1.5">
              {HR_MONTHS_FULL.map((name, idx) => {
                const ym = `${viewYear}-${pad2(idx + 1)}`;
                const isSelected = value === ym;
                const isCurrent = currentMonthIso === ym;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => handleSelectMonth(idx)}
                    className={`rounded-lg px-2 py-2 text-xs font-medium transition ${
                      isSelected
                        ? "bg-slate-900 text-white font-semibold shadow-xs"
                        : isCurrent
                        ? "bg-blue-50 text-blue-700 border border-blue-300 font-semibold hover:bg-blue-100"
                        : "text-slate-700 bg-slate-50/70 hover:bg-slate-100"
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>

            {/* Footer */}
            <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  onChange(currentMonthIso);
                  setOpen(false);
                }}
                className="rounded-lg bg-blue-50 hover:bg-blue-100 px-2.5 py-1 text-[11px] font-semibold text-blue-700 transition"
              >
                Ovaj mjesec
              </button>

              <div className="flex items-center gap-1.5">
                {allowClear && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditing(false);
                      onChange("");
                      setOpen(false);
                    }}
                    className="rounded-lg border border-slate-200 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition"
                  >
                    Očisti
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg border border-slate-200 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition"
                >
                  Zatvori
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
