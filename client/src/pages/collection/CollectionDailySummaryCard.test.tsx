import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createDocument } from "domino";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OperationalMetric, OperationalSummaryStrip } from "@/components/layout/OperationalPage";
import type { CollectionDailyOverviewResponse } from "@/lib/api";
import { CollectionDailySummaryCard } from "@/pages/collection/CollectionDailySummaryCard";
import { CollectionDailyCalendarCard } from "@/pages/collection/CollectionDailyCalendarCard";
import { formatAmountRM } from "@/pages/collection/utils";

const overview: CollectionDailyOverviewResponse = {
  ok: true,
  username: "ALPHA",
  usernames: ["ALPHA"],
  role: "admin",
  month: {
    year: 2026,
    month: 5,
    daysInMonth: 31,
  },
  summary: {
    monthlyTarget: 100000,
    collectedToDate: 42000,
    collectedAmount: 42000,
    remainingTarget: 58000,
    balancedAmount: 58000,
    workingDays: 22,
    elapsedWorkingDays: 10,
    remainingWorkingDays: 12,
    requiredPerRemainingWorkingDay: 4833.33,
    completedDays: 7,
    incompleteDays: 3,
    noCollectionDays: 1,
    neutralDays: 0,
    baseDailyTarget: 4545.45,
    dailyTarget: 4545.45,
    expectedProgressAmount: 45454.55,
    progressVarianceAmount: -3454.55,
    achievedAmount: 42000,
    remainingAmount: 58000,
    metDays: 7,
    yellowDays: 3,
    redDays: 1,
  },
  days: [],
  carryForwardRule: "none",
  freshness: {
    status: "fresh",
    pendingCount: 0,
    runningCount: 0,
    retryCount: 0,
    oldestPendingAgeMs: 0,
    message: "Fresh rollups",
  },
};

function renderSummary(overrides: Partial<CollectionDailyOverviewResponse["summary"]>) {
  return renderToStaticMarkup(createElement(CollectionDailySummaryCard, {
    overview: { ...overview, summary: { ...overview.summary, ...overrides } },
  }));
}

function progressText(markup: string) {
  const status = createDocument(markup).querySelector(
    'section[aria-label="Monthly target progress"] .collection-daily-progress-status',
  );
  assert.ok(status?.textContent, "the monthly progress status must be present");
  return status.textContent;
}

function primaryMetricText(markup: string, label: string) {
  const primary = createDocument(markup).querySelector(".collection-daily-summary-metrics");
  assert.ok(primary, "the primary summary metrics must be present");
  const metric = Array.from(primary.querySelectorAll(".ops-metric"))
    .find(item => item.querySelector(".ops-metric-label")?.textContent === label);
  const value = metric?.querySelector(".ops-metric-value");
  assert.ok(value?.textContent, `missing ${label} metric value`);
  return value.textContent;
}

test("monthly progress reads only the status line, excluding the adjacent elapsed days", () => {
  const markup = renderSummary({ progressVarianceAmount: 0 });
  assert.equal(progressText(markup), "42.0% dikutip · Mengikut sasaran setakat tarikh laporan");
});

test("a primary metric reads its displayed value without the supporting note", () => {
  const markup = renderToStaticMarkup(
    <OperationalSummaryStrip className="collection-daily-summary-metrics">
      <OperationalMetric label="Remaining Target" value={<><span>RM 20</span>{" & baki"}</>}
        supporting="Compared with yesterday" />
    </OperationalSummaryStrip>,
  );
  assert.equal(primaryMetricText(markup, "Remaining Target"), "RM 20 & baki");
});

test("CollectionDailySummaryCard separates primary and supporting indicators", () => {
  const markup = renderToStaticMarkup(
    createElement(CollectionDailySummaryCard, {
      overview,
    }),
  );

  assert.match(markup, /Daily Performance Summary/);
  assert.match(markup, /Monthly Target/);
  assert.match(markup, /Required Per Remaining Day/);
  assert.match(markup, /Supporting Indicators/);
  assert.match(markup, /Progress Variance/);
  assert.match(markup, /<details class="collection-daily-supporting-panel collection-daily-disclosure"><summary>Supporting Indicators<\/summary>/);
  assert.equal((markup.match(/collection-daily-summary-metrics/g) ?? []).length, 2);
  assert.doesNotMatch(markup, /<details[^>]* open/);
  assert.doesNotMatch(markup, /rounded-2xl|shadow-sm/);
  assert.match(markup, /value="42"/);
  assert.match(progressText(markup), /42\.0% dikutip/);
  for (const value of ["100,000.00", "42,000.00", "58,000.00", "4,833.33", "3,454.55"]) {
    assert.ok(markup.includes(value), value);
  }
});

