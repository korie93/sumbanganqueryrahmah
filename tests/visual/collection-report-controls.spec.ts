import { expect, test, type Page, type Route } from "@playwright/test";
import { receiptPng } from "./helpers/collection-records-fixture";
import { checkFixture, installFixture as installSessionFixture, nickname } from "./helpers/save-collection-fixture";

// Production frontend, loopback static assets and explicit synthetic responses.
// Unknown requests fall through to the shared fixture's deny-by-default handler.
test.use({ serviceWorkers: "block" });
const alternateNickname = "Report Alternate Collector";
type DailyDetailsRequest = { date: string; page: number; pageSize: number; index: number };

function buildDailyDetailsFixture({ date, page, pageSize }: DailyDetailsRequest) {
  const day = Number(date.slice(-2));
  const totalRecords = day === 1 ? 12 : day < 11 ? 1 : 0;
  const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
  const records = Array.from({ length: totalRecords }, (_, index) => ({
    id: `daily-${date}-${index + 1}`, customerName: `Synthetic ${date} customer ${index + 1}`,
    accountNumber: `TEST-${day}-${index + 1}`, paymentDate: date, amount: 1500 / totalRecords,
    batch: "P25", paymentReference: `TEST-REF-${day}-${index + 1}`, username: "guidance.user",
    collectionStaffNickname: nickname, createdAt: `${date}T08:00:00.000Z`, receiptFile: null, receipts: [],
  }));
  return {
    ok: true, username: nickname, usernames: [nickname], date,
    status: totalRecords ? "green" : "neutral", amount: totalRecords ? 1500 : 0, dailyTarget: 1000,
    customers: records.map(({ id, customerName, accountNumber, amount, collectionStaffNickname }) => ({
      id, customerName, accountNumber, amount, collectionStaffNickname,
    })),
    records: records.slice((page - 1) * pageSize, page * pageSize), message: "Synthetic day details",
    summary: { monthlyTarget: 31000, collected: 15000, balanced: 16000, totalForDate: totalRecords ? 1500 : 0, targetForDate: 1000 },
    pagination: { page, pageSize, totalRecords, totalPages, hasNextPage: page < totalPages, hasPreviousPage: page > 1 },
  };
}

function createRequestGate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  return { wait, release };
}

for (const [width, theme] of [[320, "dark"], [1366, "light"]] as const) {
  test(`Daily receipt amounts identify the file and staff scope at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: width === 320 ? 740 : 900 });
    const staff = width === 320 ? [nickname] : [nickname, alternateNickname];
    const names = ["bank-transfer-confirmation.png", "bank-transfer-confirmation.png", "legacy.png"];
    const receipts = ["500.00", "300.00", null].map((receiptAmount, index) => ({
      id: `receipt-${index + 1}`, receiptAmount, originalFileName: names[index], storagePath: `fixture/${index}.png`,
      originalMimeType: "image/png", fileSize: receiptPng.length, createdAt: "2026-10-02T08:00:00Z",
    }));
    const fixture = await installFixture(page, baseURL, {
      theme, onDailyDetails: (route, _request, response) => route.fulfill({ json: {
        ...response, usernames: staff, records: response.records.map(record => ({ ...record, receipts })),
      } }),
    });
    const received: string[] = [];
    await page.route(`${baseURL}/api/collection/daily-2026-10-02-1/receipts/receipt-2/view`, async route => {
      received.push(route.request().method());
      await route.fulfill({ contentType: "image/png", body: receiptPng });
    });
    await page.goto("/collection/daily");
    await page.getByTestId("collection-daily-day-2").click();
    const dialog = page.getByTestId("collection-daily-day-dialog");
    await expect(dialog).toHaveAccessibleDescription(staff.length === 1 ? `Kutipan untuk ${nickname}` : "Jumlah kutipan untuk 2 staf terpilih");
    const section = dialog.getByRole("region", { name: /Stored receipts for Synthetic/ });
    const buttons = section.getByRole("button");
    await expect(buttons).toHaveCount(3);
    for (const [i, amount] of [/RM\s*500\.00/, /RM\s*300\.00/, /Amaun belum direkodkan/].entries()) {
      await expect(buttons.nth(i)).toHaveAccessibleName(new RegExp(`Resit ${i + 1} · ${amount.source}, ${names[i]}`));
      await expect(buttons.nth(i)).toContainText(names[i]);
    }
    await section.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    for (const button of await buttons.all()) {
      expect(await button.evaluate(el => {
        const bounds = el.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1 && bounds.height >= 44;
      })).toBe(true);
    }
    await section.screenshot({ path: testInfo.outputPath("resit.png") });
    await buttons.nth(1).click();
    const preview = page.getByRole("dialog", { name: "Receipt Preview", exact: true });
    await expect(preview.getByRole("img", { name: names[1] })).toBeVisible();
    expect(received).toEqual(["GET"]);
    await page.keyboard.press("Escape");
    await expect(preview).toBeHidden();
    await expect(buttons.nth(1)).toBeFocused();
    await checkFixture(page, fixture);
  });
}

async function expectDailyPeriod(page: Page, year: number, month: number) {
  if (page.viewportSize()!.width < 768) {
    const label = new Intl.DateTimeFormat("ms-MY", { month: "long", year: "numeric", timeZone: "UTC" })
      .format(new Date(Date.UTC(year, month - 1, 1)));
    await expect(page.getByTestId("collection-daily-period-picker")).toHaveAccessibleName(`Pilih bulan dan tahun: ${label}`);
  } else {
    await expect(page.locator("#collection-daily-year-input")).toHaveValue(String(year));
    await expect(page.locator("#collection-daily-month-input")).toHaveValue(String(month));
  }
  await expect(page.getByTestId("collection-daily-day-1")).toHaveAttribute(
    "data-collection-daily-date", `${year}-${String(month).padStart(2, "0")}-01`,
  );
}

async function chooseDailyPeriod(page: Page, year: number, month: number) {
  if (page.viewportSize()!.width < 768) {
    await page.getByTestId("collection-daily-period-picker").click();
    const picker = page.getByRole("dialog", { name: "Pilih bulan dan tahun", exact: true });
    await picker.getByLabel("Tahun", { exact: true }).selectOption(String(year));
    await picker.getByLabel("Bulan", { exact: true }).selectOption(String(month));
    await picker.getByRole("button", { name: "Gunakan", exact: true }).click();
    return;
  }
  for (const [id, value] of [["year", year], ["month", month]] as const) {
    const input = page.locator(`#collection-daily-${id}-input`);
    await input.fill(String(value));
    await input.press("Enter");
  }
}

