import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildCalendarMonthGrid,
  formatDateHr,
  formatDateTimeHr,
  formatIsoMonthNumericHr,
  formatIsoMonthToHr,
  HR_MONTHS_FULL,
  HR_WEEKDAYS_SHORT,
  parseHrDateInput,
  parseHrDateTimeInput,
  parseHrMonthInput,
} from "./hr-date.ts";
import {
  formatDateHr as formatDateHrRules,
  formatDateTimeHr as formatDateTimeHrRules,
} from "./croatian-rules.ts";

describe("Hrvatski kalendari i formati datuma (hr-date)", () => {
  it("definira svih 12 hrvatskih naziva mjeseci i tjedan od ponedjeljka", () => {
    assert.equal(HR_MONTHS_FULL.length, 12);
    assert.equal(HR_MONTHS_FULL[0], "Siječanj");
    assert.equal(HR_MONTHS_FULL[10], "Studeni");
    assert.equal(HR_MONTHS_FULL[11], "Prosinac");

    assert.equal(HR_WEEKDAYS_SHORT.length, 7);
    assert.equal(HR_WEEKDAYS_SHORT[0], "Pon");
    assert.equal(HR_WEEKDAYS_SHORT[6], "Ned");
  });

  it("formatira datume i vremena u DD.MM.YYYY i DD.MM.YYYY HH:mm bez UTC pomaka", () => {
    assert.equal(formatDateHr("2026-11-14"), "14.11.2026");
    assert.equal(formatDateHr("2026-01-05"), "05.01.2026");
    assert.equal(formatDateHr(""), "—");

    assert.equal(formatDateTimeHr("2026-11-14T07:30"), "14.11.2026 07:30");
    assert.equal(formatDateTimeHr(""), "—");

    assert.equal(formatDateHrRules("2026-11-14"), "14.11.2026");
    assert.equal(
      formatDateTimeHrRules("2026-11-14T07:30"),
      "14.11.2026 07:30"
    );
    assert.equal(formatDateHrRules(""), "—");
    assert.equal(formatDateTimeHrRules(""), "—");
  });

  it("formatira mjesece u hrvatski naziv mjeseca i MM.YYYY", () => {
    assert.equal(formatIsoMonthToHr("2026-11"), "Studeni 2026");
    assert.equal(formatIsoMonthToHr("2026-12"), "Prosinac 2026");
    assert.equal(formatIsoMonthToHr(""), "");

    assert.equal(formatIsoMonthNumericHr("2026-11"), "11.2026");
    assert.equal(formatIsoMonthNumericHr("01/27"), "01.2027");
    assert.equal(formatIsoMonthNumericHr(""), "—");
  });

  it("parsira i validira hrvatske datume (uklj. prijestupne godine)", () => {
    assert.equal(parseHrDateInput("14.11.2026"), "2026-11-14");
    assert.equal(parseHrDateInput("4.11.2026."), "2026-11-04");
    assert.equal(parseHrDateInput("14. 11. 2026."), "2026-11-14");
    assert.equal(parseHrDateInput("29.02.2024"), "2024-02-29");
    assert.equal(parseHrDateInput("2026-11-14"), "2026-11-14");

    assert.equal(parseHrDateInput("29.02.2026"), null);
    assert.equal(parseHrDateInput("31.04.2026"), null);
    assert.equal(parseHrDateInput("99.13.2026"), null);
    assert.equal(parseHrDateInput(""), null);
  });

  it("parsira i validira hrvatski datum i 24h vrijeme", () => {
    assert.equal(parseHrDateTimeInput("14.11.2026 08:30"), "2026-11-14T08:30");
    assert.equal(parseHrDateTimeInput("4.11.2026. 8:05"), "2026-11-04T08:05");
    assert.equal(
      parseHrDateTimeInput("14.11.2026", "09:15"),
      "2026-11-14T09:15"
    );
    assert.equal(
      parseHrDateTimeInput("2026-11-14T17:45"),
      "2026-11-14T17:45"
    );

    assert.equal(parseHrDateTimeInput("14.11.2026 25:00"), null);
    assert.equal(parseHrDateTimeInput("31.02.2026 10:00"), null);
  });

  it("parsira hrvatske nazive mjeseci i MM.YYYY zapise", () => {
    assert.equal(parseHrMonthInput("Studeni 2026"), "2026-11");
    assert.equal(parseHrMonthInput("studeni 2026"), "2026-11");
    assert.equal(parseHrMonthInput("stu 2026"), "2026-11");
    assert.equal(parseHrMonthInput("ozujak 2026"), "2026-03");
    assert.equal(parseHrMonthInput("11.2026"), "2026-11");
    assert.equal(parseHrMonthInput("2026-11"), "2026-11");

    assert.equal(parseHrMonthInput("13.2026"), null);
    assert.equal(parseHrMonthInput("nepoznato 2026"), null);
  });

  it("gradi 6x7 mrežu kalendara od ponedjeljka za Studeni 2026", () => {
    const grid = buildCalendarMonthGrid(2026, 10);
    assert.equal(grid.length, 42);
    assert.equal(grid[0].iso, "2026-10-26");
    assert.equal(grid[0].inCurrentMonth, false);
    assert.equal(grid[6].iso, "2026-11-01");
    assert.equal(grid[6].inCurrentMonth, true);
    assert.equal(grid[35].iso, "2026-11-30");
    assert.equal(grid[35].inCurrentMonth, true);
    assert.equal(grid[36].iso, "2026-12-01");
    assert.equal(grid[36].inCurrentMonth, false);
  });
});