test("a zero monthly target shows a neutral status alongside collections and working days", () => {
  for (const collectedAmount of [0, 523.45]) {
    const markup = renderToStaticMarkup(createElement(CollectionDailySummaryCard, {
      overview: {
        ...overview,
        summary: {
          ...overview.summary,
          monthlyTarget: 0, collectedAmount, collectedToDate: collectedAmount,
          remainingTarget: 0, balancedAmount: 0, progressVarianceAmount: collectedAmount,
        },
      },
    }));
    assert.match(markup, /Tiada sasaran bulanan/);
    assert.doesNotMatch(markup, /<progress\b|Sasaran bulanan tercapai|% dikutip|sasaran setakat tarikh laporan/);
    assert.ok(markup.includes(`Collected To Date</p><p class="ops-metric-value text-success">${formatAmountRM(collectedAmount)}</p>`));
    assert.match(markup, /Remaining Target<\/p><p class="ops-metric-value text-foreground">/);
    assert.match(markup, /Elapsed 10\/22 working days/);
  }
});

test("meeting or exceeding a positive monthly target completes the progress bar", () => {
  for (const collectedAmount of [100000, 112000]) {
    const markup = renderToStaticMarkup(createElement(CollectionDailySummaryCard, {
      overview: {
        ...overview,
        summary: {
          ...overview.summary, collectedToDate: collectedAmount, collectedAmount,
          remainingTarget: 0, remainingWorkingDays: 0, requiredPerRemainingWorkingDay: 0,
        },
      },
    }));
    assert.match(markup, /Sasaran bulanan tercapai/);
    assert.match(markup, /<progress\b[^>]*value="100"/);
    assert.doesNotMatch(markup, /Tiada sasaran bulanan|Tiada hari bekerja berbaki|sasaran setakat tarikh laporan/);
    assert.equal(primaryMetricText(markup, "Required Per Remaining Day"), formatAmountRM(0));
  }
});

test("an outstanding target stays visible even when there is no day left to divide it by", () => {
  for (const workingDays of [0, 22]) {
    const markup = renderSummary({
      monthlyTarget: 10000, collectedAmount: 8000, collectedToDate: 8000,
      remainingTarget: 2000, balancedAmount: 2000,
      workingDays, elapsedWorkingDays: workingDays, remainingWorkingDays: 0,
      requiredPerRemainingWorkingDay: 0,
    });
    assert.equal(primaryMetricText(markup, "Remaining Target"), formatAmountRM(2000));
    assert.equal(primaryMetricText(markup, "Required Per Remaining Day"), "Tiada hari bekerja berbaki");
    assert.doesNotMatch(progressText(markup), /Sasaran bulanan tercapai/);
  }
});

test("the visible progress line explains the signed variance for the reporting period", () => {
  for (const [variance, expectation] of [
    [-3454.55, `${formatAmountRM(3454.55)} di bawah sasaran setakat tarikh laporan`],
    [3454.55, `${formatAmountRM(3454.55)} melebihi sasaran setakat tarikh laporan`],
    [0, "Mengikut sasaran setakat tarikh laporan"],
  ] as const) {
    const status = progressText(renderSummary({
      expectedProgressAmount: 42000 - variance, progressVarianceAmount: variance,
    }));
    assert.ok(status.includes("42.0% dikutip"));
    assert.ok(status.includes(expectation), status);
    assert.ok(!status.includes(formatAmountRM(-3454.55)), "directional wording already indicates sign");
  }
});

test("a period with no elapsed working days shows progress without a premature pace comparison", () => {
  const markup = renderSummary({
    elapsedWorkingDays: 0, remainingWorkingDays: 22,
    expectedProgressAmount: 0, progressVarianceAmount: 42000,
  });
  assert.match(progressText(markup), /42\.0% dikutip/);
  assert.doesNotMatch(progressText(markup), /melebihi sasaran|di bawah sasaran|Mengikut sasaran/i);
});

test("rounding the collected percentage never marks a target with one sen outstanding as complete", () => {
  const markup = renderSummary({
    monthlyTarget: 10000, collectedAmount: 9999.99, collectedToDate: 9999.99,
    remainingTarget: 0.01, balancedAmount: 0.01, requiredPerRemainingWorkingDay: 0,
    expectedProgressAmount: 10000, progressVarianceAmount: -0.01,
  });
  assert.match(progressText(markup), /Hampir 100% dikutip/);
  assert.doesNotMatch(markup, /Sasaran bulanan tercapai|<progress\b[^>]*value="100"/);
  assert.equal(primaryMetricText(markup, "Remaining Target"), formatAmountRM(0.01));
});

test("Daily summary gives currency values a content-aware column and never splits digits", () => {
  const css = readFileSync(new URL("./CollectionDailyPage.css", import.meta.url), "utf8");
  assert.match(css, /\.collection-daily-page \.collection-daily-summary-metrics\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit, minmax\(min\(100%, 12rem\), 1fr\)\)/);
  assert.match(css, /\.collection-daily-summary-metrics \.ops-metric-value\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow-wrap:\s*normal;[^}]*overflow-x:\s*auto;/);
});