function dayDateNavigation(page: Page) {
  return page.getByRole("navigation", { name: "Tukar tarikh kutipan dalam bulan ini", exact: true });
}

async function closeNicknamePopover(page: Page) {
  const trigger = page.getByRole("button", { name: /^(Pilih staff nickname|\d+ nickname dipilih)$/ });
  await page.keyboard.press("Escape");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  // Radix restores focus after unmount. Wait for that before dismissing the
  // containing Sheet so a second Escape cannot target the exiting Popover.
  await expect(trigger).toBeFocused();
}

async function closeMobileFilters(page: Page) {
  const sheet = page.getByRole("dialog", { name: "Nickname Summary Filters", exact: true });
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
}

async function installFixture(page: Page, baseURL: string | undefined, options: {
  role?: "admin" | "user" | "superuser"; theme?: "light" | "dark"; additionalNickname?: string;
  noMonthlyTarget?: boolean; noRemainingWorkingDays?: boolean;
  onDailyDetails?: (route: Route, request: DailyDetailsRequest, response: ReturnType<typeof buildDailyDetailsFixture>) => Promise<unknown>;
} = {}) {
  const fixture = await installSessionFixture(page, baseURL, { ...options, additionalNickname: options.additionalNickname ?? alternateNickname });
  const origin = new URL(baseURL!).origin;
  const summaryRequests: string[] = [];
  const overviewRequests: Array<{ year: number; month: number }> = [];
  const dayDetailsRequests: DailyDetailsRequest[] = [];
  await page.context().route(`${origin}/api/collection/**`, async (route: Route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") {
      fixture.unexpected.push(`${route.request().method()} ${url.pathname}`);
      return route.abort();
    }
    const respond = (json: unknown) => route.fulfill({ status: 200, json, headers: { "Cache-Control": "no-store" } });
    if (url.pathname === "/api/collection/daily/users") return respond({
      ok: true, users: [{ id: "guidance-nickname", username: nickname, role: "user" }],
    });
    if (url.pathname === "/api/collection/daily/overview") {
      const year = Number(url.searchParams.get("year") ?? 2026);
      const month = Number(url.searchParams.get("month") ?? 10);
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      overviewRequests.push({ year, month });
      return respond({
        ok: true, username: nickname, usernames: [nickname], role: options.role ?? "admin",
        month: { year, month, daysInMonth },
        summary: {
          monthlyTarget: 31000, collectedToDate: 15000, collectedAmount: 15000,
          remainingTarget: 16000, balancedAmount: 16000, workingDays: 31,
          elapsedWorkingDays: 10, remainingWorkingDays: 21, requiredPerRemainingWorkingDay: 761.90,
          baseDailyTarget: 1000, dailyTarget: 1000, expectedProgressAmount: 10000,
          progressVarianceAmount: 5000, completedDays: 10, incompleteDays: 0,
          noCollectionDays: 0, neutralDays: 21,
          ...(options.noRemainingWorkingDays ? {
            workingDays: 10, elapsedWorkingDays: 10, remainingWorkingDays: 0, requiredPerRemainingWorkingDay: 0,
            baseDailyTarget: 3100, dailyTarget: 3100, expectedProgressAmount: 31000, progressVarianceAmount: -16000,
            completedDays: 0, incompleteDays: 10,
          } : {}),
          ...(options.noMonthlyTarget ? {
            monthlyTarget: 0, remainingTarget: 0, balancedAmount: 0, requiredPerRemainingWorkingDay: 0,
            baseDailyTarget: 0, dailyTarget: 0, expectedProgressAmount: 0, progressVarianceAmount: 15000,
          } : {}),
        },
        days: Array.from({ length: daysInMonth }, (_, index) => ({
          day: index + 1, date: `${year}-${String(month).padStart(2, "0")}-${String(index + 1).padStart(2, "0")}`,
          amount: index < 10 ? 1500 : 0, target: options.noMonthlyTarget ? 0 : 1000, calendarStatus: "WORKING",
          leaveType: null, note: null, isWorkingDay: true, isHoliday: false,
          holidayName: null, customerCount: index === 0 ? 12 : index < 10 ? 1 : 0, status: index < 10 ? "green" : "neutral",
          ...(options.noRemainingWorkingDays ? {
            target: index < 10 ? 3100 : 0, calendarStatus: index < 10 ? "WORKING" : "HOLIDAY",
            isWorkingDay: index < 10, isHoliday: index >= 10, leaveType: index < 10 ? null : "OFF",
            status: index < 10 ? "yellow" : "neutral",
          } : {}),
        })),
      });
    }
    if (url.pathname === "/api/collection/daily/day-details") {
      const request = {
        date: url.searchParams.get("date")!, page: Number(url.searchParams.get("page") ?? 1),
        pageSize: Number(url.searchParams.get("pageSize") ?? 10), index: dayDetailsRequests.length + 1,
      };
      dayDetailsRequests.push(request);
      const response = buildDailyDetailsFixture(request);
      if (options.onDailyDetails) return options.onDailyDetails(route, request, response);
      return respond(response);
    }
    if (url.pathname === "/api/collection/nickname-summary") {
      const nicknames = url.searchParams.get("nicknames")!.split(",");
      summaryRequests.push(url.search);
      return respond({
        ok: true, nicknames, totalRecords: nicknames.length, totalAmount: 1500 * nicknames.length,
        page: 1, pageSize: 50, limit: 50, offset: 0, records: [],
        nicknameTotals: nicknames.map((name) => ({ nickname: name, totalRecords: 1, totalAmount: 1500 })),
        pagination: { mode: "hybrid", page: 1, pageSize: 50, limit: 50, offset: 0,
          total: nicknames.length, totalPages: 1, nextCursor: null, hasNextPage: false, hasPreviousPage: false },
      });
    }
    return route.fallback();
  });
  return { ...fixture, summaryRequests, overviewRequests, dayDetailsRequests };
}

