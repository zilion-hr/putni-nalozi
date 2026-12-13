export const HR_MONTHS_FULL = [
  "Siječanj",
  "Veljača",
  "Ožujak",
  "Travanj",
  "Svibanj",
  "Lipanj",
  "Srpanj",
  "Kolovoz",
  "Rujan",
  "Listopad",
  "Studeni",
  "Prosinac",
] as const;

export const HR_MONTHS_SHORT = [
  "sij",
  "velj",
  "ožu",
  "tra",
  "svi",
  "lip",
  "srp",
  "kol",
  "ruj",
  "lis",
  "stu",
  "pro",
] as const;

export const HR_WEEKDAYS_SHORT = [
  "Pon",
  "Uto",
  "Sri",
  "Čet",
  "Pet",
  "Sub",
  "Ned",
] as const;

export interface CalendarDayCell {
  iso: string;
  day: number;
  year: number;
  month: number;
  inCurrentMonth: boolean;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function normalizeAsciiHr(text: string): string {
  return text
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

const NORMALIZED_MONTHS_FULL = HR_MONTHS_FULL.map(normalizeAsciiHr);
const NORMALIZED_MONTHS_SHORT = HR_MONTHS_SHORT.map(normalizeAsciiHr);

export function isValidYmd(year: number, month: number, day: number): boolean {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    return false;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(year, month - 1, day);
  return (
    d.getFullYear() === year &&
    d.getMonth() === month - 1 &&
    d.getDate() === day
  );
}

export function formatTodayIsoLocal(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function formatCurrentMonthIsoLocal(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
}

export function formatNowDateTimeIsoLocal(now: Date = new Date()): string {
  return `${formatTodayIsoLocal(now)}T${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
}

export function formatDateHr(isoDate: string): string {
  if (!isoDate || !isoDate.trim()) return "—";
  const raw = isoDate.trim();
  const localMatch =
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw);
  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]);
    const day = Number(localMatch[3]);
    if (isValidYmd(year, month, day)) {
      return `${pad2(day)}.${pad2(month)}.${year}`;
    }
  }

  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return isoDate;
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export function formatDateTimeHr(isoDateTime: string): string {
  if (!isoDateTime || !isoDateTime.trim()) return "—";
  const raw = isoDateTime.trim();

  const localDtMatch =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
  if (localDtMatch) {
    const year = Number(localDtMatch[1]);
    const month = Number(localDtMatch[2]);
    const day = Number(localDtMatch[3]);
    const hour = Number(localDtMatch[4]);
    const minute = Number(localDtMatch[5]);
    if (
      isValidYmd(year, month, day) &&
      hour >= 0 &&
      hour <= 23 &&
      minute >= 0 &&
      minute <= 59
    ) {
      return `${pad2(day)}.${pad2(month)}.${year} ${pad2(hour)}:${pad2(minute)}`;
    }
  }

  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    if (isValidYmd(year, month, day)) {
      return `${pad2(day)}.${pad2(month)}.${year}`;
    }
  }

  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return isoDateTime;
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatIsoDateToInputHr(isoDate: string): string {
  if (!isoDate || !isoDate.trim()) return "";
  const formatted = formatDateHr(isoDate);
  return formatted === "—" ? "" : formatted;
}

export function formatIsoDateTimeToInputHr(isoDateTime: string): string {
  if (!isoDateTime || !isoDateTime.trim()) return "";
  const formatted = formatDateTimeHr(isoDateTime);
  return formatted === "—" ? "" : formatted;
}

export function formatIsoMonthToHr(isoMonth: string): string {
  if (!isoMonth || !isoMonth.trim()) return "";
  const raw = isoMonth.trim();
  const match = /^(\d{4})-(\d{2})$/.exec(raw);
  if (!match) return isoMonth;
  const monthIdx = Number(match[2]) - 1;
  const name = HR_MONTHS_FULL[monthIdx];
  if (!name) return isoMonth;
  return `${name} ${match[1]}`;
}

export function formatIsoMonthNumericHr(isoMonth: string): string {
  if (!isoMonth || !isoMonth.trim()) return "—";
  const raw = isoMonth.trim();
  const ymMatch = /^(\d{4})-(\d{2})$/.exec(raw);
  if (ymMatch) {
    const month = Number(ymMatch[2]);
    if (month >= 1 && month <= 12) {
      return `${pad2(month)}.${ymMatch[1]}`;
    }
  }
  const slashMatch = /^(\d{1,2})\s*[./-]\s*(\d{2}|\d{4})$/.exec(raw);
  if (slashMatch) {
    const month = Number(slashMatch[1]);
    const year =
      slashMatch[2].length === 2 ? `20${slashMatch[2]}` : slashMatch[2];
    if (month >= 1 && month <= 12) {
      return `${pad2(month)}.${year}`;
    }
  }
  return isoMonth;
}

export function parseHrDateInput(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (!isValidYmd(year, month, day)) return null;
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }

  const hrMatch =
    /^(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{4})\.?$/.exec(raw);
  if (hrMatch) {
    const day = Number(hrMatch[1]);
    const month = Number(hrMatch[2]);
    const year = Number(hrMatch[3]);
    if (!isValidYmd(year, month, day)) return null;
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }

  return null;
}

export function parseHrDateTimeInput(
  input: string,
  fallbackTime = "08:00"
): string | null {
  const raw = input.trim();
  if (!raw) return null;

  const isoDtMatch =
    /^(\d{4})-(\d{1,2})-(\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(
      raw
    );
  if (isoDtMatch) {
    const year = Number(isoDtMatch[1]);
    const month = Number(isoDtMatch[2]);
    const day = Number(isoDtMatch[3]);
    const hour = Number(isoDtMatch[4]);
    const minute = Number(isoDtMatch[5]);
    if (
      !isValidYmd(year, month, day) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59
    ) {
      return null;
    }
    return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}`;
  }

  const hrDtMatch =
    /^(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{4})\.?[\s,]+(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(
      raw
    );
  if (hrDtMatch) {
    const day = Number(hrDtMatch[1]);
    const month = Number(hrDtMatch[2]);
    const year = Number(hrDtMatch[3]);
    const hour = Number(hrDtMatch[4]);
    const minute = Number(hrDtMatch[5]);
    if (
      !isValidYmd(year, month, day) ||
      hour < 0 ||
      hour > 23 ||
      minute < 0 ||
      minute > 59
    ) {
      return null;
    }
    return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}`;
  }

  const dateOnly = parseHrDateInput(raw);
  if (dateOnly) {
    const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(fallbackTime.trim());
    if (!timeMatch) return `${dateOnly}T08:00`;
    const hour = Number(timeMatch[1]);
    const minute = Number(timeMatch[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
      return `${dateOnly}T08:00`;
    }
    return `${dateOnly}T${pad2(hour)}:${pad2(minute)}`;
  }

  return null;
}

export function parseHrMonthInput(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;

  const isoMatch = /^(\d{4})-(\d{1,2})$/.exec(raw);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    if (year < 1900 || year > 2100 || month < 1 || month > 12) return null;
    return `${year}-${pad2(month)}`;
  }

  const numMatch = /^(\d{1,2})\s*[./-]\s*(\d{4})\.?$/.exec(raw);
  if (numMatch) {
    const month = Number(numMatch[1]);
    const year = Number(numMatch[2]);
    if (year < 1900 || year > 2100 || month < 1 || month > 12) return null;
    return `${year}-${pad2(month)}`;
  }

  const normalized = normalizeAsciiHr(raw);
  const nameMatch = /^([a-z]+)\.?\s+(\d{4})$/.exec(normalized);
  if (nameMatch) {
    const token = nameMatch[1];
    const year = Number(nameMatch[2]);
    if (year < 1900 || year > 2100) return null;

    let idx = NORMALIZED_MONTHS_FULL.indexOf(token);
    if (idx === -1) {
      idx = NORMALIZED_MONTHS_SHORT.indexOf(token);
    }
    if (idx === -1 && token.length >= 3) {
      const prefixMatches = NORMALIZED_MONTHS_FULL.reduce<number[]>(
        (acc, name, i) => {
          if (name.startsWith(token)) acc.push(i);
          return acc;
        },
        []
      );
      if (prefixMatches.length === 1) {
        idx = prefixMatches[0];
      }
    }
    if (idx !== -1) {
      return `${year}-${pad2(idx + 1)}`;
    }
  }

  return null;
}

export function buildCalendarMonthGrid(
  year: number,
  monthIndex0: number
): CalendarDayCell[] {
  const firstOfMonth = new Date(year, monthIndex0, 1);
  const mondayFirstOffset = (firstOfMonth.getDay() + 6) % 7;
  const cells: CalendarDayCell[] = [];

  for (let i = 0; i < 42; i++) {
    const cellDate = new Date(year, monthIndex0, 1 - mondayFirstOffset + i);
    const cellYear = cellDate.getFullYear();
    const cellMonthIndex0 = cellDate.getMonth();
    const cellMonth = cellMonthIndex0 + 1;
    const cellDay = cellDate.getDate();

    cells.push({
      iso: `${cellYear}-${pad2(cellMonth)}-${pad2(cellDay)}`,
      day: cellDay,
      year: cellYear,
      month: cellMonth,
      inCurrentMonth: cellYear === year && cellMonthIndex0 === monthIndex0,
    });
  }

  return cells;
}