test("Daily calendar secondary detail disclosures retain content and bulk permission guards", () => {
  for (const canManage of [true, false]) {
    const markup = renderToStaticMarkup(createElement(CollectionDailyCalendarCard, {
      loadingOverview: false, overview, emptyOverviewMessage: "No daily overview",
      firstWeekday: 0, selectedDate: null, canManage,
      editableCalendarByDay: new Map(), dirtyCalendarDayNumbers: new Set<number>(),
      savingCalendar: false, onSaveCalendar() {}, onSelectDate() {},
      onUpdateEditableDay() {}, onUpdateEditableDays() {},
    }));
    assert.match(markup, /<summary>Calendar legend and status codes<\/summary>/);
    assert.match(markup, /<summary>Monthly status and collection breakdown<\/summary>/);
    assert.match(markup, /aria-label="Daily status and leave type codes"/);
    assert.match(markup, /aria-label="Leave type totals"/);
    assert.doesNotMatch(markup, /aria-label="Daily calendar attention summary"/);
    assert.doesNotMatch(markup, /<details[^>]* open/);
    if (canManage) {
      assert.match(markup, /data-testid="collection-daily-management-toggle"/);
      assert.match(markup, /aria-pressed="false" aria-controls="collection-daily-calendar-management"/);
    } else {
      assert.doesNotMatch(markup, /collection-daily-management-toggle/);
    }
    assert.doesNotMatch(markup, /aria-label="Bulk daily status"|Apply to selected days/);
    assert.match(markup, /id="collection-daily-calendar-management" hidden=""/);
  }
});

test("Daily conflict and unsaved-change feedback stays outside optional disclosures", () => {
  const source = readFileSync(new URL("./CollectionDailyCalendarCard.tsx", import.meta.url), "utf8");
  const disclosures = source.match(/<details\b[\s\S]*?<\/details>/g) ?? [];
  assert.equal(disclosures.length, 2);
  for (const disclosure of disclosures) {
    assert.doesNotMatch(disclosure, /CollectionDailyCalendar(?:ConflictReport|ChangeReview|AttentionSummary)/);
  }
  assert.match(source, /<CollectionDailyCalendarConflictReport/);
  assert.match(source, /<CollectionDailyCalendarChangeReview/);
  assert.match(source, /onApply=\{handleBulkApply\}/);
  assert.match(source, /onSaveCalendar=\{onSaveCalendar\}/);
  assert.match(source, /canManage=\{calendarManagementActive\}/);
  assert.ok(source.indexOf("<CollectionDailyCalendarChangeReview") < source.indexOf("<CollectionDailyMobileDayList"));
});

test("calendar browse mode retains actionable dirty review and only one visible conflict warning", () => {
  const day = {
    day: 1, date: "2026-05-01", amount: 500, target: 1000,
    calendarStatus: "HOLIDAY" as const, leaveType: "OFF" as const, note: "Company closed",
    isWorkingDay: false, isHoliday: true, holidayName: "OFF", customerCount: 2, status: "neutral" as const,
  };
  const markup = renderToStaticMarkup(createElement(CollectionDailyCalendarCard, {
    loadingOverview: false, overview: { ...overview, days: [day] }, emptyOverviewMessage: "No daily overview",
    firstWeekday: 5, selectedDate: null, canManage: true,
    editableCalendarByDay: new Map([[1, { ...day, status: "HOLIDAY" as const, note: "Changed closure note" }]]),
    dirtyCalendarDayNumbers: new Set([1]), savingCalendar: false,
    onSaveCalendar() {}, onSelectDate() {}, onUpdateEditableDay() {}, onUpdateEditableDays() {},
  }));
  assert.match(markup, /1 conflict status/);
  assert.doesNotMatch(markup, /Daily calendar attention summary/);
  assert.match(markup, /Semakan perubahan status harian belum disimpan/);
  assert.match(markup, /Simpan perubahan/);
  assert.match(markup, /id="collection-daily-calendar-management" hidden=""/);
  assert.doesNotMatch(markup, /aria-label="Bulk daily status"/);
});

test("conflict report text follows readable light and dark foreground tokens", () => {
  const css = readFileSync(new URL("./CollectionDailyCalendarConflictReport.css", import.meta.url), "utf8");
  assert.match(css, /\.collection-daily-conflict-report-summary\s*\{[^}]*color: hsl\(var\(--foreground\)\)/);
  assert.doesNotMatch(css, /color: hsl\(31 92% 28%\)/);
  const badges = readFileSync(new URL("./CollectionDailyCalendarDayBadge.css", import.meta.url), "utf8");
  assert.match(badges, /\.dark \.collection-daily-calendar-day-badge-working \.collection-daily-calendar-day-badge-code\s*\{\s*color: hsl\(var\(--foreground\)\)/);
});