test("Report controls Daily mobile period picker previews and applies a year and month together", async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const fixture = await installFixture(page, baseURL, { role: "superuser", theme: "dark", noMonthlyTarget: true });
  await page.goto("/collection/daily");
  await expectDailyPeriod(page, 2026, 10);
  const summary = page.locator(".collection-daily-summary-card");
  await expect(summary.getByText("Tiada sasaran bulanan", { exact: true })).toBeVisible();
  await expect(summary.locator(".collection-daily-progress-status")).not.toContainText(/RM/);
  await expect(summary.getByRole("progressbar")).toHaveCount(0);
  await expect(summary.locator(".ops-metric").filter({ hasText: "Collected To Date" })).toContainText(/RM\s*15,000\.00/);
  const guide = page.getByRole("region", { name: "Collection Daily role guidance" });
  const disclosure = guide.locator("summary");
  await expect(disclosure).toHaveAccessibleName("Role guidance");
  await expect(guide.getByText(nickname, { exact: true })).toBeHidden();
  await expect(page.locator("#collection-daily-current-username")).toContainText(nickname);
  await disclosure.focus();
  await page.keyboard.press("Space");
  await expect(guide.getByText("Superuser workspace", { exact: true }).filter({ visible: true })).toBeVisible();
  await page.keyboard.press("Space");

  const trigger = page.getByTestId("collection-daily-period-picker");
  const nav = page.getByRole("navigation", { name: "Navigasi bulan Collection Daily" });
  const boxes = await nav.getByRole("button").evaluateAll((buttons) => buttons.map((button) => {
    const { top, left, right, height, width } = button.getBoundingClientRect();
    return { top, left, right, height, width, viewport: document.documentElement.clientWidth };
  }));
  expect(boxes).toHaveLength(4);
  for (const box of boxes) {
    expect(Math.abs(box.top - boxes[0].top)).toBeLessThanOrEqual(1);
    expect(Math.min(box.height, box.width)).toBeGreaterThanOrEqual(44);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(box.viewport);
  }
  const picker = page.getByRole("dialog", { name: "Pilih bulan dan tahun", exact: true });
  const before = fixture.overviewRequests.length;
  await trigger.focus();
  await page.keyboard.press("Enter");
  await picker.getByLabel("Tahun", { exact: true }).selectOption("2030");
  await picker.getByLabel("Bulan", { exact: true }).selectOption("9");
  await testInfo.attach("daily-period-picker-320-dark", { body: await page.screenshot(), contentType: "image/png" });
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(trigger).toBeFocused();
  await expectDailyPeriod(page, 2026, 10);
  expect(fixture.overviewRequests).toHaveLength(before);
  await trigger.click();
  await expect(picker.getByLabel("Tahun", { exact: true })).toHaveValue("2026");
  await expect(picker.getByLabel("Bulan", { exact: true })).toHaveValue("10");
  await picker.getByLabel("Tahun", { exact: true }).selectOption("2030");
  await picker.getByLabel("Bulan", { exact: true }).selectOption("9");
  await picker.getByRole("button", { name: "Gunakan", exact: true }).click();
  await expectDailyPeriod(page, 2030, 9);
  await expect(trigger).toBeFocused();
  expect(fixture.overviewRequests.slice(before)).toEqual([{ year: 2030, month: 9 }]);
  await testInfo.attach("daily-period-and-target-320-dark", { body: await page.screenshot(), contentType: "image/png" });
  await checkFixture(page, fixture);
});

for (const width of [375, 768, 1024, 1280, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test(`Report controls Daily summary fits the available width at ${width}px ${theme}`, async ({ page, baseURL }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      const fixture = await installFixture(page, baseURL, { role: "superuser", theme });
      await page.goto("/collection/daily");
      const summary = page.locator(".collection-daily-summary-card");
      await expect(summary.locator(".collection-daily-progress-status")).toContainText(/48\.4% dikutip.*RM\s*5,000\.00 melebihi sasaran setakat tarikh laporan/);
      const primaryMetrics = summary.locator(".collection-daily-summary-content > .collection-daily-summary-metrics");
      const values = primaryMetrics.locator(".ops-metric-value");
      await expect(values).toHaveCount(4);
      const layout = await primaryMetrics.evaluate((element) => ({
        columns: getComputedStyle(element).gridTemplateColumns.split(/\s+/).length,
        amounts: [...element.querySelectorAll<HTMLElement>(".ops-metric-value")].map((value) => {
          const rect = value.getBoundingClientRect();
          const label = value.parentElement!.querySelector(".ops-metric-label")!.getBoundingClientRect();
          return {
            text: value.innerText, clientWidth: value.clientWidth, scrollWidth: value.scrollWidth,
            top: rect.top, right: rect.right, bottom: rect.bottom, labelBottom: label.bottom,
          };
        }),
      }));
      const columns = width < 768 ? 1 : width < 1024 ? 2 : 4;
      expect(layout.columns).toBe(columns);
      for (const [index, amount] of layout.amounts.entries()) {
        expect(amount.text).toMatch(/^RM\s+[\d,.]+$/);
        expect(amount.scrollWidth, `Complete ${amount.text} fits at ${width}px`).toBeLessThanOrEqual(amount.clientWidth + 1);
        if (columns === 1) {
          expect(amount.top).toBeLessThan(amount.labelBottom);
          expect(Math.abs(amount.right - layout.amounts[0].right)).toBeLessThanOrEqual(1);
        } else {
          const firstInRow = layout.amounts[index - (index % columns)];
          expect(Math.abs(amount.bottom - firstInRow.bottom)).toBeLessThanOrEqual(1);
        }
      }
      await testInfo.attach(`daily-summary-${theme}-${width}`, { body: await summary.screenshot(), contentType: "image/png" });
      await checkFixture(page, fixture);
    });
  }
}

for (const [width, theme] of [[320, "dark"], [1366, "light"]] as const) {
  test(`Report controls Daily shows an outstanding balance without a daily rate at ${width}px ${theme}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: width === 320 ? 740 : 900 });
    const fixture = await installFixture(page, baseURL, { theme, noRemainingWorkingDays: true });
    await page.goto("/collection/daily");
    const summary = page.locator(".collection-daily-summary-card");
    const rate = summary.locator(".ops-metric").filter({ hasText: "Required Per Remaining Day" });
    await expect(rate.getByText("Tiada hari bekerja berbaki", { exact: true })).toBeVisible();
    await expect(rate).not.toContainText(/RM\s*0\.00/);
    await expect(summary.locator(".ops-metric").filter({ hasText: "Remaining Target" })).toContainText(/RM\s*16,000\.00/);
    await expect(summary.locator(".collection-daily-progress-status")).toContainText(/RM\s*16,000\.00 di bawah sasaran setakat tarikh laporan/);
    await page.evaluate(() => document.fonts.ready);
    for (const text of [rate.locator(".ops-metric-value"), summary.locator(".collection-daily-progress-status")]) {
      expect(await text.evaluate((el) => {
        const outer = el.parentElement!.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el);
        const ink = range.getBoundingClientRect();
        return ink.left >= outer.left - 1 && ink.right <= outer.right + 1
          && ink.top >= outer.top - 1 && ink.bottom <= outer.bottom + 1 && el.scrollWidth <= el.clientWidth + 1;
      })).toBe(true);
    }
    const evidence = testInfo.outputPath(`summary-${width}-${theme}.png`);
    await summary.screenshot({ path: evidence });
    await testInfo.attach(`daily-summary-outstanding-${theme}-${width}`, { path: evidence, contentType: "image/png" });
    await checkFixture(page, fixture);
  });
}

test("Report controls Daily keeps a long staff nickname legible on a narrow phone", async ({ page, baseURL }) => {
  const longNickname = "SyntheticCollectorWithAnIntentionallyLongUnbrokenNicknameForMobileWrapping";
  await page.setViewportSize({ width: 320, height: 740 });
  const fixture = await installFixture(page, baseURL, { role: "admin" });
  await page.context().route(`${new URL(baseURL!).origin}/api/collection/daily/users`, (route) =>
    route.fulfill({ json: { ok: true, users: [{ id: "long-name", username: longNickname, role: "user" }] } }));
  await page.goto("/collection/daily");
  const trigger = page.getByTestId("collection-daily-user-trigger");
  const value = page.locator("#collection-daily-current-username-value");
  await expect(value).toHaveText(longNickname);
  await expect(trigger).toHaveAccessibleName(`Staff Nickname ${longNickname}`);
  const fits = await value.evaluate((node) => {
    const label = node.getBoundingClientRect();
    const button = node.closest("button")!.getBoundingClientRect();
    return node.scrollWidth <= node.clientWidth + 1 && label.bottom <= button.bottom && label.top >= button.top;
  });
  expect(fits).toBe(true);
  await checkFixture(page, fixture);
});

test("Report controls applied-scope status wraps a long unbroken nickname on mobile", async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const longNickname = "SyntheticCollectorWithAnIntentionallyLongUnbrokenNicknameForMobileWrapping";
  const fixture = await installFixture(page, baseURL, { role: "admin", additionalNickname: longNickname });
  await page.goto("/collection/nickname-summary");
  await page.getByRole("button", { name: /^Summary Filters/ }).click();
  await page.getByRole("button", { name: "Pilih staff nickname", exact: true }).click();
  await page.getByRole("checkbox", { name: longNickname, exact: true }).check();
  await closeNicknamePopover(page);
  for (const [testId, day] of [["from", "1"], ["to", "10"]]) {
    await page.getByTestId(`collection-nickname-summary-${testId}-date`).click();
    await page.locator('button[name="day"]:not(.day-outside)').filter({ hasText: new RegExp(`^${day}$`) }).click();
  }
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  const status = page.getByTestId("collection-nickname-summary-filter-status");
  await expect(status).toContainText(longNickname);
  await closeMobileFilters(page);
  await expect(status).toBeVisible();
  await expect(status).toHaveCSS("overflow-wrap", /^(anywhere|break-word)$/);
  const layout = await status.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return { left: bounds.left, right: bounds.right, viewport: innerWidth, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
  });
  expect(layout.left).toBeGreaterThanOrEqual(0);
  expect(layout.right).toBeLessThanOrEqual(layout.viewport + 1);
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
  await testInfo.attach("nickname-long-applied-status", { body: await status.screenshot(), contentType: "image/png" });
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const [width, theme] of [[1280, "light"], [390, "dark"]] as const) {
  test(`Report controls Daily month shortcuts and today stay read-only at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await installFixture(page, baseURL, { role: "user", theme });
    await page.goto("/collection/daily");
    await expectDailyPeriod(page, 2026, 10);
    await expect(page.getByTestId("collection-daily-day-10")).toHaveAttribute("aria-current", "date");
    await expect(page.locator('[data-collection-daily-date][aria-current="date"]')).toHaveCount(1);
    const previous = page.getByRole("button", { name: "Bulan sebelumnya", exact: true });
    const next = page.getByRole("button", { name: "Bulan seterusnya", exact: true });
    await previous.click();
    await expectDailyPeriod(page, 2026, 9);
    await expect(page.locator('[data-collection-daily-date][aria-current="date"]')).toHaveCount(0);
    await next.click();
    await expectDailyPeriod(page, 2026, 10);
    await chooseDailyPeriod(page, 2026, 12);
    await expectDailyPeriod(page, 2026, 12);
    await next.click();
    await expectDailyPeriod(page, 2027, 1);
    await previous.click();
    await expectDailyPeriod(page, 2026, 12);
    await page.getByRole("button", { name: "Bulan ini", exact: true }).click();
    await expectDailyPeriod(page, 2026, 10);
    await expect(page.getByTestId("collection-daily-day-10")).toHaveAttribute("aria-current", "date");
    for (const mode of ["list", "icon-sm", "icon-md", "icon-lg", "tiles", "heatmap", "content"]) {
      await page.getByRole("combobox", { name: "Choose calendar display mode", exact: true }).selectOption(mode);
      await expect(page.getByTestId("collection-daily-day-10")).toHaveAttribute("aria-current", "date");
      await expect(page.locator('[data-collection-daily-date][aria-current="date"]')).toHaveCount(1);
    }
    for (const [year, month, disabledButton] of [[2000, 1, previous], [2100, 12, next]] as const) {
      await chooseDailyPeriod(page, year, month);
      await expectDailyPeriod(page, year, month);
      await expect(disabledButton).toBeDisabled();
    }
    await page.getByRole("button", { name: "Bulan ini", exact: true }).click();
    await expectDailyPeriod(page, 2026, 10);
    await expect(page.getByTestId("collection-daily-management-toggle")).toHaveCount(0);
    expect(fixture.overviewRequests).toContainEqual({ year: 2027, month: 1 });
    await checkFixture(page, fixture);
  });

  test(`Report controls Daily date navigation stays in the month and restores the opener at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await installFixture(page, baseURL, { role: "user", theme });
    await page.goto("/collection/daily");
    const opener = page.getByTestId("collection-daily-day-1");
    await opener.click();
    const dialog = page.getByTestId("collection-daily-day-dialog");
    const navigation = dayDateNavigation(page);
    await expect(dialog.getByRole("heading", { name: "Kutipan Harian · 01/10/2026", exact: true })).toBeVisible();
    await expect(navigation.getByRole("button", { name: "Tarikh sebelumnya", exact: true })).toBeDisabled();
    await navigation.getByRole("button", { name: "Tarikh seterusnya", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: "Kutipan Harian · 02/10/2026", exact: true })).toBeVisible();
    await expect(dialog.getByText("Synthetic 2026-10-02 customer 1", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Synthetic 2026-10-01 customer 1", { exact: true })).toHaveCount(0);
    const pagination = dialog.getByRole("navigation", { name: "Navigasi halaman rekod kutipan harian", exact: true });
    await expect(pagination).toContainText("Halaman 1 daripada 1");
    await expect(pagination.getByRole("button", { name: "Seterusnya", exact: true })).toBeDisabled();
    await navigation.getByRole("button", { name: "Tarikh sebelumnya", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: "Kutipan Harian · 01/10/2026", exact: true })).toBeVisible();
    await expect(pagination).toContainText("Halaman 1 daripada 2");
    await navigation.getByRole("button", { name: "Tarikh seterusnya", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: "Kutipan Harian · 02/10/2026", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    const finalDay = page.getByTestId("collection-daily-day-31");
    await finalDay.click();
    await expect(dialog.getByRole("heading", { name: "Kutipan Harian · 31/10/2026", exact: true })).toBeVisible();
    await expect(navigation.getByRole("button", { name: "Tarikh seterusnya", exact: true })).toBeDisabled();
    await navigation.getByRole("button", { name: "Tarikh sebelumnya", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: "Kutipan Harian · 30/10/2026", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(finalDay).toBeFocused();
    expect(fixture.dayDetailsRequests.every(({ date }) => /^2026-10-\d{2}$/.test(date))).toBe(true);
    await checkFixture(page, fixture);
  });

  test(`Report controls Daily loading preserves the shell without showing stale records at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const pageGate = createRequestGate();
    const dateGate = createRequestGate();
    let failedThirdDay = false;
    const fixture = await installFixture(page, baseURL, { role: "user", theme,
      onDailyDetails: async (route, request, response) => {
        if (request.date === "2026-10-01" && request.page === 2) await pageGate.wait;
        if (request.date === "2026-10-02") await dateGate.wait;
        if (request.date === "2026-10-03" && !failedThirdDay) {
          failedThirdDay = true;
          return route.fulfill({ status: 500, json: { ok: false, message: "Synthetic day unavailable", code: "SYNTHETIC_FAILURE" } });
        }
        return route.fulfill({ status: 200, json: response, headers: { "Cache-Control": "no-store" } });
      },
    });
    try {
      await page.goto("/collection/daily");
      await page.getByTestId("collection-daily-day-1").click();
      const dialog = page.getByTestId("collection-daily-day-dialog");
      const records = page.getByTestId("collection-day-records");
      const pagination = dialog.getByRole("navigation", { name: "Navigasi halaman rekod kutipan harian", exact: true });
      const dateNavigation = dayDateNavigation(page);
      await expect(records.getByText("Synthetic 2026-10-01 customer 1", { exact: true })).toBeVisible();
      await dialog.evaluate(async (element) => {
        await Promise.all(element.getAnimations().map((animation) => animation.finished.catch(() => {})));
      });
      let originalBounds = (await dialog.boundingBox())!;
      const summary = dialog.getByRole("region", { name: "Target, kutipan dan baki harian", exact: true });
      const originalSummary = await summary.innerText();
      const expectStableBounds = async () => {
        const bounds = (await dialog.boundingBox())!;
        for (const key of ["x", "y", "width", "height"] as const) {
          expect(Math.abs(bounds[key] - originalBounds[key]), `Stable popup ${key}`).toBeLessThanOrEqual(1);
        }
      };

      await pagination.getByRole("button", { name: "Seterusnya", exact: true }).click();
      await expect(records).toHaveAttribute("aria-busy", "true");
      await expect(records.locator(".collection-day-record-card")).toHaveCount(0);
      await expect.poll(() => summary.innerText()).toBe(originalSummary);
      await expect(pagination).toBeVisible();
      await expect(pagination.getByRole("button", { name: "Seterusnya", exact: true })).toBeDisabled();
      await expect(dateNavigation.getByRole("button", { name: "Tarikh seterusnya", exact: true })).toBeDisabled();
      await expectStableBounds();
      await testInfo.attach(`daily-page-loading-${theme}-${width}`, { body: await dialog.screenshot(), contentType: "image/png" });
      pageGate.release();
      await expect(records).toHaveAttribute("aria-busy", "false");
      await expect(records.getByText("Synthetic 2026-10-01 customer 11", { exact: true })).toBeVisible();
      await expect(records.getByText("Synthetic 2026-10-01 customer 1", { exact: true })).toHaveCount(0);
      await expect(pagination).toContainText("Halaman 2 daripada 2");
      await expectStableBounds();

      await dateNavigation.getByRole("button", { name: "Tarikh seterusnya", exact: true }).click();
      await expect(dialog.getByRole("heading", { name: "Kutipan Harian · 02/10/2026", exact: true })).toBeVisible();
      await expect(records).toHaveAttribute("aria-busy", "true");
      await expect(records.locator(".collection-day-record-card")).toHaveCount(0);
      await expect(summary).toHaveCount(0);
      await expect(dialog.getByRole("region", { name: "Ringkasan harian belum dimuatkan", exact: true })).toBeVisible();
      await expect(pagination).toBeVisible();
      await expectStableBounds();
      await testInfo.attach(`daily-date-loading-${theme}-${width}`, { body: await dialog.screenshot(), contentType: "image/png" });
      dateGate.release();
      await expect(records.getByText("Synthetic 2026-10-02 customer 1", { exact: true })).toBeVisible();
      await expect(pagination).toContainText("Halaman 1 daripada 1");
      await expectStableBounds();

      await dateNavigation.getByRole("button", { name: "Tarikh seterusnya", exact: true }).click();
      await expect(dialog.getByRole("heading", { name: "Kutipan Harian · 03/10/2026", exact: true })).toBeVisible();
      const retry = dialog.getByRole("button", { name: "Cuba lagi", exact: true });
      await expect(retry).toBeVisible();
      const errorNotification = page.locator('[data-slot="toast"]').filter({ hasText: "Failed to Load Day Details" });
      await expect(errorNotification).toHaveAttribute("data-state", "open");
      await expect(records.locator(".collection-day-record-card")).toHaveCount(0);
      await expect(pagination).toBeVisible();
      await expectStableBounds();
      await retry.click();
      // Retry supersedes this owned notification immediately, not after its
      // normal 5s timeout. Wait for the outgoing Radix layer before Escape.
      await expect(page.locator('[data-slot="toast"][data-state="open"]').filter({ hasText: "Failed to Load Day Details" })).toHaveCount(0, { timeout: 1000 });
      await expect(errorNotification).toBeHidden();
      await expect(records.getByText("Synthetic 2026-10-03 customer 1", { exact: true })).toBeVisible();
      await expect(retry).toHaveCount(0);
      await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
      await expectStableBounds();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(page.getByTestId("collection-daily-day-1")).toBeFocused();
      expect(fixture.dayDetailsRequests.filter(({ date }) => date === "2026-10-03")).toHaveLength(2);

      // A new open session should size naturally again rather than retaining
      // the long first day's height. Its compact shell must also stay steady
      // when moving back to a day with many records (not just long -> short).
      await page.getByTestId("collection-daily-day-2").click();
      await expect(records.getByText("Synthetic 2026-10-02 customer 1", { exact: true })).toBeVisible();
      await dialog.evaluate(async (element) => {
        await Promise.all(element.getAnimations().map((animation) => animation.finished.catch(() => {})));
      });
      const compactBounds = (await dialog.boundingBox())!;
      if (width >= 768) expect(compactBounds.height).toBeLessThan(originalBounds.height - 50);
      originalBounds = compactBounds;
      await dateNavigation.getByRole("button", { name: "Tarikh sebelumnya", exact: true }).click();
      await expect(records.getByText("Synthetic 2026-10-01 customer 1", { exact: true })).toBeVisible();
      await expect(records.locator(".collection-day-record-card")).toHaveCount(10);
      await expectStableBounds();
      const scrollArea = dialog.getByRole("region", { name: "Collection day details scroll area", exact: true });
      expect(await scrollArea.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
      await testInfo.attach(`daily-compact-session-${theme}-${width}`, { body: await dialog.screenshot(), contentType: "image/png" });
      // The session height must not defeat viewport caps, including mobile's
      // fullscreen rules. Restoring the viewport restores the original shell.
      await page.setViewportSize({ width, height: 600 });
      await expect.poll(async () => {
        const bounds = (await dialog.boundingBox())!;
        return bounds.y >= -1 && bounds.y + bounds.height <= 601;
      }).toBe(true);
      await expect(pagination).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeVisible();
      expect(await scrollArea.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
      await page.setViewportSize({ width, height: 900 });
      await expectStableBounds();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(page.getByTestId("collection-daily-day-2")).toBeFocused();
      await checkFixture(page, fixture);
    } finally {
      pageGate.release();
      dateGate.release();
    }
  });

  test(`Report controls Daily protects unsaved calendar changes before changing periods at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await installFixture(page, baseURL, { role: "superuser", theme });
    await page.goto("/collection/daily");
    await expectDailyPeriod(page, 2026, 10);
    await page.getByTestId("collection-daily-management-toggle").click();
    await page.getByRole("button", { name: "Edit calendar status for 11/10/2026", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit status 11/10/2026", exact: true });
    await editor.getByRole("radio", { name: "Holiday / Leave", exact: true }).check();
    await expect(editor.getByText("Perubahan belum disimpan", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(editor).toBeHidden();
    const periodNavigation = page.getByRole("navigation", { name: "Navigasi bulan Collection Daily", exact: true });
    await expect(periodNavigation.getByRole("button", { name: "Bulan sebelumnya", exact: true })).toBeDisabled();
    await expect(periodNavigation.getByRole("button", { name: "Bulan seterusnya", exact: true })).toBeDisabled();
    await expect(periodNavigation.getByRole("button", { name: "Bulan ini", exact: true })).toBeDisabled();
    const periodControl = width < 768 ? page.getByTestId("collection-daily-period-picker") : page.locator("#collection-daily-year-input");
    await expect(periodControl).toBeDisabled();
    if (width >= 768) await expect(page.locator("#collection-daily-month-input")).toBeDisabled();
    await expect(page.locator("#collection-daily-period-help")).toContainText("Simpan perubahan kalendar");
    const review = page.getByRole("region", { name: "Semakan perubahan status harian belum disimpan", exact: true });
    await expect(review).toBeVisible();
    const refresh = page.getByTestId("collection-daily-refresh");
    await refresh.click();
    const discard = page.getByRole("alertdialog", { name: "Buang perubahan kalendar yang belum disimpan?", exact: true });
    await expect(discard).toBeVisible();
    const beforeDiscardReads = fixture.overviewRequests.length;
    await discard.getByRole("button", { name: "Kekalkan perubahan", exact: true }).click();
    await expect(discard).toBeHidden();
    await expect(refresh).toBeFocused();
    await expect(review).toBeVisible();
    expect(fixture.overviewRequests).toHaveLength(beforeDiscardReads);
    await refresh.click();
    await discard.getByRole("button", { name: "Refresh dan buang perubahan", exact: true }).click();
    await expect(discard).toBeHidden();
    await expect(review).toHaveCount(0);
    await expect(periodControl).toBeEnabled();
    await expect(periodNavigation.getByRole("button", { name: "Bulan sebelumnya", exact: true })).toBeEnabled();
    await expectDailyPeriod(page, 2026, 10);
    expect(fixture.overviewRequests.length).toBeGreaterThan(beforeDiscardReads);
    // Only local drafts and GET requests were used: no calendar mutation was sent.
    await checkFixture(page, fixture);
  });

  test(`Report controls Daily keeps all display modes and day dialogs at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await installFixture(page, baseURL, { role: "superuser", theme });
    await page.goto("/collection/daily");
    const viewMode = page.getByRole("combobox", { name: "Choose calendar display mode", exact: true });
    await expect(viewMode).toHaveValue("content");
    await expect(viewMode.locator("option")).toHaveCount(7);
    for (const mode of ["list", "icon-sm", "icon-md", "icon-lg", "tiles", "heatmap", "content"]) {
      await viewMode.selectOption(mode);
      const calendar = page.getByTestId(width < 768 ? "collection-daily-calendar-mobile-list" : "collection-daily-calendar-grid");
      await expect(calendar).toHaveClass(new RegExp(`(?:list|grid)-mode-${mode}(?:\\s|$)`));
      await expect(page.getByTestId("collection-daily-day-1")).toHaveAttribute("aria-haspopup", "dialog");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
    await viewMode.selectOption("tiles");
    await page.reload();
    await expect(viewMode).toHaveValue("tiles");
    const managementToggle = page.locator("summary").filter({ hasText: "Target and calendar management" });
    const management = managementToggle.locator("..");
    await expect(management).not.toHaveAttribute("open");
    await managementToggle.focus();
    await managementToggle.press("Enter");
    await expect(page.getByRole("button", { name: "Save Target", exact: true })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Save Changed Days", exact: true })).toBeDisabled();
    await managementToggle.press("Enter");
    const calendarManagement = page.getByTestId("collection-daily-management-toggle");
    await expect(calendarManagement).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("button", { name: /^Edit calendar status for/ })).toHaveCount(0);
    await calendarManagement.press("Enter");
    await expect(calendarManagement).toHaveAttribute("aria-pressed", "true");
    const tools = page.getByTestId("collection-daily-status-tools");
    await expect(tools.getByRole("combobox", { name: "Bulk daily status", exact: true })).toBeVisible();
    await expect(tools.getByRole("button", { name: "Apply to selected days", exact: true })).toBeDisabled();
    await calendarManagement.press("Enter");
    await expect(tools).toHaveCount(0);
    await page.getByTestId("collection-daily-day-1").click();
    const dayDialog = page.getByTestId("collection-daily-day-dialog");
    await expect(dayDialog).toBeVisible();
    await expect(dayDialog.getByRole("heading", { name: "Kutipan Harian · 01/10/2026", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dayDialog).toBeHidden();
    await expect(page.getByTestId("collection-daily-day-1")).toBeFocused();
    await calendarManagement.press("Enter");
    const edit = page.getByRole("button", { name: "Edit calendar status for 01/10/2026", exact: true });
    await expect(edit).toHaveAttribute("aria-haspopup", "dialog");
    await edit.click();
    const editor = page.getByRole("dialog", { name: "Edit status 01/10/2026", exact: true });
    await expect(editor).toBeVisible();
    await expect(editor.getByRole("button", { name: "Save changed status", exact: true })).toBeDisabled();
    await editor.getByRole("button", { name: "View collection details", exact: true }).click();
    await expect(editor).toBeHidden();
    await expect(dayDialog).toBeVisible();
    await expect.poll(() => dayDialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dayDialog).toBeHidden();
    await expect(page.getByTestId("collection-daily-day-1")).toBeFocused();
    await testInfo.attach(`daily-report-${theme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });
    await checkFixture(page, fixture);
  });

  test(`Report controls Daily preserves read-only role at ${width}px`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await installFixture(page, baseURL, { role: "user", theme });
    await page.goto("/collection/daily");
    await expect(page.getByTestId("collection-daily-day-1")).toBeVisible();
    await expect(page.locator("summary").filter({ hasText: "Target and calendar management" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Edit calendar status for/ })).toHaveCount(0);
    await expect(page.getByTestId("collection-daily-management-toggle")).toHaveCount(0);
    await expect(page.getByTestId("collection-daily-status-tools")).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Bulk daily status", exact: true })).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Choose calendar display mode", exact: true })).toBeEnabled();
    await checkFixture(page, fixture);
  });

  test(`Report controls Nickname summary distinguishes draft and applied values at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await installFixture(page, baseURL, { role: "admin", theme });
    await page.goto("/collection/nickname-summary");
    const mobile = width < 768;
    const openFilters = async () => {
      if (mobile) {
        await page.getByRole("button", { name: /^Summary Filters/ }).click();
        await expect(page.getByRole("dialog", { name: "Nickname Summary Filters", exact: true })).toBeVisible();
      }
    };
    await openFilters();
    const nicknameTrigger = () => page.getByRole("button", { name: /^(Pilih staff nickname|\d+ nickname dipilih)$/ });
    await nicknameTrigger().click();
    await page.getByRole("checkbox", { name: nickname, exact: true }).check();
    await closeNicknamePopover(page);
    for (const [testId, day] of [["from", "1"], ["to", "10"]]) {
      await page.getByTestId(`collection-nickname-summary-${testId}-date`).click();
      await page.locator('button[name="day"]:not(.day-outside)').filter({ hasText: new RegExp(`^${day}$`) }).click();
    }
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    const status = page.getByTestId("collection-nickname-summary-filter-status");
    await expect(status).toContainText("Filters applied.");
    if (mobile) await closeMobileFilters(page);
    await expect(page.getByRole("heading", { name: "Aggregate by Nickname", exact: true })).toBeVisible();
    expect(fixture.summaryRequests).toHaveLength(1);
    if (mobile) await expect(page.getByText("Applied", { exact: true })).toBeVisible();
    await openFilters();
    await nicknameTrigger().click();
    await page.getByRole("checkbox", { name: alternateNickname, exact: true }).check();
    await closeNicknamePopover(page);
    if (mobile) await closeMobileFilters(page);
    await expect(status).toContainText("Draft changes are not applied.");
    await expect(status).toContainText(`Showing results for ${nickname}`);
    await expect(status).not.toContainText(alternateNickname);
    expect(fixture.summaryRequests).toHaveLength(1);
    if (mobile) await expect(page.getByText("Unapplied changes", { exact: true })).toBeVisible();
    for (const eventName of ["collection:data-changed", "collection:target-changed"]) {
      const refreshed = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/collection/nickname-summary");
      await page.evaluate((name) => window.dispatchEvent(new Event(name)), eventName);
      const response = await refreshed;
      await response.finished();
      const scope = new URL(response.url()).searchParams;
      expect(scope.get("nicknames")).toBe(nickname);
      expect(scope.get("from")).toBe("2026-10-01");
      expect(scope.get("to")).toBe("2026-10-10");
      await expect(page.getByRole("heading", { name: "Aggregate by Nickname", exact: true })).toBeVisible();
      await expect(status).toContainText("Draft changes are not applied.");
      await expect(status).not.toContainText(alternateNickname);
      if (mobile) await expect(page.getByText("Unapplied changes", { exact: true })).toBeVisible();
    }
    expect(fixture.summaryRequests).toHaveLength(3);
    await testInfo.attach(`nickname-draft-${theme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });
    await openFilters();
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(status).toContainText("Filters applied.");
    await expect(status).toContainText(alternateNickname);
    expect(fixture.summaryRequests).toHaveLength(4);
    if (mobile) await closeMobileFilters(page);
    await checkFixture(page, fixture);
  });
}

test("Report controls Daily ignores a late response after closing and choosing another date", async ({ page, baseURL }) => {
  const staleGate = createRequestGate();
  let staleResponseReleased = false;
  const fixture = await installFixture(page, baseURL, { role: "user",
    onDailyDetails: async (route, request, response) => {
      if (request.date === "2026-10-04") {
        await staleGate.wait;
        await route.fulfill({ status: 200, json: response });
        staleResponseReleased = true;
        return;
      }
      return route.fulfill({ status: 200, json: response });
    },
  });
  try {
    await page.goto("/collection/daily");
    await page.getByTestId("collection-daily-day-4").click();
    const dialog = page.getByTestId("collection-daily-day-dialog");
    await expect(page.getByTestId("collection-day-records")).toHaveAttribute("aria-busy", "true");
    await expect.poll(() => fixture.dayDetailsRequests.some(({ date }) => date === "2026-10-04")).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("collection-daily-day-4")).toBeFocused();
    await page.getByTestId("collection-daily-day-5").click();
    await expect(dialog.getByRole("heading", { name: "Kutipan Harian · 05/10/2026", exact: true })).toBeVisible();
    await expect(dialog.getByText("Synthetic 2026-10-05 customer 1", { exact: true })).toBeVisible();
    staleGate.release();
    await expect.poll(() => staleResponseReleased).toBe(true);
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(dialog.getByRole("heading", { name: "Kutipan Harian · 05/10/2026", exact: true })).toBeVisible();
    await expect(dialog.getByText("Synthetic 2026-10-05 customer 1", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Synthetic 2026-10-04 customer 1", { exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("collection-daily-day-5")).toBeFocused();
    await checkFixture(page, fixture);
  } finally {
    staleGate.release();
  }
});

test("Report controls Daily preserves calendar drafts across target and background refresh attempts", async ({ page, baseURL }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true }));
  const fixture = await installFixture(page, baseURL, { role: "superuser" });
  const targetGate = createRequestGate();
  let targetRequests = 0;
  await page.context().route(`${new URL(baseURL!).origin}/api/collection/daily/target`, async (route) => {
    expect(route.request().method()).toBe("PUT");
    targetRequests += 1;
    await targetGate.wait;
    await route.fulfill({ json: { ok: true, target: {
      id: "synthetic-target", username: nickname, year: 2026, month: 10, monthlyTarget: 31000,
    } } });
  });
  try {
    await page.goto("/collection/daily");
    await page.getByTestId("collection-daily-management-toggle").click();
    await page.getByRole("button", { name: "Edit calendar status for 11/10/2026", exact: true }).click();
    await page.getByRole("radio", { name: "Holiday / Leave", exact: true }).click();
    await page.getByTestId("collection-daily-edit-panel").getByLabel("Leave type", { exact: true }).selectOption("OFF");
    await page.keyboard.press("Escape");
    const review = page.getByRole("region", { name: "Semakan perubahan status harian belum disimpan", exact: true });
    await expect(review).toBeVisible();
    await page.locator("summary").filter({ hasText: "Target and calendar management" }).click();
    const target = page.getByRole("button", { name: "Save Target", exact: true });
    await expect(target).toBeDisabled();
    await expect(target).toHaveAccessibleDescription(/Save Changed Days dahulu/);
    const overviewCount = fixture.overviewRequests.length;
    await page.evaluate(() => window.dispatchEvent(new Event("collection:data-changed")));
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(fixture.overviewRequests).toHaveLength(overviewCount);
    expect(targetRequests).toBe(0);
    await expect(review).toBeVisible();
    await page.getByTestId("collection-daily-refresh").click();
    await page.getByRole("button", { name: "Kekalkan perubahan", exact: true }).click();
    await expect(review).toBeVisible();
    await page.getByTestId("collection-daily-refresh").click();
    await page.getByRole("button", { name: "Refresh dan buang perubahan", exact: true }).click();
    await expect(review).toHaveCount(0);
    await expect(target).toBeEnabled();
    await target.click();
    await expect.poll(() => targetRequests).toBe(1);
    await expect(target).toBeDisabled();
    await expect(page.locator("#collection-daily-monthly-target")).toBeDisabled();
    await expect(page.getByTestId("collection-daily-user-trigger")).toBeDisabled();
    targetGate.release();
    await expect(target).toBeEnabled();
    expect(targetRequests).toBe(1);
    await checkFixture(page, fixture);
  } finally { targetGate.release(); }
});
