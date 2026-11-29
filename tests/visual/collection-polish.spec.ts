import { expect, test, type Locator, type Page } from "@playwright/test";
import { filterSourceName, installFixture, nickname, now, openRecords, receiptPng } from "./helpers/collection-records-fixture";
import { pageDownAndWaitForScrollEnd } from "./helpers/table-scroll";

// Render production routes against a static build and synthetic HTTP only.
// No application server, database, dotenv, real accounts or receipt files.
test.use({ serviceWorkers: "block" });

async function openFirstEdit(page: Page) {
  await page.getByRole("button", { name: "Actions for record 1", exact: true }).click();
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Collection Record", exact: true });
  await expect(dialog.getByRole("textbox", { name: "Customer Name", exact: true })).toBeFocused();
  await expect(dialog).toHaveCSS("pointer-events", "auto");
  return dialog;
}

async function expectNoEditChanges(dialog: Locator) {
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await expect(save).toHaveAccessibleDescription("Tiada perubahan untuk disimpan.");
  await expect(dialog.getByText("Tiada perubahan untuk disimpan.", { exact: true })).toBeVisible();
  await expect(dialog.getByTestId("edit-collection-change-summary")).toHaveCount(0);
}

async function expectEditFieldError(dialog: Locator, field: Locator, message: string) {
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(field).toHaveAccessibleDescription(message);
  const error = dialog.getByText(message, { exact: true });
  await expect(error).toBeVisible();
  await expect(field).toHaveCSS("border-top-color", await error.evaluate((element) => getComputedStyle(element).color));
}

async function expectEditFieldCorrected(field: Locator) {
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(field).not.toHaveAttribute("aria-describedby", /-error(?:\s|$)/);
}

async function expectUnsavedConfirmation(page: Page) {
  const confirmation = page.getByRole("alertdialog", { name: "Perubahan belum disimpan", exact: true });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toHaveAccessibleDescription("Perubahan pada rekod dan resit belum disimpan. Buang perubahan ini?");
  await expect(confirmation.getByRole("button", { name: "Teruskan Edit", exact: true })).toBeFocused();
  return confirmation;
}

async function discardPendingEdit(page: Page) {
  const confirmation = await expectUnsavedConfirmation(page);
  await confirmation.getByRole("button", { name: "Buang Perubahan", exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Edit Collection Record", exact: true })).toHaveCount(0);
  await expect(page.locator("body")).toHaveCSS("pointer-events", "auto");
}

async function assertPageFits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}

async function bounds(locator: Locator) {
  const rect = await locator.boundingBox();
  expect(rect).not.toBeNull();
  return rect!;
}

async function recordScrollPositions(page: Page) {
  return page.getByTestId("collection-records-page").evaluate((element) => {
    const positions = [{ target: "window", left: window.scrollX, top: window.scrollY }];
    let ancestor: Element | null = element;
    while (ancestor) {
      positions.push({ target: `${ancestor.tagName}#${ancestor.id}`, left: ancestor.scrollLeft, top: ancestor.scrollTop });
      ancestor = ancestor.parentElement;
    }
    const table = element.querySelector(".collection-records-table-scroll");
    if (table) positions.push({ target: "records-table", left: table.scrollLeft, top: table.scrollTop });
    return positions;
  });
}

async function expectReceiptImage(page: Page) {
  const dialog = page.getByRole("dialog", { name: "Receipt Preview", exact: true });
  await expect(dialog).toBeVisible();
  const image = dialog.getByRole("img", { name: "Synthetic receipt 1.png", exact: true });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  return dialog;
}

async function expectLastOpened(page: Page, record: Locator) {
  await expect(page.locator('[data-last-viewed="true"]')).toHaveCount(1);
  await expect(record).toHaveAttribute("data-last-viewed", "true");
  await expect(record.getByText("Last opened record", { exact: true })).toHaveCount(1);
}

for (const theme of ["light", "dark"] as const) for (const width of [320, 390, 768, 1280, 1920]) {
  test(`Collection filter disclosure ${theme} ${width}px keeps search outside and preserves closed filters`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await installFixture(page, baseURL, { count: 2, theme });
    await openRecords(page);
    const mobile = width < 768;
    const search = page.getByLabel("Search", { exact: true });
    const toggle = page.getByTestId("collection-records-filter-toggle");
    const panel = page.getByRole(mobile ? "dialog" : "region", { name: "Penapis rekod", exact: true });
    const aging = page.locator(`#collection-records-aging-${mobile ? "mobile" : "desktop"}`);
    await expect(search).toBeVisible();
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(panel).not.toBeVisible();
    await expect(page.getByTestId("collection-records-from-date")).not.toBeVisible();
    await expect(page.getByTestId("collection-records-filter-count")).toHaveCount(0);
    expect((await bounds(search)).height).toBeGreaterThanOrEqual(44);
    expect((await bounds(toggle)).height).toBeGreaterThanOrEqual(44);
    await search.fill("Synthetic Customer 1");
    await expect.poll(() => new URLSearchParams(fixture.listRequests.at(-1)).get("search")).toBe("Synthetic Customer 1");
    await expect(search).toBeFocused();
    await expect(page.getByTestId("collection-records-filter-count")).toHaveCount(0);
    await expect(page.getByText("Synthetic Customer 1", { exact: true })).toBeVisible();
    await expect(page.getByText("Synthetic Customer 2", { exact: true })).toHaveCount(0);
    await assertPageFits(page);

    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(panel).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(panel.getByLabel("Search", { exact: true })).toHaveCount(0);
    if (!mobile) await expect(toggle).toHaveAttribute("aria-controls", "collection-records-filter-panel");
    await aging.click();
    await page.getByRole("option", { name: "D3", exact: true }).click();
    await expect.poll(() => new URLSearchParams(fixture.listRequests.at(-1)).get("agingBuckets")).toBe("D3");
    await expect(page.getByTestId("collection-records-filter-count")).toHaveText("1");
    await assertPageFits(page);
    await testInfo.attach(`filters-open-${theme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });
    if (mobile) await page.keyboard.press("Escape");
    else await toggle.click();
    await expect(panel).not.toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toBeFocused();
    await expect(search).toHaveValue("Synthetic Customer 1");
    const chips = page.getByRole("region", { name: "Active filters", exact: true });
    await expect(chips.getByRole("button", { name: "Remove filter Aging: D3", exact: true })).toBeVisible();

    // Closing is presentation-only: a later search must retain the hidden aging filter.
    await search.fill("Synthetic Customer 2");
    await expect.poll(() => {
      const query = new URLSearchParams(fixture.listRequests.at(-1));
      return query.get("search") === "Synthetic Customer 2" && query.get("agingBuckets") === "D3";
    }).toBe(true);
    await expect(page.getByText("Synthetic Customer 2", { exact: true })).toBeVisible();
    await expect(search).toBeFocused();
    await toggle.click();
    await expect(aging).toContainText("D3");
    await panel.getByRole("button", { name: "Filter", exact: true }).click();
    await expect(panel).not.toBeVisible();
    await expect(toggle).toBeFocused();
    await expect(search).toHaveValue("Synthetic Customer 2");
    await expect(page.getByTestId("collection-records-filter-count")).toHaveText("1");
    await assertPageFits(page);
    await search.scrollIntoViewIfNeeded();
    await testInfo.attach(`filters-collapsed-${theme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });
    expect(fixture.saves).toBe(0);
    expect(fixture.unexpected).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });
}

for (const width of [320, 1280]) test(`Collection advanced filter chips ${width}px expose source, aging, classification and sort while collapsed`, async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width, height: 900 });
  const fixture = await installFixture(page, baseURL, { count: 2, filterSources: true });
  await openRecords(page);
  const mobile = width < 768;
  const suffix = mobile ? "mobile" : "desktop";
  const toggle = page.getByTestId("collection-records-filter-toggle");
  const panel = page.getByRole(mobile ? "dialog" : "region", { name: "Penapis rekod", exact: true });
  const chips = page.getByRole("region", { name: "Active filters", exact: true });
  const select = async (field: string, label: string) => {
    await page.locator(`#collection-records-${field}-${suffix}`).click();
    await page.getByRole("option", { name: label, exact: true }).click();
  };
  await toggle.click();
  await select("source", `${filterSourceName} (2 rows)`);
  await panel.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(panel).not.toBeVisible();
  await expect(page.getByTestId("collection-records-filter-count")).toHaveText("1");
  await expect(chips.getByRole("button", { name: `Remove filter Source: ${filterSourceName}`, exact: true })).toBeVisible();
  await assertPageFits(page);
  await testInfo.attach(`filters-long-source-${width}`, { body: await page.screenshot(), contentType: "image/png" });
  // Source alone must expose a working clear action; the old mobile counter missed it.
  await chips.getByRole("button", { name: "Clear all", exact: true }).click();
  await expect(chips).toHaveCount(0);
  await expect(page.getByTestId("collection-records-filter-count")).toHaveCount(0);
  // Reset may serve the initial unfiltered result from the existing query cache.
  await expect(page.getByText("Synthetic Customer 2", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Search", { exact: true })).toBeFocused();

  await toggle.click();
  await select("source", `${filterSourceName} (2 rows)`);
  await select("aging", "D3");
  await select("classification", "CP");
  await select("sort", "Jumlah: terendah");
  await panel.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(panel).not.toBeVisible();
  await expect(page.getByTestId("collection-records-filter-count")).toHaveText("4");
  for (const label of [`Source: ${filterSourceName}`, "Aging: D3", "Classification: CP", "Sort: Jumlah: terendah"]) {
    await expect(chips.getByRole("button", { name: `Remove filter ${label}`, exact: true })).toBeVisible();
  }
  await expect.poll(() => {
    const query = new URLSearchParams(fixture.listRequests.at(-1));
    return query.get("sourceImportIds") === "polish-source" && query.get("agingBuckets") === "D3"
      && query.get("classifications") === "cp" && query.get("sortBy") === "amount" && query.get("sortDirection") === "asc";
  }).toBe(true);
  await page.getByLabel("Search", { exact: true }).fill("Synthetic Customer 1");
  await expect.poll(() => new URLSearchParams(fixture.listRequests.at(-1)).get("search")).toBe("Synthetic Customer 1");
  await expect(page.getByTestId("collection-records-filter-count")).toHaveText("4");
  await chips.getByRole("button", { name: "Remove filter Aging: D3", exact: true }).click();
  await expect(page.getByTestId("collection-records-filter-count")).toHaveText("3");
  await expect.poll(() => {
    const query = new URLSearchParams(fixture.listRequests.at(-1));
    return !query.has("agingBuckets") && query.get("sourceImportIds") === "polish-source" && query.get("classifications") === "cp";
  }).toBe(true);
  await assertPageFits(page);
  await toggle.click();
  await expect(page.locator(`#collection-records-aging-${suffix}`)).toContainText("Semua aging");
  await expect(page.locator(`#collection-records-source-${suffix}`)).toContainText(filterSourceName);
  await expect(page.locator(`#collection-records-classification-${suffix}`)).toContainText("CP");
  await expect(page.locator(`#collection-records-sort-${suffix}`)).toContainText("Jumlah: terendah");
  await assertPageFits(page);
  await panel.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(panel).not.toBeVisible();
  await expect(toggle).toBeFocused();
  await expect(chips).toHaveCount(0);
  await expect(page.getByLabel("Search", { exact: true })).toHaveValue("");
  await expect(page.getByTestId("collection-records-filter-count")).toHaveCount(0);
  await expect(page.getByText("Synthetic Customer 2", { exact: true })).toBeVisible();
  // A new query proves Reset cleared hidden source/classification/sort as well.
  await page.getByLabel("Search", { exact: true }).fill("Synthetic Customer 2");
  await expect.poll(() => {
    const query = new URLSearchParams(fixture.listRequests.at(-1));
    return query.get("search") === "Synthetic Customer 2" && !query.has("sourceImportIds") && !query.has("agingBuckets") && !query.has("classifications")
      && query.get("sortBy") === "paymentDate" && query.get("sortDirection") === "desc";
  }).toBe(true);
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const width of [390, 1280]) test(`Collection filter disclosure ${width}px keeps invalid dates open for correction`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width, height: 900 });
  const fixture = await installFixture(page, baseURL, { count: 2 });
  await openRecords(page);
  const toggle = page.getByTestId("collection-records-filter-toggle");
  const panel = page.getByRole(width < 768 ? "dialog" : "region", { name: "Penapis rekod", exact: true });
  const chooseDay = async (id: string, day: string) => {
    await page.getByTestId(id).click();
    await page.getByRole("grid", { name: "October 2026", exact: true }).getByRole("gridcell", { name: day, exact: true }).click();
  };
  await toggle.click();
  await chooseDay("collection-records-from-date", "5");
  await chooseDay("collection-records-to-date", "4");
  await panel.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(page.getByText("From Date cannot be later than To Date.", { exact: true })).toBeVisible();
  await expect(panel).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await chooseDay("collection-records-from-date", "3");
  await panel.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(panel).not.toBeVisible();
  await expect(toggle).toBeFocused();
  await expect(page.getByTestId("collection-records-filter-count")).toHaveText("2");
  await expect(page.getByText("Synthetic Customer 1", { exact: true })).toBeVisible();
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("Collection filter disclosure keyboard nesting and responsive handoff retain state", async ({ page, baseURL }) => {
  const fixture = await installFixture(page, baseURL, { count: 2 });
  await openRecords(page);
  const toggle = page.getByTestId("collection-records-filter-toggle");
  const desktopPanel = page.getByRole("region", { name: "Penapis rekod", exact: true });
  const mobilePanel = page.getByRole("dialog", { name: "Penapis rekod", exact: true });
  await toggle.click();
  const date = page.getByTestId("collection-records-from-date");
  await date.click();
  await expect(page.getByRole("grid")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("grid")).toHaveCount(0);
  await expect(desktopPanel).toBeVisible();
  await expect(date).toBeFocused();
  const aging = page.locator("#collection-records-aging-desktop");
  await aging.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(desktopPanel).toBeVisible();
  await expect(aging).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(desktopPanel).not.toBeVisible();
  await expect(toggle).toBeFocused();
  await page.getByLabel("Search", { exact: true }).fill("Synthetic Customer 1");
  await toggle.click();
  await aging.click();
  await page.getByRole("option", { name: "D3", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(mobilePanel).toBeVisible();
  await expect(page.locator("#collection-records-aging-mobile")).toContainText("D3");
  await expect(mobilePanel.getByLabel("Search", { exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(mobilePanel).toHaveCount(0);
  await expect(desktopPanel).toBeVisible();
  await expect(page.locator("body")).toHaveCSS("pointer-events", "auto");
  await expect(aging).toContainText("D3");
  await toggle.click();
  await expect(page.getByLabel("Search", { exact: true })).toHaveValue("Synthetic Customer 1");
  await expect(page.getByTestId("collection-records-filter-count")).toHaveText("1");
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const theme of ["light", "dark"] as const) for (const width of [1366, 1024, 768]) test(`Collection record modes ${theme} fit ${width}px and retain identifiers and receipt actions`, async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width, height: 900 });
  const fixture = await installFixture(page, baseURL, { count: 1, receipts: 2, theme });
  await openRecords(page);
  await expect(page.getByLabel("Search", { exact: true })).toBeVisible();
  const modes = page.getByRole("group", { name: "Paparan rekod", exact: true });
  const compact = modes.getByRole("button", { name: "Ringkas", exact: true });
  const full = modes.getByRole("button", { name: "Lengkap", exact: true });
  const table = page.getByRole("table", { name: "Collection records", exact: true });
  await expect(compact).toHaveAttribute("aria-pressed", "true");
  await expect(full).toHaveAttribute("aria-pressed", "false");
  await expect(table.getByRole("columnheader")).toHaveCount(8);
  await expect(table.getByRole("columnheader", { name: "No. kad pengenalan", exact: true })).toHaveCount(0);
  const sourceFilename = "Synthetic source with long descriptive name.xlsx";
  await expect(table.getByText(sourceFilename, { exact: true })).toHaveCount(0);
  const row = table.locator("tbody tr").first();
  for (const value of ["Synthetic Customer 1", "SYNTHETIC-ACCOUNT-1", "00009007199254740993", nickname]) {
    await expect(row.getByText(value, { exact: true })).toBeVisible();
  }
  const receipt = row.getByRole("button", { name: "Lihat 2 resit untuk Synthetic Customer 1", exact: true });
  await expect(receipt).toBeVisible();
  for (const field of [...await row.locator("dd").all(), receipt]) {
    const lineCount = await field.evaluate((element) => {
      const text = Array.from(element.childNodes).find((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      if (!text) throw new Error("Missing visible field text");
      const range = document.createRange();
      range.selectNodeContents(text);
      return range.getClientRects().length;
    });
    expect(lineCount).toBe(1);
  }
  await expect(row.getByRole("button", { name: "Actions for record 1", exact: true })).toBeVisible();
  const amount = row.getByRole("cell", { name: /^(?:RM\s*)?1,250\.00$/ });
  await expect(amount).not.toHaveClass(/text-success/);
  await expect(amount).toHaveClass(/\btext-foreground\b/);
  const foreground = await amount.evaluate((element) => {
    const probe = document.createElement("span");
    probe.style.color = "hsl(var(--foreground))";
    element.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(amount).toHaveCSS("color", foreground);
  const compactWidth = await table.evaluate((element) => element.getBoundingClientRect().width);
  await assertPageFits(page);
  if (width === 1366) {
    await table.scrollIntoViewIfNeeded();
    await testInfo.attach(`records-compact-${theme}`, {
      body: await page.screenshot(), contentType: "image/png",
    });
  }
  // Exercise the selector with keyboard input as well as its pressed semantics.
  await full.focus();
  await page.keyboard.press("Enter");
  await expect(full).toHaveAttribute("aria-pressed", "true");
  await expect(compact).toHaveAttribute("aria-pressed", "false");
  await expect(table.getByRole("columnheader")).toHaveCount(18);
  for (const heading of ["No. kad pengenalan", "Telefon pelanggan", "Jumlah perlu dibayar", "Prinsipal bil (OSP)", "Status CP", "Tempoh tunggakan", "Padanan", "Fail sumber"]) {
    await expect(table.getByRole("columnheader", { name: heading, exact: true })).toHaveCount(1);
  }
  await expect(row.getByText("880101105432", { exact: true })).toHaveCount(1);
  await expect(row.getByText("0123456789", { exact: true })).toHaveCount(1);
  await expect(row.getByText(sourceFilename, { exact: true })).toBeVisible();
  expect(await table.evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThan(compactWidth);
  await assertPageFits(page);
  await compact.click();
  await expect(table.getByRole("columnheader")).toHaveCount(8);
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const { width, theme } of [
  { width: 1024, theme: "light" }, { width: 1366, theme: "dark" }, { width: 1920, theme: "light" },
] as const) {
  test(`Collection desktop amount and nickname fit on one line at ${width}px`, async ({ page, baseURL }, testInfo) => {
    const staff = "SW.SYNTHETIC_COLLECTOR_1332";
    await page.setViewportSize({ width, height: 900 });
    await installFixture(page, baseURL, { count: 1, theme, recordOverrides: { amount: "999999999999.99", collectionStaffNickname: staff } });
    await openRecords(page);
    if (width === 1920) await page.evaluate(() => { document.documentElement.style.fontSize = "125%"; });
    const records = page.getByRole("table", { name: "Collection records", exact: true });
    for (const mode of ["compact", "full", "all"] as const) {
      if (mode === "full") await page.getByRole("button", { name: "Lengkap", exact: true }).click();
      if (mode === "all") await page.getByRole("button", { name: "View All", exact: true }).click();
      const table = mode === "all" ? page.getByRole("dialog").getByRole("table") : records;
      const amount = table.getByRole("cell", { name: /999,999,999,999\.99/ });
      await expect(amount).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      for (const cell of [amount, table.getByRole("cell", { name: staff, exact: true })]) {
        await cell.evaluate((el) => el.scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" }));
        const metrics = await cell.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const text = range.getBoundingClientRect();
          const bounds = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return {
            lines: range.getClientRects().length,
            insetLeft: text.left - bounds.left - parseFloat(style.paddingLeft),
            insetRight: bounds.right - parseFloat(style.paddingRight) - text.right,
            relativeSize: parseFloat(style.fontSize) / parseFloat(getComputedStyle(document.documentElement).fontSize),
          };
        });
        expect(metrics.lines, mode).toBe(1);
        expect(metrics.insetLeft, mode).toBeGreaterThanOrEqual(-1);
        expect(metrics.insetRight, mode).toBeGreaterThanOrEqual(-1);
        expect(metrics.relativeSize, mode).toBeCloseTo(13 / 16);
      }
      if (mode === "compact") {
        const scroll = table.locator("..");
        await scroll.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
        await scroll.screenshot({ path: testInfo.outputPath("compact-values.png") });
        const number = await bounds(table.locator("tbody .collection-records-table-number"));
        const customer = await bounds(table.locator("tbody .collection-records-table-identity"));
        expect(Math.abs(customer.x - number.x - number.width)).toBeLessThan(2);
      }
      await assertPageFits(page);
    }
  });
}

test("Collection desktop keeps the whole payment readable when scrolling past its column", async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 1024, height: 850 });
  await installFixture(page, baseURL, { count: 4, receipts: 2, recordOverrides: {
    amount: "999999999999.99", collectionStaffNickname: "SW.SYNTHETIC_COLLECTOR_1332",
  } });
  await openRecords(page);
  for (const mode of ["compact", "full", "all"] as const) {
    if (mode === "full") await page.getByRole("button", { name: "Lengkap", exact: true }).click();
    if (mode === "all") {
      // Hold the dialog at its opening scale until the table has measured its columns.
      const stylesheet = "/qa-view-all-opening-scale.css";
      await page.route(stylesheet, route => route.fulfill({
        contentType: "text/css",
        body: '[role="dialog"][data-state="open"] { scale: 0.95; }',
      }));
      const openingScale = await page.addStyleTag({ url: stylesheet });
      await page.getByRole("button", { name: "View All", exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCSS("scale", "0.95");
      await expect(page.getByRole("dialog").getByRole("table")).toHaveAttribute("data-amount-can-pin", "");
      await openingScale.evaluate(style => style.remove());
    }
    const table = mode === "all" ? page.getByRole("dialog").getByRole("table") : page.getByRole("table", { name: "Collection records" });
    const row = table.locator("tbody tr").first();
    const amount = row.getByRole("cell", { name: /999,999,999,999\.99/ });
    const identity = row.locator(".collection-records-table-identity");
    const pinned = identity.locator("[aria-hidden=true]").filter({ hasText: /999,999,999,999\.99/ });
    const scroll = table.locator("..");
    await expect(amount).toBeVisible();
    const revealAmount = () => scroll.evaluate((el) => {
      const cell = el.querySelector("td.collection-records-table-amount")!;
      const name = el.querySelector("td.collection-records-table-identity")!;
      el.scrollLeft += cell.getBoundingClientRect().left - name.getBoundingClientRect().right - 4;
    });
    await revealAmount();
    await expect(amount).toHaveCSS("opacity", "1");
    await expect(pinned).toBeHidden();
    const unpinnedHeight = (await bounds(row)).height;
    await scroll.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
    await expect(pinned).toBeVisible();
    await expect(amount).toHaveCSS("opacity", "0");
    expect((await bounds(row)).height).toBeCloseTo(unpinnedHeight, 0);
    const fits = await pinned.evaluate((el) => {
      const text = document.createRange();
      text.selectNodeContents(el);
      const box = el.getBoundingClientRect();
      return text.getClientRects().length === 1 && text.getBoundingClientRect().right <= box.right + 1;
    });
    expect(fits).toBe(true);
    if (mode === "compact") await scroll.screenshot({ path: testInfo.outputPath("pinned-amount.png") });
    await revealAmount();
    await expect(amount).toHaveCSS("opacity", "1");
    await expect(pinned).toBeHidden();
  }
});

for (const locale of ["ms", "en"] as const) {
  test(`Collection table headings follow the saved ${locale} language in all desktop views`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width: 1100, height: 850 });
    await installFixture(page, baseURL, { count: 2, receipts: 2, theme: locale === "ms" ? "light" : "dark" });
    await page.addInitScript((language) => localStorage.setItem("sqr.auth.locale", language), locale);
    await openRecords(page);
    const receiptName = locale === "ms" ? "Lihat 2 resit untuk Synthetic Customer 1" : "View 2 receipts for Synthetic Customer 1";
    await expect(page.getByRole("button", { name: receiptName, exact: true })).toHaveText(locale === "ms" ? "2 resit" : "2 receipts");
    const identifiers = page.getByRole("table").locator("dl").first();
    await expect(identifiers.locator("dt")).toHaveText(locale === "ms" ? ["Kad", "Akaun"] : ["Card", "Account"]);
    const [card, account] = await identifiers.locator("dd").all();
    expect((await bounds(card!)).x).toBeCloseTo((await bounds(account!)).x, 0);
    expect((await bounds(account!)).y - (await bounds(card!)).y).toBeLessThan(32);
    const compact = locale === "ms"
      ? ["No.", "Nama pelanggan", "Kad / Akaun", "Jumlah", "Tarikh bayaran", "Resit", "Nama panggilan staf", "Tindakan"]
      : ["No.", "Customer Name", "Card / Account", "Amount", "Payment date", "Receipt", "Staff Nickname", "Actions"];
    const full = locale === "ms"
      ? ["No.", "Nama pelanggan", "Nombor kad", "Nombor akaun", "Jumlah", "Tarikh bayaran", "Resit", "No. kad pengenalan", "Telefon pelanggan", "Kelompok", "Jumlah perlu dibayar", "Prinsipal bil (OSP)", "Status CP", "Tempoh tunggakan", "Padanan", "Nama panggilan staf", "Fail sumber", "Tindakan"]
      : ["No.", "Customer Name", "Card Number", "Account Number", "Amount", "Payment date", "Receipt", "IC Number", "Customer Phone Number", "Batch", "Total due", "Billing Principal (OSP)", "CP Status", "Aging", "Match", "Staff Nickname", "Source File", "Actions"];
    const headers = page.getByRole("table", { name: "Collection records", exact: true }).getByRole("columnheader");
    await expect(headers).toHaveText(compact);
    const pageSize = locale === "ms" ? "Rekod setiap halaman" : "Records per page";
    const range = locale === "ms" ? "1–2 daripada 2 rekod" : "Showing 1–2 of 2 records";
    await expect(page.getByLabel(pageSize, { exact: true })).toHaveValue("50");
    await expect(page.getByText(range, { exact: true })).toBeVisible();
    await page.getByRole("table", { name: "Collection records", exact: true }).locator("..").screenshot({ path: testInfo.outputPath("compact-headings.png") });
    await page.getByRole("button", { name: "Lengkap", exact: true }).click();
    await expect(headers).toHaveText(full);
    await page.getByRole("button", { name: "View All", exact: true }).click();
    await expect(page.getByRole("dialog").getByRole("columnheader")).toHaveText(full.slice(0, -1));
    await expect(page.getByRole("dialog").getByLabel(pageSize, { exact: true })).toHaveValue("10");
    await expect(page.getByRole("dialog").getByText(range, { exact: true })).toBeVisible();
  });
}

for (const locale of ["ms", "en"] as const) test(`Collection names open the selected read-only row in ${locale} even with duplicate names`, async ({ page, baseURL }) => {
  const en = locale === "en";
  await page.addInitScript(value => localStorage.setItem("sqr.auth.locale", value), locale);
  const name = "Synthetic Customer";
  const fixture = await installFixture(page, baseURL, {
    count: 2, role: "manager", recordOverrides: {
      customerName: name, cardNumber: "••••0993", sourceFilename: "", icNumber: "", cpStatus: "unverified",
    },
  });
  await openRecords(page);
  const triggers = page.getByRole("button", { name, exact: true });
  await expect(triggers).toHaveCount(2);
  await triggers.nth(1).press("Space");
  const dialog = page.getByRole("dialog", { name, exact: true });
  await expect(dialog.getByText("SYNTHETIC-ACCOUNT-2", { exact: true })).toBeVisible();
  await expect(dialog.getByText("••••0993", { exact: true })).toBeVisible();
  await expect(dialog).not.toContainText("SYNTHETIC-ACCOUNT-1");
  const previous = dialog.getByRole("button", { name: en ? "Previous record" : "Rekod sebelumnya" });
  const next = dialog.getByRole("button", { name: en ? "Next record" : "Rekod seterusnya" });
  await expect(dialog.getByText(en ? "Record 2 of 2" : "Rekod 2 daripada 2", { exact: true })).toBeAttached();
  await expect(next).toBeDisabled();
  await previous.press("Enter");
  await expect(dialog.getByText("SYNTHETIC-ACCOUNT-1", { exact: true })).toBeVisible();
  await expect(previous).toBeDisabled();
  await expect(dialog.getByRole("button")).toHaveCount(3);
  await expect(dialog.getByText(en ? "No receipts" : "Tiada resit", { exact: true })).toBeVisible();
  await expect(dialog.getByText(en ? "Unverified" : "Belum disahkan", { exact: true })).toBeVisible();
  await expect(dialog.getByText(en ? "Source not recorded" : "Sumber tidak direkodkan", { exact: true })).toBeVisible();
  const icNumber = dialog.getByText(en ? "IC Number" : "No. kad pengenalan", { exact: true }).locator("+ dd");
  await expect(icNumber).toHaveText(en ? "No information" : "Tiada maklumat");
  await page.keyboard.press("Escape");
  await expect(triggers.nth(0)).toBeFocused();
  expect(fixture.mutations).toEqual([]);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const width of [390, 1366]) {
  test(`Collection popup navigation follows the filtered cursor and returns focus at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    const fixture = await installFixture(page, baseURL, { count: 52, paginate: true, theme: width === 390 ? "dark" : "light" });
    await openRecords(page);
    await page.getByLabel("Search", { exact: true }).fill("Synthetic Customer");
    await expect.poll(() => fixture.listRequests.some((q) => new URLSearchParams(q).get("search") === "Synthetic Customer")).toBe(true);
    await page.getByRole("button", { name: "Synthetic Customer 50", exact: true }).click();
    const forward = page.getByRole("button", { name: "Rekod seterusnya", exact: true });
    const back = page.getByRole("button", { name: "Rekod sebelumnya", exact: true });
    const position = page.getByRole("dialog").getByText("50 / 52", { exact: true });
    await expect(position).toBeVisible();
    fixture.failLists = true;
    await forward.click();
    await expect(page.getByText("Failed to Load Records").first()).toBeVisible();
    await expect(forward).toBeEnabled();
    await expect(page.getByRole("dialog", { name: "Synthetic Customer 50", exact: true })).toBeVisible();
    await expect(position).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Failed to Load Records", { exact: true })).toBeHidden();
    fixture.failLists = false;
    await forward.click();
    await expect(page.getByRole("dialog", { name: "Synthetic Customer 51", exact: true })).toBeVisible();
    await back.click();
    await expect(page.getByRole("dialog", { name: "Synthetic Customer 50", exact: true })).toBeVisible();
    await forward.click();
    await forward.press("Enter");
    const last = page.getByRole("dialog", { name: "Synthetic Customer 52", exact: true });
    await expect(last).toBeVisible();
    const counter = last.getByText("52 / 52", { exact: true });
    await expect(counter).toBeVisible();
    await expect(forward).toBeDisabled();
    await expect(forward).toBeFocused();
    await forward.hover({ force: true });
    const indicator = forward.locator("span[aria-hidden]");
    await expect(indicator).toHaveCSS("outline-style", "solid");
    await expect(indicator).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(forward).toHaveCSS("outline-style", "none");
    const [prevBox, nextBox, countBox, indicatorBox] = await Promise.all([
      bounds(back), bounds(forward), bounds(counter), bounds(indicator),
    ]);
    expect(indicatorBox.width).toBe(24);
    for (const box of [prevBox, nextBox]) {
      expect(box.width).toBe(width === 390 ? 44 : 28);
      expect(box.height).toBe(box.width);
      expect(Math.abs(box.y + box.height / 2 - countBox.y - countBox.height / 2)).toBeLessThan(2);
    }
    const leftGap = countBox.x - (prevBox.x + prevBox.width);
    const rightGap = nextBox.x - (countBox.x + countBox.width);
    expect(leftGap).toBeGreaterThanOrEqual(width === 390 ? 8 : 12);
    expect(rightGap).toBeCloseTo(leftGap, 0);
    await expect(last.getByText("SYNTHETIC-ACCOUNT-52", { exact: true })).toBeVisible();
    expect(new URLSearchParams(fixture.listRequests.at(-1)).get("search")).toBe("Synthetic Customer");
    await last.screenshot({ path: testInfo.outputPath("record-navigation.png") });
    await last.getByRole("button", { name: "Tutup", exact: true }).click();
    await expect(page.getByRole("button", { name: "Synthetic Customer 52", exact: true })).toBeFocused();
    await page.getByLabel("Search", { exact: true }).fill("Customer 1");
    await page.getByRole("button", { name: "Synthetic Customer 1", exact: true }).click();
    await forward.click();
    const nextMatch = page.getByRole("dialog", { name: "Synthetic Customer 10", exact: true });
    await expect(nextMatch).toBeVisible();
    await expect(nextMatch.getByText("2 / 11", { exact: true })).toBeVisible();
    await nextMatch.getByRole("button", { name: "Tutup", exact: true }).click();
    await expect(page.getByRole("button", { name: "Synthetic Customer 10", exact: true })).toBeFocused();
    expect(fixture.mutations).toEqual([]);
  });
}

test("Collection popup navigation crosses pages inside View All and returns to its own list", async ({ page, baseURL }, testInfo) => {
  const fixture = await installFixture(page, baseURL, { count: 12, paginate: true, receipts: 1 });
  await openRecords(page);
  await page.getByRole("button", { name: "View All", exact: true }).click();
  const list = page.getByRole("dialog", { name: "Senarai Penuh Rekod Collection", exact: true });
  await expect(list.locator(".table-scroll-frame")).toHaveCSS("overflow-x", "clip");
  await list.getByRole("button", { name: "Synthetic Customer 10", exact: true }).click();
  const next = page.getByRole("button", { name: "Rekod seterusnya", exact: true });
  fixture.failLists = true;
  await next.click();
  await expect(page.getByText("Failed to Load Full Records").first()).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Synthetic Customer 10", exact: true })).toBeVisible();
  await expect(next).toBeEnabled();
  // Dismiss the error notification before exercising the nested dialogs' Escape order.
  await page.keyboard.press("Escape");
  fixture.failLists = false;
  fixture.holdLists = true;
  try {
    await next.click();
    const pending = page.getByRole("dialog", { name: "Synthetic Customer 10", exact: true });
    await expect(next).toBeDisabled();
    await expect(pending.getByText("10 / 12", { exact: true })).toBeVisible();
  } finally {
    fixture.release();
  }
  const details = page.getByRole("dialog", { name: "Synthetic Customer 11", exact: true });
  await expect(details.getByText("11 / 12", { exact: true })).toBeVisible();
  const viewport = page.viewportSize()!;
  const previous = details.getByRole("button", { name: "Rekod sebelumnya", exact: true });
  for (const width of [viewport.width, 320]) {
    await page.setViewportSize({ width, height: viewport.height });
    await next.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(previous).toBeFocused();
    const [left, count, right] = await Promise.all([
      bounds(previous), bounds(details.getByText("11 / 12", { exact: true })), bounds(next),
    ]);
    const minGap = width === 320 ? 8 : 12;
    expect(count.x - left.x - left.width).toBeGreaterThanOrEqual(minGap);
    expect(right.x - count.x - count.width).toBeGreaterThanOrEqual(minGap);
    await details.screenshot({ path: testInfo.outputPath(`view-all-navigation-${width}.png`) });
  }
  await page.setViewportSize(viewport);
  const receipt = details.getByRole("button", { name: "Lihat resit", exact: true });
  await receipt.click();
  const preview = await expectReceiptImage(page);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(receipt).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(list.getByRole("button", { name: "Synthetic Customer 11", exact: true })).toBeFocused();
});

test("Collection record modes preserve filtered page, totals and export scope without refetching", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const fixture = await installFixture(page, baseURL, { count: 60, paginate: true });
  await openRecords(page);
  const table = page.getByRole("table", { name: "Collection records", exact: true });
  await expect(table.locator("tbody tr")).toHaveCount(50);
  await page.getByLabel("Search", { exact: true }).fill("Synthetic");
  await expect.poll(() => fixture.listRequests.some((query) => new URLSearchParams(query).get("search") === "Synthetic")).toBe(true);
  await expect(page.getByRole("button", { name: "Seterusnya", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Seterusnya", exact: true }).click();
  await expect(table.getByText("Synthetic Customer 51", { exact: true })).toBeVisible();
  await expect(table.locator("tbody tr")).toHaveCount(10);
  await expect(page.getByText("Halaman 2 / 2", { exact: true })).toBeVisible();
  const requests = fixture.listRequests.length;
  const totalsPanel = page.locator("dl").filter({ has: page.getByText("Total Records", { exact: true }) });
  const totals = await totalsPanel.locator("dd").allTextContents();
  const exportScope = await page.getByTestId("collection-records-export-scope").textContent();
  const modes = page.getByRole("group", { name: "Paparan rekod", exact: true });
  await modes.getByRole("button", { name: "Lengkap", exact: true }).click();
  await expect(table.getByRole("columnheader")).toHaveCount(18);
  await expect(page.getByText("Halaman 2 / 2", { exact: true })).toBeVisible();
  await expect(table.getByRole("button", { name: "Actions for record 51", exact: true })).toBeVisible();
  await expect(page.getByLabel("Search", { exact: true })).toHaveValue("Synthetic");
  expect(await totalsPanel.locator("dd").allTextContents()).toEqual(totals);
  expect(await page.getByTestId("collection-records-export-scope").textContent()).toBe(exportScope);
  // A mode switch must remain presentation-only even after the filter debounce window.
  await page.waitForTimeout(450);
  expect(fixture.listRequests.length).toBe(requests);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(modes).toHaveCount(0);
  await expect(page.getByTestId("collection-records-page").locator("article")).toHaveCount(10);
  await page.setViewportSize({ width: 1366, height: 900 });
  await expect(modes.getByRole("button", { name: "Lengkap", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(table.getByRole("columnheader")).toHaveCount(18);
  await expect(page.getByText("Halaman 2 / 2", { exact: true })).toBeVisible();
  await modes.getByRole("button", { name: "Ringkas", exact: true }).click();
  await expect(table.getByRole("columnheader")).toHaveCount(8);
  expect(fixture.listRequests.length).toBe(requests);
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("Collection record empty recovery clears only search before resetting other filters", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const fixture = await installFixture(page, baseURL, { count: 60, paginate: true });
  await openRecords(page);
  const table = page.getByRole("table", { name: "Collection records", exact: true });
  await expect(table.locator("tbody tr")).toHaveCount(50);
  await page.getByRole("button", { name: "Seterusnya", exact: true }).click();
  await expect(table.getByText("Synthetic Customer 51", { exact: true })).toBeVisible();
  const search = page.getByLabel("Search", { exact: true });
  await search.fill("No synthetic customer matches this search");
  const empty = page.getByTestId("collection-records-empty-state");
  await expect(empty.getByText("Tiada rekod sepadan", { exact: true })).toBeVisible();
  await expect(empty.getByRole("button", { name: "Kosongkan carian", exact: true })).toBeVisible();
  await expect(empty.getByRole("button", { name: "Reset penapis", exact: true })).toHaveCount(0);
  await page.getByTestId("collection-records-filter-toggle").click();
  const aging = page.locator("#collection-records-aging-desktop");
  await aging.click();
  await page.getByRole("option", { name: "D4", exact: true }).click();
  await expect.poll(() => fixture.listRequests.some((query) => new URLSearchParams(query).get("agingBuckets") === "D4")).toBe(true);
  await expect(empty.getByRole("button", { name: "Reset penapis", exact: true })).toBeVisible();
  await empty.getByRole("button", { name: "Kosongkan carian", exact: true }).click();
  await expect(search).toHaveValue("");
  await expect(aging).toContainText("D4");
  await expect.poll(() => {
    const query = new URLSearchParams(fixture.listRequests.at(-1));
    return query.get("agingBuckets") === "D4" && !query.has("search");
  }).toBe(true);
  await expect(empty.getByText("Tiada rekod sepadan", { exact: true })).toBeVisible();
  await expect(empty.getByRole("button", { name: "Kosongkan carian", exact: true })).toHaveCount(0);
  await empty.getByRole("button", { name: "Reset penapis", exact: true }).click();
  if (!(await aging.isVisible())) await page.getByTestId("collection-records-filter-toggle").click();
  await expect(aging).toContainText("Semua aging");
  await expect(table.getByText("Synthetic Customer 1", { exact: true })).toBeVisible();
  await expect(table.locator("tbody tr")).toHaveCount(50);
  await expect(page.getByText("Halaman 1 / 2", { exact: true })).toBeVisible();
  await expect(empty).toHaveCount(0);
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("Collection record empty recovery stays reachable on mobile without a mode switch", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = await installFixture(page, baseURL, { count: 1 });
  await openRecords(page);
  await expect(page.getByTestId("collection-records-page").locator("article")).toHaveCount(1);
  await page.getByLabel("Search", { exact: true }).fill("No matching customer");
  const empty = page.getByTestId("collection-records-empty-state");
  await expect(empty.getByText("Tiada rekod sepadan", { exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Paparan rekod", exact: true })).toHaveCount(0);
  const clear = empty.getByRole("button", { name: "Kosongkan carian", exact: true });
  await expect(clear).toBeVisible();
  expect((await bounds(clear)).height).toBeGreaterThanOrEqual(44);
  await assertPageFits(page);
  await clear.click();
  await expect(page.getByTestId("collection-records-page").locator("article")).toHaveCount(1);
  await expect(empty).toHaveCount(0);
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("Collection record load failure offers retry without claiming that no records exist", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  const fixture = await installFixture(page, baseURL, { count: 1 });
  fixture.failLists = true;
  await openRecords(page);
  await expect(page.getByText("Rekod tidak dapat dimuatkan", { exact: true })).toBeVisible();
  await expect(page.getByText("Tiada rekod untuk dipaparkan", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Tiada rekod sepadan", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Kosongkan carian", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reset penapis", exact: true })).toHaveCount(0);
  fixture.failLists = false;
  await page.getByRole("button", { name: "Cuba semula", exact: true }).click();
  await expect(page.getByRole("table", { name: "Collection records", exact: true })
    .getByText("Synthetic Customer 1", { exact: true })).toBeVisible();
  await expect(page.getByText("Rekod tidak dapat dimuatkan", { exact: true })).toHaveCount(0);
  expect(fixture.listRequests.length).toBeGreaterThanOrEqual(2);
  // Retrying unchanged filters must not swallow the next automatic search.
  const search = page.getByLabel("Search", { exact: true });
  await search.fill("No matching customer after retry");
  await expect(page.getByText("Tiada rekod sepadan", { exact: true })).toBeVisible();
  await expect.poll(() => new URLSearchParams(fixture.listRequests.at(-1)).get("search"))
    .toBe("No matching customer after retry");
  await page.getByRole("button", { name: "Kosongkan carian", exact: true }).click();
  await expect(search).toHaveValue("");
  await expect(page.getByRole("table", { name: "Collection records", exact: true })
    .getByText("Synthetic Customer 1", { exact: true })).toBeVisible();
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const theme of ["light", "dark"] as const) {
  test(`Collection desktop actions leave the payment date readable in ${theme} mode`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width: 1100, height: 850 });
    await installFixture(page, baseURL, { theme, count: 20, receipts: 2 });
    if (theme === "dark") await page.addInitScript(() => localStorage.setItem("sqr.auth.locale", "en"));
    await openRecords(page);
    const table = page.getByRole("table", { name: "Collection records", exact: true });
    const row = table.locator("tbody tr").first();
    const action = row.getByRole("button", { name: "Actions for record 1", exact: true });
    const label = action.getByText("Actions", { exact: true });
    await expect(action).toHaveAccessibleDescription("Synthetic Customer 1");
    await expect(label).toBeHidden();
    const target = await bounds(action);
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
    const date = row.getByText("04/10/2026", { exact: true });
    const dateRight = await date.evaluate((element) => {
      const text = document.createRange();
      text.selectNodeContents(element);
      return text.getBoundingClientRect().right;
    });
    expect(dateRight).toBeLessThanOrEqual((await bounds(action.locator(".."))).x);
    const receipt = row.getByRole("button", {
      name: theme === "dark" ? "View 2 receipts for Synthetic Customer 1" : "Lihat 2 resit untuk Synthetic Customer 1",
      exact: true,
    });
    await table.locator("..").scrollIntoViewIfNeeded();
    const isClear = () => receipt.evaluate((button) => {
      const box = button.getBoundingClientRect();
      const viewport = button.closest("table")!.parentElement!;
      const left = viewport.getBoundingClientRect().left + viewport.clientLeft;
      const centerY = (box.top + box.bottom) / 2;
      return box.left - 4 >= left && box.right + 4 <= left + viewport.clientWidth
        && [box.left + 2, box.right - 2].every(x => button.contains(document.elementFromPoint(x, centerY)));
    });
    // The right-hand action cell used to paint over the end of the receipt button.
    expect(await isClear()).toBe(true);
    await row.getByRole("button", { name: "Synthetic Customer 1", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(receipt).toBeFocused();
    expect(await isClear()).toBe(true);
    await testInfo.attach("compact-actions", { body: await table.locator("..").screenshot({ path: testInfo.outputPath("compact-actions.png") }), contentType: "image/png" });
    await page.keyboard.press("Tab");
    await expect(action).toBeFocused();
    await action.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Edit", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(action).toBeFocused();
    await action.press("Shift+Tab");
    await expect(receipt).toBeFocused();
    expect(await isClear()).toBe(true);
    await page.getByRole("button", { name: "Lengkap", exact: true }).click();
    await row.getByRole("button", { name: "Synthetic Customer 1", exact: true }).press("Tab");
    await expect(receipt).toBeFocused();
    expect(await isClear()).toBe(true);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect(label).toBeVisible();
  });
}

for (const theme of ["light", "dark"] as const) for (const viewport of [{ width: 1366, height: 768 }, { width: 1024, height: 600 }]) test(`Collection polish ${theme} ${viewport.width}x${viewport.height} pins identity/actions and one vertical header`, async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize(viewport);
  const fixture = await installFixture(page, baseURL, { theme });
  await openRecords(page);
  await page.getByRole("group", { name: "Paparan rekod", exact: true }).getByRole("button", { name: "Lengkap", exact: true }).click();
  const scroll = page.locator(".collection-records-table-scroll");
  await expect(scroll.locator("tbody tr")).toHaveCount(20);
  await expect(scroll.locator("..")).toHaveCSS("overflow-x", "clip");
  await scroll.scrollIntoViewIfNeeded();
  const customer = scroll.locator("tbody .collection-records-table-identity").first();
  const number = scroll.locator("tbody .collection-records-table-number").first();
  const actions = scroll.locator("tbody .collection-records-table-actions").first();
  await scroll.focus();
  await pageDownAndWaitForScrollEnd(scroll);
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(await scroll.evaluate((element) => element.scrollLeft)).toBe(0);
  await scroll.press("Home");
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBe(0);
  await scroll.evaluate((element) => { element.scrollLeft = 500; });
  const numberBounds = await bounds(number);
  expect(Math.abs(numberBounds.x - (await bounds(scroll)).x)).toBeLessThan(3);
  expect(Math.abs((await bounds(customer)).x - numberBounds.x - numberBounds.width)).toBeLessThan(2);
  const actionBounds = await bounds(actions);
  // Classic scrollbars occupy space beside the pinned action column.
  const contentRight = await scroll.evaluate((node) => node.getBoundingClientRect().left + node.clientLeft + node.clientWidth);
  if (viewport.width === 1024) {
    await expect(actions).toHaveCSS("position", "static");
    expect(actionBounds.x).toBeGreaterThan(contentRight);
  } else {
    expect(Math.abs(actionBounds.x + actionBounds.width - contentRight)).toBeLessThan(3);
  }
  const header = scroll.getByRole("columnheader", { name: "Nama pelanggan", exact: true });
  const headerTop = (await bounds(header)).y;
  await scroll.evaluate((element) => { element.scrollTop = 220; });
  await expect.poll(async () => Math.abs((await bounds(header)).y - headerTop)).toBeLessThan(2);
  const numberHeader = await bounds(scroll.getByRole("columnheader", { name: "No.", exact: true }));
  expect(Math.abs(numberHeader.y - headerTop)).toBeLessThan(2);
  expect(Math.abs(numberHeader.x - numberBounds.x)).toBeLessThan(2);
  expect(Math.abs((await bounds(header)).x - numberHeader.x - numberHeader.width)).toBeLessThan(2);
  expect(await scroll.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  expect(await scroll.evaluate((element) => [...element.querySelectorAll("div")].filter((child) => {
    const style = getComputedStyle(child);
    return /auto|scroll/.test(style.overflowY) && child.scrollHeight > child.clientHeight;
  }).length)).toBe(0);
  await assertPageFits(page);
  await testInfo.attach(`records-${theme}-${viewport.width}x${viewport.height}-scrolled`, { body: await page.screenshot({ path: testInfo.outputPath("scrolled.png") }), contentType: "image/png" });
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const state of ["single", "empty", "loading"] as const) test(`Collection polish ${state} records avoid a fixed empty table height`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const fixture = await installFixture(page, baseURL, { count: state === "empty" ? 0 : 1, loading: state === "loading" });
  try {
    await openRecords(page);
    const scroll = page.locator(".collection-records-table-scroll");
    const exportButton = page.getByRole("button", { name: "Export", exact: true });
    const exportScope = page.getByTestId("collection-records-export-scope");
    const exportReason = page.getByTestId("collection-records-export-disabled-reason");
    await expect(exportScope).toBeVisible();
    await expect(exportScope).toContainText(/all pages/i);
    await expect(exportScope).toContainText(/filters last applied/i);
    if (state === "single") {
      await expect(scroll).toBeVisible();
      await expect(scroll.getByText("Synthetic Customer 1", { exact: true })).toBeVisible();
      expect((await bounds(scroll)).height).toBeLessThan(300);
      expect(await scroll.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true);
    } else {
      const status = state === "loading"
        ? page.getByRole("status").filter({ hasText: "Loading records..." })
        : page.getByTestId("collection-records-empty-state");
      await expect(status).toBeVisible();
      expect((await bounds(status)).height).toBeLessThan(160);
      await expect(scroll).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Kosongkan carian", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Reset penapis", exact: true })).toHaveCount(0);
      if (state === "empty") await expect(status.getByText("Tiada rekod untuk dipaparkan", { exact: true })).toBeVisible();
    }
    if (state === "loading") {
      await expect(exportButton).toBeDisabled();
      await expect(exportReason).toBeVisible();
      await expect(exportReason).toContainText(/loading/i);
      await expect(exportButton).toHaveAccessibleDescription(/all pages[\s\S]*loading/i);
    } else {
      // An empty result keeps the existing export gate; the action explains an
      // empty export when invoked, so the new helper must not disable it.
      await expect(exportButton).toBeEnabled();
      await expect(exportReason).toHaveCount(0);
      await expect(exportButton).toHaveAccessibleDescription(/all pages/i);
    }
    await assertPageFits(page);
    expect(fixture.unexpected).toEqual([]);
    expect(fixture.errors).toEqual([]);
  } finally { fixture.release(); }
});

for (const width of [1366, 390]) test(`Collection polish manager receipt return keeps read-only actions unchanged at ${width}px`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width, height: 844 });
  const fixture = await installFixture(page, baseURL, { role: "manager", count: 1, receipts: 1 });
  await openRecords(page);
  await expect(page.getByText("Synthetic Customer 1", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Actions for record/ })).toHaveCount(0);
  await expect(page.locator(".collection-records-table-actions")).toHaveCount(0);
  if (width >= 768) {
    const table = page.getByRole("table", { name: "Collection records", exact: true });
    const modes = page.getByRole("group", { name: "Paparan rekod", exact: true });
    await expect(table.getByRole("columnheader")).toHaveCount(7);
    await modes.getByRole("button", { name: "Lengkap", exact: true }).click();
    await expect(table.getByRole("columnheader")).toHaveCount(18);
    await expect(table.getByRole("button", { name: /^Actions for record/ })).toHaveCount(0);
    await modes.getByRole("button", { name: "Ringkas", exact: true }).click();
  }
  const row = page.getByTestId("collection-records-page").locator(width < 768 ? "article" : "tbody tr").first();
  const launcher = row.getByRole("button", { name: width < 768 ? "View Receipt" : "Lihat 1 resit untuk Synthetic Customer 1", exact: true });
  await launcher.scrollIntoViewIfNeeded();
  await launcher.focus();
  const before = await recordScrollPositions(page);
  await page.keyboard.press("Enter");
  const preview = await expectReceiptImage(page);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(launcher).toBeFocused();
  await expectLastOpened(page, row);
  await expect.poll(() => recordScrollPositions(page)).toEqual(before);
  await expect(page.getByRole("button", { name: /^Actions for record/ })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Edit", exact: true })).toHaveCount(0);
  expect(fixture.receiptViews).toEqual(["polish-record-1"]);
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const theme of ["light", "dark"] as const) test(`Collection return ${theme} desktop remembers one record without moving table or page`, async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 1366, height: 600 });
  const fixture = await installFixture(page, baseURL, { theme, receipts: 1 });
  await openRecords(page);
  await page.getByRole("group", { name: "Paparan rekod", exact: true }).getByRole("button", { name: "Lengkap", exact: true }).click();
  const table = page.locator(".collection-records-table-scroll");
  await expect(table.locator("tbody tr")).toHaveCount(20);
  await table.scrollIntoViewIfNeeded();
  await table.evaluate((element) => { element.scrollTop = 220; element.scrollLeft = element.scrollWidth; });
  const recordA = table.locator("tbody tr").nth(8);
  const recordB = table.locator("tbody tr").nth(9);
  const receiptA = recordA.getByRole("button", { name: "Lihat 1 resit untuk Synthetic Customer 9", exact: true });
  await receiptA.scrollIntoViewIfNeeded();
  await receiptA.focus();
  const beforeReceipt = await recordScrollPositions(page);
  expect(beforeReceipt.find((position) => position.target === "records-table")!.left).toBeGreaterThan(0);
  expect(beforeReceipt.find((position) => position.target === "records-table")!.top).toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  const preview = await expectReceiptImage(page);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(receiptA).toBeFocused();
  await expectLastOpened(page, recordA);
  await expect.poll(() => recordScrollPositions(page)).toEqual(beforeReceipt);

  const actionsB = recordB.getByRole("button", { name: "Actions for record 10", exact: true });
  await actionsB.scrollIntoViewIfNeeded();
  await actionsB.focus();
  const beforeEdit = await recordScrollPositions(page);
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit Collection Record", exact: true });
  await expect(edit).toBeVisible();
  await expectLastOpened(page, recordB);
  await expect(recordA).not.toHaveAttribute("data-last-viewed", "true");

  // Opening a receipt inside Edit must return to that dialog before returning
  // to the row, with neither scroll container being repositioned by focus.
  const nestedReceipt = edit.getByRole("button", { name: "View", exact: true });
  await nestedReceipt.scrollIntoViewIfNeeded();
  const editBody = edit.locator(".overflow-y-auto");
  const editScrollTop = await editBody.evaluate((element) => element.scrollTop);
  await nestedReceipt.click();
  await expectReceiptImage(page);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(nestedReceipt).toBeFocused();
  await expect(edit).toBeVisible();
  await expect.poll(() => editBody.evaluate((element) => element.scrollTop)).toBe(editScrollTop);
  await edit.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(edit).toHaveCount(0);
  await expect(actionsB).toBeFocused();
  await expectLastOpened(page, recordB);
  await expect.poll(() => recordScrollPositions(page)).toEqual(beforeEdit);
  await testInfo.attach(`records-last-opened-${theme}-desktop`, { body: await page.screenshot(), contentType: "image/png" });
  expect(fixture.receiptViews).toEqual(["polish-record-9", "polish-record-10"]);
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const theme of ["light", "dark"] as const) test(`Collection return ${theme} mobile keeps details and overlays at the opened record`, async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const fixture = await installFixture(page, baseURL, { theme, count: 12, receipts: 1 });
  await openRecords(page);
  const cards = page.getByTestId("collection-records-page").locator("article");
  await expect(cards).toHaveCount(12);
  const recordA = cards.nth(6);
  const recordB = cards.nth(7);
  for (const card of [recordA, recordB]) {
    const summary = card.getByRole("button", { name: /^Synthetic Customer/ });
    const details = page.getByRole("dialog", { name: await summary.innerText(), exact: true });
    await summary.scrollIntoViewIfNeeded();
    await summary.focus();
    const beforeDetails = await recordScrollPositions(page);
    expect(beforeDetails.some((position) => position.top > 0)).toBe(true);
    const summaryTop = (await bounds(summary)).y;
    await page.keyboard.press("Enter");
    await expect(details).toBeVisible();
    await expect(details.getByRole("button", { name: "Lihat resit", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(details).toHaveCount(0);
    await expect(summary).toBeFocused();
    await expect(summary).toBeInViewport();
    await expectLastOpened(page, card);
    await expect.poll(() => recordScrollPositions(page)).toEqual(beforeDetails);
    expect(Math.abs((await bounds(summary)).y - summaryTop)).toBeLessThan(2);
  }
  await expect(recordA).not.toHaveAttribute("data-last-viewed", "true");

  const receiptB = recordB.getByRole("button", { name: "View Receipt", exact: true });
  await receiptB.scrollIntoViewIfNeeded();
  await receiptB.focus();
  const beforeReceipt = await recordScrollPositions(page);
  await page.keyboard.press("Enter");
  const preview = await expectReceiptImage(page);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(receiptB).toBeFocused();
  await expectLastOpened(page, recordB);
  await expect.poll(() => recordScrollPositions(page)).toEqual(beforeReceipt);

  const actionsB = recordB.getByRole("button", { name: "Actions for record 8", exact: true });
  await actionsB.focus();
  const beforeEdit = await recordScrollPositions(page);
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  const edit = page.getByRole("dialog", { name: "Edit Collection Record", exact: true });
  await expect(edit).toBeVisible();
  await expect(edit.getByRole("textbox", { name: "Customer Name", exact: true })).toBeFocused();
  await expect(edit).toHaveCSS("pointer-events", "auto");
  await page.keyboard.press("Escape");
  await expect(edit).toHaveCount(0);
  await expect(actionsB).toBeFocused();
  await expectLastOpened(page, recordB);
  await expect.poll(() => recordScrollPositions(page)).toEqual(beforeEdit);
  await testInfo.attach(`records-last-opened-${theme}-mobile`, { body: await page.screenshot(), contentType: "image/png" });
  expect(fixture.receiptViews).toEqual(["polish-record-8"]);
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("Collection return clears the previous marker when filters or pagination change", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const fixture = await installFixture(page, baseURL, { count: 60, paginate: true });
  await openRecords(page);
  const table = page.locator(".collection-records-table-scroll");
  await expect(table.locator("tbody tr")).toHaveCount(50);
  const markFirstRecord = async () => {
    const row = table.locator("tbody tr").first();
    await row.getByRole("button", { name: "Actions for record 1", exact: true }).click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    const edit = page.getByRole("dialog", { name: "Edit Collection Record", exact: true });
    await expect(edit).toBeVisible();
    // Visibility can precede the outgoing action menu's dismissable-layer
    // cleanup. Wait for the dialog to own focus and accept input before Escape.
    await expect(edit.getByRole("textbox", { name: "Customer Name", exact: true })).toBeFocused();
    await expect(edit).toHaveCSS("pointer-events", "auto");
    await page.keyboard.press("Escape");
    await expect(edit).toHaveCount(0);
    await expect(page.locator("body")).toHaveCSS("pointer-events", "auto");
    await expectLastOpened(page, row);
  };
  await markFirstRecord();
  await page.getByLabel("Search", { exact: true }).fill("Synthetic");
  await expect(page.locator('[data-last-viewed="true"]')).toHaveCount(0);
  await page.getByTestId("collection-records-filter-toggle").click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(table.locator("tbody tr")).toHaveCount(50);
  await expect(table.getByText("Synthetic Customer 1", { exact: true })).toBeVisible();
  await markFirstRecord();
  await page.getByRole("button", { name: "Seterusnya", exact: true }).click();
  await expect(table.getByText("Synthetic Customer 51", { exact: true })).toBeVisible();
  await expect(table.locator("tbody tr")).toHaveCount(10);
  await expect(page.locator('[data-last-viewed="true"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Sebelumnya", exact: true }).click();
  await expect(table.getByText("Synthetic Customer 1", { exact: true })).toBeVisible();
  await expect(page.locator('[data-last-viewed="true"]')).toHaveCount(0);
  await markFirstRecord();
  await page.getByLabel("Rekod setiap halaman", { exact: true }).selectOption("100");
  await expect(table.locator("tbody tr")).toHaveCount(60);
  await expect(page.locator('[data-last-viewed="true"]')).toHaveCount(0);
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const width of [1366, 390]) test(`Collection return keyboard menu and cancelled dialogs release page interaction at ${width}px`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width, height: 844 });
  const fixture = await installFixture(page, baseURL, { count: 1 });
  await openRecords(page);
  const row = page.getByTestId("collection-records-page").locator(width < 768 ? "article" : "tbody tr").first();
  // Include the background launcher in the locator while a modal hides it
  // from the accessibility tree, so its inherited pointer lock can be checked.
  const launcher = row.getByRole("button", { name: "Actions for record 1", exact: true, includeHidden: true });
  const body = page.locator("body");
  const editItem = page.getByRole("menuitem", { name: "Edit", exact: true });
  await launcher.scrollIntoViewIfNeeded();
  await launcher.focus();
  await page.keyboard.press("ArrowDown");
  await expect(editItem).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(launcher).toBeFocused();
  await expect(body).toHaveCSS("pointer-events", "auto");

  await page.keyboard.press("ArrowDown");
  await expect(editItem).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Delete", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  const remove = page.getByRole("alertdialog", { name: "Padam Rekod", exact: true });
  await expect(remove.getByRole("button", { name: "Batal", exact: true })).toBeFocused();
  await expect(remove).toHaveCSS("pointer-events", "auto");
  await expect(body).toHaveCSS("pointer-events", "none");
  await expect(launcher).toHaveCSS("pointer-events", "none");
  await page.keyboard.press("Enter");
  await expect(remove).toHaveCount(0);
  await expect(launcher).toBeFocused();
  await expect(body).toHaveCSS("pointer-events", "auto");
  await expect(page.locator('[data-last-viewed="true"]')).toHaveCount(0);

  await page.keyboard.press("ArrowDown");
  await expect(editItem).toBeFocused();
  await page.keyboard.press("Enter");
  const edit = page.getByRole("dialog", { name: "Edit Collection Record", exact: true });
  await expect(edit.getByRole("textbox", { name: "Customer Name", exact: true })).toBeFocused();
  await expect(edit).toHaveCSS("pointer-events", "auto");
  await expect(body).toHaveCSS("pointer-events", "none");
  await expect(launcher).toHaveCSS("pointer-events", "none");
  await page.keyboard.press("Escape");
  await expect(edit).toHaveCount(0);
  await expect(launcher).toBeFocused();
  await expect(body).toHaveCSS("pointer-events", "auto");
  await expectLastOpened(page, row);

  // A normal pointer action after both handoffs catches a lingering page lock.
  await page.getByRole("button", { name: "View All", exact: true }).click();
  const viewAll = page.getByRole("dialog", { name: "Senarai Penuh Rekod Collection", exact: true });
  await expect(viewAll.getByText("Synthetic Customer 1", { exact: true })).toBeVisible();
  await viewAll.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(viewAll).toHaveCount(0);
  await expect(body).toHaveCSS("pointer-events", "auto");
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("Collection return restores a nested View All receipt to its own record", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const fixture = await installFixture(page, baseURL, { count: 2, receipts: 1 });
  await openRecords(page);
  const table = page.locator(".collection-records-table-scroll");
  await expect(table.locator("tbody tr")).toHaveCount(2);
  const recordA = table.locator("tbody tr").nth(0);
  const recordB = table.locator("tbody tr").nth(1);
  await recordA.getByRole("button", { name: "Lihat 1 resit untuk Synthetic Customer 1", exact: true }).click();
  const preview = await expectReceiptImage(page);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expectLastOpened(page, recordA);

  const viewAllLauncher = page.getByRole("button", { name: "View All", exact: true });
  await viewAllLauncher.scrollIntoViewIfNeeded();
  await viewAllLauncher.focus();
  const beforeViewAll = await recordScrollPositions(page);
  await viewAllLauncher.click();
  const viewAll = page.getByRole("dialog", { name: "Senarai Penuh Rekod Collection", exact: true });
  await expect(viewAll.locator("tbody tr")).toHaveCount(2);
  const nestedReceipt = viewAll.locator("tbody tr").nth(1).getByRole("button", { name: "Lihat 1 resit untuk Synthetic Customer 2", exact: true });
  await nestedReceipt.scrollIntoViewIfNeeded();
  const viewAllScroll = () => viewAll.locator(".overflow-auto").evaluateAll((elements) => elements.map((element) => ({
    left: element.scrollLeft, top: element.scrollTop,
  })));
  const beforeNestedReceipt = await viewAllScroll();
  await nestedReceipt.click();
  await expectReceiptImage(page);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(viewAll).toBeVisible();
  await expect(nestedReceipt).toBeFocused();
  await expect.poll(viewAllScroll).toEqual(beforeNestedReceipt);
  await expectLastOpened(page, recordB);
  await expect(recordA).not.toHaveAttribute("data-last-viewed", "true");
  await viewAll.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(viewAll).toHaveCount(0);
  await expectLastOpened(page, recordB);
  await expect.poll(() => recordScrollPositions(page)).toEqual(beforeViewAll);
  expect(fixture.receiptViews).toEqual(["polish-record-1", "polish-record-2"]);
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const width of [320, 390]) test(`Collection polish mobile records preserve fields at ${width}px`, async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width, height: 844 });
  const fixture = await installFixture(page, baseURL, { count: 1 });
  await openRecords(page);
  await expect(page.getByRole("button", { name: "Actions for record 1" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Paparan rekod", exact: true })).toHaveCount(0);
  const amount = page.getByTestId("collection-records-page").locator("article").getByText(/^(?:RM\s*)?1,250\.00$/);
  await expect(amount).not.toHaveClass(/text-success/);
  const exportScope = page.getByTestId("collection-records-export-scope");
  await expect(exportScope).toBeVisible();
  await expect(exportScope).toContainText(/all pages/i);
  expect(await exportScope.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await testInfo.attach(`records-export-context-${width}`, {
    body: await page.getByRole("group", { name: "Record Actions", exact: true }).screenshot(), contentType: "image/png",
  });
  const name = page.getByRole("button", { name: "Synthetic Customer 1", exact: true });
  await name.click();
  const details = page.getByRole("dialog", { name: "Synthetic Customer 1", exact: true });
  await expect(details.getByText("00009007199254740993", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(name).toBeFocused();
  await assertPageFits(page);
  await testInfo.attach(`records-mobile-${width}`, {
    body: await page.getByTestId("collection-records-page").locator("article").screenshot(), contentType: "image/png",
  });
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const viewport of [{ width: 1366, height: 600 }, { width: 390, height: 844 }, { width: 740, height: 360 }]) {
  test(`Collection polish Edit footer stays reachable at ${viewport.width}x${viewport.height}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize(viewport);
    const fixture = await installFixture(page, baseURL, { count: 1, receipts: 10 });
    await openRecords(page);
    const launcher = page.getByRole("button", { name: "Actions for record 1" });
    await launcher.click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Edit Collection Record" });
    await expect(dialog).toBeVisible();
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
    await expectNoEditChanges(dialog);
    await expect(save).toBeInViewport();
    await expect(cancel).toBeInViewport();
    const body = dialog.locator(".overflow-y-auto");
    expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    const footerTop = (await bounds(save)).y;
    // Pending cards are shared with Save Collection; check them in the narrower
    // edit body too, without sending receipt bytes to any backend.
    const png = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 100; canvas.height = 300;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#dbeafe"; context.fillRect(0, 0, 100, 300);
      return canvas.toDataURL("image/png").split(",")[1]!;
    });
    const upload = dialog.locator('input[name="collectionReceiptUpload"]');
    await upload.setInputFiles({ name: "Synthetic edit receipt.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await expect(save).toBeEnabled();
    const pending = dialog.getByTestId("receipt-draft-card");
    await expect(pending).toHaveCount(1);
    await pending.getByLabel("Reference / no. transaksi", { exact: true }).fill("SYNTHETIC-EDIT-PREVIEW");
    await pending.getByRole("button", { name: "Lihat besar resit 1", exact: true }).click();
    await expect(pending.getByRole("button", { name: "Kecilkan resit 1", exact: true })).toHaveAttribute("aria-expanded", "true");
    await expect(pending.getByLabel("Reference / no. transaksi", { exact: true })).toHaveValue("SYNTHETIC-EDIT-PREVIEW");
    expect(await body.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    expect(Math.abs((await bounds(save)).y - footerTop)).toBeLessThan(2);
    const dialogBounds = await bounds(dialog);
    expect(dialogBounds.y).toBeGreaterThanOrEqual(0);
    expect(dialogBounds.y + dialogBounds.height).toBeLessThanOrEqual(viewport.height + 1);
    await assertPageFits(page);
    await testInfo.attach(`edit-${viewport.width}x${viewport.height}`, { body: await page.screenshot(), contentType: "image/png" });
    await cancel.click();
    await discardPendingEdit(page);
    await expect(dialog).toHaveCount(0);
    await expect(launcher).toBeFocused();
    expect(fixture.saves).toBe(0);
    await launcher.click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    await dialog.getByLabel("Customer Name", { exact: true }).fill("Synthetic Updated Customer");
    await expect(save).toBeEnabled();
    await save.click();
    await expect.poll(() => fixture.saves).toBe(1);
    await expect(dialog).toHaveCount(0);
    // Saving refreshes the table and removes the original launcher. The existing
    // overlay-focus contract restores the stable page/filter fallback instead.
    await expect(page.getByTestId("collection-records-filter-toggle")).toBeFocused();
    await expect(page.getByText("Synthetic Updated Customer", { exact: true })).toBeVisible();
    expect(fixture.unexpected).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });
}

for (const theme of ["light", "dark"] as const) for (const width of [1366, 390]) {
  test(`Collection inline validation ${theme} ${width}px shows field errors only after Save and focuses each correction`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    const fixture = await installFixture(page, baseURL, { count: 1, receipts: 1, theme });
    await openRecords(page);
    const dialog = await openFirstEdit(page);
    const name = dialog.getByLabel("Customer Name", { exact: true });
    const ic = dialog.getByLabel("IC Number", { exact: true });
    const phone = dialog.getByLabel("Customer Phone Number", { exact: true });
    const amount = dialog.getByLabel("Amount (RM)", { exact: true });
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    const body = dialog.locator("#edit-collection-fields");
    await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
    await name.fill("");
    await ic.fill("");
    await phone.fill("12");
    await amount.fill("0");
    await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
    await expect(dialog.getByText("Customer Name is required.", { exact: true })).toHaveCount(0);
    await save.click();
    await expectEditFieldError(dialog, name, "Customer Name is required.");
    await expectEditFieldError(dialog, ic, "IC Number is required.");
    await expectEditFieldError(dialog, phone, "Customer Phone Number is invalid.");
    await expectEditFieldError(dialog, amount, "Amount must be greater than 0.");
    await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(4);
    await expect(name).toBeFocused();
    await expect(name).toBeInViewport();
    await expect(page.getByText("Validation Error", { exact: true })).toHaveCount(0);
    expect(fixture.mutations).toEqual([]);
    await assertPageFits(page);
    await testInfo.attach(`inline-errors-${theme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });

    await name.fill("Synthetic corrected customer");
    await expectEditFieldCorrected(name);
    await expect(name).toBeFocused();
    await expect(ic).not.toBeFocused();
    await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await save.click();
    await expect(ic).toBeFocused();
    await expect(ic).toBeInViewport();
    await ic.fill("880101105432");
    await expectEditFieldCorrected(ic);
    await expect(ic).toBeFocused();
    await expect(phone).not.toBeFocused();
    await save.click();
    await expect(phone).toBeFocused();
    await expect(phone).toBeInViewport();
    // Repeating the exact same invalid Save still refocuses the first error.
    await amount.focus();
    await save.click();
    await expect(phone).toBeFocused();
    await phone.fill("0123456789");
    await expectEditFieldCorrected(phone);
    await expect(phone).toBeFocused();
    await save.click();
    await expect(amount).toBeFocused();
    await expect(amount).toBeInViewport();
    await expect(save).toBeInViewport();
    await testInfo.attach(`inline-amount-error-${theme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });
    expect(fixture.mutations).toEqual([]);
    await amount.fill("1251.25");
    await expectEditFieldCorrected(amount);
    await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
    await save.click();
    await expect(dialog).toHaveCount(0);
    expect(fixture.saves).toBe(1);
    const mutation = fixture.mutations[0]!;
    expect(mutation.fields.customerName).toEqual(["Synthetic corrected customer"]);
    expect(mutation.fields.amount).toEqual(["1251.25"]);
    expect(mutation.fields.expectedUpdatedAt).toEqual([now]);
    expect(mutation.idempotencyKey).not.toBe("");
    expect(mutation.idempotencyFingerprint).not.toBe("");
    const metadata = JSON.parse(mutation.fields.existingReceiptMetadata![0]!);
    expect(metadata[0].receiptId).toBe("polish-record-1-receipt-0");
    expect(metadata[0].receiptReference).toBe("SYNTHETIC-0");
    expect(mutation.files).toEqual([]);
    const reopened = await openFirstEdit(page);
    await expect(reopened.locator('[aria-invalid="true"]')).toHaveCount(0);
    await reopened.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(fixture.unexpected).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });
}

for (const width of [1366, 390]) test(`Collection inline validation ${width}px continues errors and receipt drafts but clears them after discard`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width, height: 844 });
  const fixture = await installFixture(page, baseURL, { count: 1, receipts: 1 });
  await openRecords(page);
  const dialog = await openFirstEdit(page);
  const name = dialog.getByLabel("Customer Name", { exact: true });
  const reference = dialog.getByLabel("Existing receipt reference for Synthetic receipt 1.png", { exact: true });
  await name.fill("");
  await reference.fill("SYNTHETIC-UNSAVED-REFERENCE");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expectEditFieldError(dialog, name, "Customer Name is required.");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  const confirmation = await expectUnsavedConfirmation(page);
  await confirmation.getByRole("button", { name: "Teruskan Edit", exact: true }).click();
  await expect(confirmation).toHaveCount(0);
  await expect(name).toHaveValue("");
  await expectEditFieldError(dialog, name, "Customer Name is required.");
  await expect(reference).toHaveValue("SYNTHETIC-UNSAVED-REFERENCE");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(name).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await discardPendingEdit(page);
  const reopened = await openFirstEdit(page);
  await expect(reopened.locator('[aria-invalid="true"]')).toHaveCount(0);
  await expect(name).toHaveValue("Synthetic Customer 1");
  await expect(reference).toHaveValue("SYNTHETIC-0");
  await expectNoEditChanges(reopened);
  await name.fill("");
  await expect(reopened.locator('[aria-invalid="true"]')).toHaveCount(0);
  await name.fill("Synthetic Customer 1");
  await reopened.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(fixture.mutations).toEqual([]);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("Collection inline validation preserves required phone and matched-card account exception", async ({ page, baseURL }) => {
  const fixture = await installFixture(page, baseURL, { count: 1 });
  await openRecords(page);
  const dialog = await openFirstEdit(page);
  const phone = dialog.getByLabel("Customer Phone Number", { exact: true });
  const account = dialog.getByLabel("Account Number", { exact: true });
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  await phone.fill("");
  await account.fill("");
  await save.click();
  await expectEditFieldError(dialog, phone, "Customer Phone Number is invalid.");
  await expect(phone).toBeFocused();
  await expectEditFieldCorrected(account);
  await expect(dialog.getByText("Account Number or a previously matched Card Number is required.", { exact: true })).toHaveCount(0);
  expect(fixture.mutations).toEqual([]);
  await phone.fill("0123456789");
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(fixture.saves).toBe(1);
  expect(fixture.mutations[0]!.fields.accountNumber).toEqual([""]);
  expect(fixture.mutations[0]!.fields.customerPhone).toEqual(["0123456789"]);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("Collection inline validation requires an account when no matched card exists", async ({ page, baseURL }) => {
  const fixture = await installFixture(page, baseURL, { count: 1, recordOverrides: { cardNumber: "", cardNumberLast4: null } });
  await openRecords(page);
  const dialog = await openFirstEdit(page);
  const account = dialog.getByLabel("Account Number", { exact: true });
  await account.fill("");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expectEditFieldError(dialog, account, "Account Number or a previously matched Card Number is required.");
  await expect(account).toBeFocused();
  expect(fixture.mutations).toEqual([]);
  await account.fill("SYNTHETIC-CORRECTED-ACCOUNT");
  await expectEditFieldCorrected(account);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(fixture.saves).toBe(1);
  expect(fixture.mutations[0]!.fields.accountNumber).toEqual(["SYNTHETIC-CORRECTED-ACCOUNT"]);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("Collection inline validation focuses a future date without opening its calendar and preserves batch selection", async ({ page, baseURL }) => {
  // Invalid batches are rejected by the response contract before rendering;
  // unit tests cover that defensive validator branch. Keep HTTP fixtures valid.
  const fixture = await installFixture(page, baseURL, { count: 1, recordOverrides: { paymentDate: "2026-10-06" } });
  await openRecords(page);
  const dialog = await openFirstEdit(page);
  const batch = dialog.getByRole("combobox", { name: "Batch", exact: true });
  const date = dialog.getByTestId("edit-collection-payment-date");
  await dialog.getByLabel("Customer Name", { exact: true }).fill("Synthetic corrected legacy record");
  await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  await batch.click();
  await page.getByRole("option", { name: "P25", exact: true }).click();
  await expectEditFieldCorrected(batch);
  await expect(batch).toBeFocused();
  await save.click();
  await expectEditFieldError(dialog, date, "Payment Date cannot be in the future.");
  await expect(date).toBeFocused();
  await expect(date).toBeInViewport();
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(page.getByRole("grid")).toHaveCount(0);
  expect(fixture.mutations).toEqual([]);
  await date.click();
  await page.getByRole("grid", { name: "October 2026", exact: true }).getByRole("gridcell", { name: "4", exact: true }).click();
  await expectEditFieldCorrected(date);
  await expect(date).toBeFocused();
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(fixture.saves).toBe(1);
  expect(fixture.mutations[0]!.fields.batch).toEqual(["P25"]);
  expect(fixture.mutations[0]!.fields.paymentDate).toEqual(["2026-10-04"]);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const { theme, viewport } of [
  { theme: "light" as const, viewport: { width: 320, height: 844 } },
  { theme: "dark" as const, viewport: { width: 740, height: 360 } },
]) test(`Collection inline validation ${theme} messages and footer fit ${viewport.width}x${viewport.height}`, async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize(viewport);
  const fixture = await installFixture(page, baseURL, { count: 1, theme, recordOverrides: { cardNumber: "", cardNumberLast4: null } });
  await openRecords(page);
  const dialog = await openFirstEdit(page);
  const account = dialog.getByLabel("Account Number", { exact: true });
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  await account.fill("");
  await save.click();
  await expectEditFieldError(dialog, account, "Account Number or a previously matched Card Number is required.");
  await expect(account).toBeFocused();
  await expect(account).toBeInViewport();
  const error = dialog.getByText("Account Number or a previously matched Card Number is required.", { exact: true });
  await expect(error).toBeInViewport();
  const body = dialog.locator("#edit-collection-fields");
  expect(await body.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  expect(await error.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
  await expect(save).toBeInViewport();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeInViewport();
  const rect = await bounds(dialog);
  expect(rect.x).toBeGreaterThanOrEqual(0);
  expect(rect.y).toBeGreaterThanOrEqual(0);
  expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(rect.y + rect.height).toBeLessThanOrEqual(viewport.height + 1);
  await assertPageFits(page);
  await testInfo.attach(`inline-validation-layout-${theme}-${viewport.width}x${viewport.height}`, { body: await page.screenshot(), contentType: "image/png" });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await discardPendingEdit(page);
  expect(fixture.mutations).toEqual([]);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const theme of ["light", "dark"] as const) for (const width of [1366, 390]) {
  test(`Collection edit ${theme} ${width}px reviews only changed fields and disables reverted Save`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    const fixture = await installFixture(page, baseURL, { count: 1, theme });
    await openRecords(page);
    const dialog = await openFirstEdit(page);
    await expectNoEditChanges(dialog);
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    const amount = dialog.getByLabel("Amount (RM)", { exact: true });
    const name = dialog.getByLabel("Customer Name", { exact: true });
    await amount.fill("1250");
    await expectNoEditChanges(dialog);
    await name.fill(" Synthetic Customer 1 ");
    await expectNoEditChanges(dialog);
    await name.fill("Synthetic Updated Customer");
    await amount.fill("1400.25");
    await expect(save).toBeEnabled();
    const review = dialog.getByTestId("edit-collection-change-summary");
    await expect(review.locator("summary")).toHaveText("2 perubahan");
    await expect(review).not.toHaveAttribute("open", "");
    await review.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(review).toHaveAttribute("open", "");
    await expect(review.locator("li")).toHaveCount(2);
    await expect(review.getByText("Synthetic Customer 1", { exact: true })).toBeVisible();
    await expect(review.getByText("Synthetic Updated Customer", { exact: true })).toBeVisible();
    await expect(review.getByText("RM 1250.00", { exact: true })).toBeVisible();
    await expect(review.getByText("RM 1400.25", { exact: true })).toBeVisible();
    await expect(review.getByText("IC Number", { exact: true })).toHaveCount(0);
    await dialog.locator(".overflow-y-auto").evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await expect(review.getByText("Synthetic Updated Customer", { exact: true })).toBeInViewport();
    await expect(review.getByText("RM 1400.25", { exact: true })).toBeInViewport();
    await expect(save).toBeInViewport();
    await assertPageFits(page);
    await testInfo.attach(`edit-review-${theme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });
    await amount.fill("1250.00");
    await expect(review.locator("summary")).toHaveText("1 perubahan");
    await expect(review).toHaveAttribute("open", "");
    await name.fill("Synthetic Customer 1");
    await expectNoEditChanges(dialog);
    expect(fixture.saves).toBe(0);
    await name.fill("Synthetic Updated Customer");
    await save.click();
    await expect(dialog).toHaveCount(0);
    expect(fixture.saves).toBe(1);
    expect(fixture.mutations[0]!.fields.customerName).toEqual(["Synthetic Updated Customer"]);
    expect(fixture.mutations[0]!.fields.amount).toEqual(["1250"]);
    expect(fixture.mutations[0]!.files).toEqual([]);
    await openFirstEdit(page);
    await expectNoEditChanges(dialog);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(fixture.saves).toBe(1);
    expect(fixture.unexpected).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });
}

for (const width of [1366, 390]) {
  test(`Collection edit receipt-only changes and undo at ${width}px keep Save accurate`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 844 });
    const fixture = await installFixture(page, baseURL, { count: 1, receipts: 1 });
    await openRecords(page);
    const dialog = await openFirstEdit(page);
    await expectNoEditChanges(dialog);
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    const receiptAmount = dialog.getByLabel("Existing receipt amount for Synthetic receipt 1.png", { exact: true });
    const reference = dialog.getByLabel("Existing receipt reference for Synthetic receipt 1.png", { exact: true });
    const review = dialog.getByTestId("edit-collection-change-summary");
    await receiptAmount.fill("125");
    await expectNoEditChanges(dialog);
    await reference.fill("SYNTHETIC-UPDATED");
    await expect(save).toBeEnabled();
    await review.locator("summary").click();
    await expect(review.getByText("SYNTHETIC-0", { exact: true })).toBeVisible();
    await expect(review.getByText("SYNTHETIC-UPDATED", { exact: true })).toBeVisible();
    await reference.fill("SYNTHETIC-0");
    await expectNoEditChanges(dialog);
    await dialog.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(save).toBeEnabled();
    await review.locator("summary").click();
    await expect(review.getByText("Receipt dibuang", { exact: true })).toBeVisible();
    await dialog.getByRole("button", { name: "Undo Remove", exact: true }).click();
    await expectNoEditChanges(dialog);
    const upload = dialog.locator('input[name="collectionReceiptUpload"]');
    await upload.setInputFiles({ name: "Synthetic new.png", mimeType: "image/png", buffer: receiptPng });
    await expect(save).toBeEnabled();
    await expect(review.locator("summary")).toHaveText("1 perubahan");
    await dialog.getByTestId("receipt-draft-card").getByRole("button", { name: "Remove", exact: true }).click();
    await expectNoEditChanges(dialog);
    expect(fixture.saves).toBe(0);
    await reference.fill("SYNTHETIC-UPDATED");
    await save.click();
    await expect(dialog).toHaveCount(0);
    expect(fixture.saves).toBe(1);
    const mutation = fixture.mutations[0]!;
    const metadata = JSON.parse(mutation.fields.existingReceiptMetadata![0]!);
    expect(metadata[0].receiptId).toBe("polish-record-1-receipt-0");
    expect(metadata[0].receiptReference).toBe("SYNTHETIC-UPDATED");
    expect(mutation.files).toEqual([]);
    expect(mutation.fields.removeReceiptIds).toBeUndefined();
    expect(fixture.unexpected).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });
}

test("Collection edit same-count receipt replacement preserves removal confirmation and payload", async ({ page, baseURL }) => {
  const fixture = await installFixture(page, baseURL, { count: 1, receipts: 1 });
  await openRecords(page);
  const dialog = await openFirstEdit(page);
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await dialog.locator('input[name="collectionReceiptUpload"]').setInputFiles({ name: "replacement.png", mimeType: "image/png", buffer: receiptPng });
  const review = dialog.getByTestId("edit-collection-change-summary");
  await expect(review.locator("summary")).toHaveText("2 perubahan");
  await review.locator("summary").click();
  await expect(review.getByText("Receipt dibuang", { exact: true })).toBeVisible();
  await expect(review.getByText("Receipt ditambah", { exact: true })).toBeVisible();
  const save = dialog.getByRole("button", { name: "Save", exact: true });
  page.once("dialog", (confirmation) => confirmation.dismiss());
  await save.click();
  await expect(save).toBeEnabled();
  expect(fixture.saves).toBe(0);
  page.once("dialog", (confirmation) => confirmation.accept());
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(fixture.saves).toBe(1);
  const mutation = fixture.mutations[0]!;
  expect(mutation.fields.removeReceiptIds).toEqual(["polish-record-1-receipt-0"]);
  expect(mutation.fields.removeReceipt).toEqual(["true"]);
  expect(JSON.parse(mutation.fields.existingReceiptMetadata![0]!)).toEqual([]);
  expect(mutation.files).toEqual([{ field: "receipts", name: "replacement.png", type: "image/png", size: receiptPng.length }]);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const theme of ["light", "dark"] as const) for (const viewport of [{ width: 320, height: 844 }, { width: 740, height: 360 }]) {
  test(`Collection edit ${theme} long summary wraps at ${viewport.width}x${viewport.height}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize(viewport);
    const filename = `${"SyntheticLongFile".repeat(10)}.png`;
    const fixture = await installFixture(page, baseURL, { count: 1, receipts: 1, receiptFileName: filename, theme });
    await openRecords(page);
    const dialog = await openFirstEdit(page);
    await dialog.getByLabel("Account Number", { exact: true }).fill(`0000${"9876543210".repeat(12)}`);
    await dialog.getByLabel(`Existing receipt reference for ${filename}`, { exact: true }).fill("SYNTHETIC-NEW-REFERENCE");
    const review = dialog.getByTestId("edit-collection-change-summary");
    await review.locator("summary").click();
    await expect(review).toHaveAttribute("open", "");
    await expect(review.locator("li")).toHaveCount(2);
    const body = dialog.locator(".overflow-y-auto");
    await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    expect(await body.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    expect(await review.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await expect(dialog.getByRole("button", { name: "Save", exact: true })).toBeInViewport();
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeInViewport();
    await assertPageFits(page);
    await testInfo.attach(`edit-review-long-${theme}-${viewport.width}`, { body: await page.screenshot(), contentType: "image/png" });
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await discardPendingEdit(page);
    expect(fixture.saves).toBe(0);
    expect(fixture.unexpected).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });
}

for (const theme of ["light", "dark"] as const) for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
  test(`Collection unsaved ${theme} ${viewport.width}px protects every dismiss route and restores focus`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize(viewport);
    const fixture = await installFixture(page, baseURL, { count: 1, theme });
    await openRecords(page);
    const launcher = page.getByRole("button", { name: "Actions for record 1", exact: true });
    const dialog = await openFirstEdit(page);
    const customerName = dialog.getByLabel("Customer Name", { exact: true });
    await customerName.fill("Synthetic unsaved draft");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    const confirmation = await expectUnsavedConfirmation(page);
    await expect(confirmation.getByRole("button", { name: "Teruskan Edit", exact: true })).toBeInViewport();
    await expect(confirmation.getByRole("button", { name: "Buang Perubahan", exact: true })).toBeInViewport();
    expect(await confirmation.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    const confirmationBounds = await bounds(confirmation);
    expect(confirmationBounds.x).toBeGreaterThanOrEqual(0);
    expect(confirmationBounds.y).toBeGreaterThanOrEqual(0);
    expect(confirmationBounds.x + confirmationBounds.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(confirmationBounds.y + confirmationBounds.height).toBeLessThanOrEqual(viewport.height + 1);
    await assertPageFits(page);
    await testInfo.attach(`edit-unsaved-${theme}-${viewport.width}`, { body: await page.screenshot(), contentType: "image/png" });
    // The confirmation is genuinely modal, including when its overlay is clicked.
    await page.mouse.click(2, 2);
    await expect(confirmation).toBeVisible();
    expect(fixture.saves).toBe(0);
    await confirmation.getByRole("button", { name: "Teruskan Edit", exact: true }).click();
    await expect(confirmation).toHaveCount(0);
    await expect(customerName).toHaveValue("Synthetic unsaved draft");
    await expect(dialog).toHaveCSS("pointer-events", "auto");
    await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);

    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expectUnsavedConfirmation(page);
    // Escape dismisses only the confirmation, preserving the original draft.
    await page.keyboard.press("Escape");
    await expect(confirmation).toHaveCount(0);
    await expect(customerName).toHaveValue("Synthetic unsaved draft");
    await expect(dialog).toHaveCSS("pointer-events", "auto");
    await page.keyboard.press("Escape");
    await expectUnsavedConfirmation(page);
    await confirmation.getByRole("button", { name: "Teruskan Edit", exact: true }).click();
    await expect(confirmation).toHaveCount(0);
    await page.mouse.click(2, 2);
    await discardPendingEdit(page);
    await expect(launcher).toBeFocused();
    expect(fixture.saves).toBe(0);
    expect(fixture.mutations).toEqual([]);

    // Reopening does not resurrect abandoned draft data or leave a pointer lock.
    await openFirstEdit(page);
    await expect(customerName).toHaveValue("Synthetic Customer 1");
    await expectNoEditChanges(dialog);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(confirmation).toHaveCount(0);
    await expect(launcher).toBeFocused();
    await expect(page.locator("body")).toHaveCSS("pointer-events", "auto");
    await page.getByRole("button", { name: "View All", exact: true }).click();
    const allRecords = page.getByRole("dialog", { name: "Senarai Penuh Rekod Collection", exact: true });
    await expect(allRecords).toBeVisible();
    await allRecords.getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(allRecords).toHaveCount(0);
    expect(fixture.unexpected).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });
}

for (const width of [1366, 390]) test(`Collection unsaved ${width}px pristine cosmetic and reverted drafts close directly`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width, height: 844 });
  const fixture = await installFixture(page, baseURL, { count: 1, receipts: 1 });
  await openRecords(page);
  const dialog = await openFirstEdit(page);
  const confirmation = page.getByRole("alertdialog", { name: "Perubahan belum disimpan", exact: true });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(confirmation).toHaveCount(0);
  await openFirstEdit(page);
  await dialog.getByLabel("Customer Name", { exact: true }).fill("  Synthetic Customer 1  ");
  await dialog.getByLabel("Amount (RM)", { exact: true }).fill("1250");
  await expectNoEditChanges(dialog);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(confirmation).toHaveCount(0);
  await openFirstEdit(page);
  const reference = dialog.getByLabel("Existing receipt reference for Synthetic receipt 1.png", { exact: true });
  await reference.fill("SYNTHETIC-CHANGED");
  await reference.fill("SYNTHETIC-0");
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await dialog.getByRole("button", { name: "Undo Remove", exact: true }).click();
  await expectNoEditChanges(dialog);
  await page.mouse.click(2, 2);
  await expect(dialog).toHaveCount(0);
  await expect(confirmation).toHaveCount(0);
  await expect(page.locator("body")).toHaveCSS("pointer-events", "auto");
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const width of [1366, 390]) test(`Collection unsaved ${width}px preserves receipt metadata removals and uploads until discard`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width, height: 844 });
  const fixture = await installFixture(page, baseURL, { count: 1, receipts: 1 });
  await openRecords(page);
  const dialog = await openFirstEdit(page);
  const reference = dialog.getByLabel("Existing receipt reference for Synthetic receipt 1.png", { exact: true });
  await reference.fill("SYNTHETIC-UNSAVED-REFERENCE");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  let confirmation = await expectUnsavedConfirmation(page);
  await confirmation.getByRole("button", { name: "Teruskan Edit", exact: true }).click();
  await expect(reference).toHaveValue("SYNTHETIC-UNSAVED-REFERENCE");
  await reference.fill("SYNTHETIC-0");
  await dialog.getByRole("button", { name: "Remove", exact: true }).click();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  confirmation = await expectUnsavedConfirmation(page);
  await confirmation.getByRole("button", { name: "Teruskan Edit", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Undo Remove", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Undo Remove", exact: true }).click();
  await dialog.locator('input[name="collectionReceiptUpload"]').setInputFiles({
    name: "Synthetic unsaved upload.png", mimeType: "image/png", buffer: receiptPng,
  });
  const pending = dialog.getByTestId("receipt-draft-card");
  await pending.getByLabel("Reference / no. transaksi", { exact: true }).fill("SYNTHETIC-UPLOAD-REFERENCE");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expectUnsavedConfirmation(page);
  await page.keyboard.press("Escape");
  await expect(pending).toHaveCount(1);
  await expect(pending.getByLabel("Reference / no. transaksi", { exact: true })).toHaveValue("SYNTHETIC-UPLOAD-REFERENCE");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await discardPendingEdit(page);
  await openFirstEdit(page);
  await expect(reference).toHaveValue("SYNTHETIC-0");
  await expect(dialog.getByRole("button", { name: "Remove", exact: true })).toBeVisible();
  await expect(pending).toHaveCount(0);
  await expectNoEditChanges(dialog);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(fixture.saves).toBe(0);
  expect(fixture.mutations).toEqual([]);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

test("Collection unsaved nested receipt select and calendar close without discarding their parent draft", async ({ page, baseURL }) => {
  const fixture = await installFixture(page, baseURL, { count: 1, receipts: 1 });
  await openRecords(page);
  const dialog = await openFirstEdit(page);
  const name = dialog.getByLabel("Customer Name", { exact: true });
  const confirmation = page.getByRole("alertdialog", { name: "Perubahan belum disimpan", exact: true });
  await name.fill("Synthetic nested draft");
  const batch = dialog.getByRole("combobox", { name: "Batch", exact: true });
  await batch.click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(confirmation).toHaveCount(0);
  await expect(batch).toBeFocused();
  const paymentDate = dialog.getByTestId("edit-collection-payment-date");
  await paymentDate.click();
  await expect(page.getByRole("grid")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("grid")).toHaveCount(0);
  await expect(confirmation).toHaveCount(0);
  await expect(paymentDate).toBeFocused();
  const receipt = dialog.getByRole("button", { name: "View", exact: true });
  await receipt.click();
  const preview = await expectReceiptImage(page);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  await expect(confirmation).toHaveCount(0);
  await expect(receipt).toBeFocused();
  await expect(name).toHaveValue("Synthetic nested draft");
  await expect(dialog).toHaveCSS("pointer-events", "auto");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await discardPendingEdit(page);
  expect(fixture.receiptViews).toEqual(["polish-record-1"]);
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const outcome of ["success", "failure", "conflict"] as const) test(`Collection unsaved saving gate preserves ${outcome} close behavior`, async ({ page, baseURL }) => {
  const fixture = await installFixture(page, baseURL, {
    count: 1, holdSave: true, ...(outcome !== "success" ? { saveOutcome: outcome } : {}),
  });
  try {
    await openRecords(page);
    const dialog = await openFirstEdit(page);
    const name = dialog.getByLabel("Customer Name", { exact: true });
    const confirmation = page.getByRole("alertdialog", { name: "Perubahan belum disimpan", exact: true });
    await name.fill("Synthetic gated save");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(() => fixture.saves).toBe(1);
    await expect(dialog.getByRole("button", { name: "Saving...", exact: true })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
    await expect(name).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    await expect(confirmation).toHaveCount(0);
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    if (await close.isEnabled()) await close.click();
    await expect(dialog).toBeVisible();
    await expect(confirmation).toHaveCount(0);
    await page.mouse.click(2, 2);
    await expect(dialog).toBeVisible();
    await expect(confirmation).toHaveCount(0);
    fixture.releaseSave();
    if (outcome === "failure") {
      await expect(dialog.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
      await expect(name).toHaveValue("Synthetic gated save");
      await expect(dialog.locator('[aria-invalid="true"]')).toHaveCount(0);
      await expect(page.getByText("Failed to Update Record", { exact: true })).toBeVisible();
      await expect(confirmation).toHaveCount(0);
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await discardPendingEdit(page);
    } else {
      await expect(dialog).toHaveCount(0);
      await expect(confirmation).toHaveCount(0);
      await expect(page.getByText(outcome === "success" ? "Synthetic gated save" : "Synthetic Customer 1", { exact: true })).toBeVisible();
    }
    await expect(page.locator("body")).toHaveCSS("pointer-events", "auto");
    expect(fixture.saves).toBe(1);
    expect(fixture.unexpected).toEqual([]);
    expect(fixture.errors).toEqual([]);
  } finally { fixture.releaseSave(); }
});

test("Collection unsaved repeated confirmation handoffs retain safe focus and draft interaction", async ({ page, baseURL }) => {
  const fixture = await installFixture(page, baseURL, { count: 1 });
  await openRecords(page);
  const launcher = page.getByRole("button", { name: "Actions for record 1", exact: true });
  const dialog = await openFirstEdit(page);
  const name = dialog.getByLabel("Customer Name", { exact: true });
  const confirmation = page.getByRole("alertdialog", { name: "Perubahan belum disimpan", exact: true });
  await name.fill("Synthetic repeated draft");
  for (let iteration = 0; iteration < 8; iteration++) {
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expectUnsavedConfirmation(page);
    await expect(confirmation).toHaveCSS("pointer-events", "auto");
    await page.keyboard.press("Escape");
    await expect(confirmation).toHaveCount(0);
    await expect(dialog).toHaveCSS("pointer-events", "auto");
    await expect(name).toHaveValue("Synthetic repeated draft");
    await page.mouse.click(2, 2);
    await expectUnsavedConfirmation(page);
    await expect(confirmation).toHaveCSS("pointer-events", "auto");
    await confirmation.getByRole("button", { name: "Teruskan Edit", exact: true }).click();
    await expect(confirmation).toHaveCount(0);
    await expect(dialog).toHaveCSS("pointer-events", "auto");
    await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await expect(name).toHaveValue("Synthetic repeated draft");
    expect(fixture.mutations).toEqual([]);
  }
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await discardPendingEdit(page);
  await expect(launcher).toBeFocused();
  expect(fixture.saves).toBe(0);
  expect(fixture.unexpected).toEqual([]);
  expect(fixture.errors).toEqual([]);
});

for (const viewport of [{ width: 320, height: 844 }, { width: 740, height: 360 }]) {
  test(`Collection unsaved confirmation stays reachable at ${viewport.width}x${viewport.height}`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize(viewport);
    const theme = viewport.width === 320 ? "light" : "dark";
    const fixture = await installFixture(page, baseURL, { count: 1, theme });
    await openRecords(page);
    const launcher = page.getByRole("button", { name: "Actions for record 1", exact: true });
    const dialog = await openFirstEdit(page);
    await dialog.getByLabel("Customer Name", { exact: true }).fill("Synthetic narrow confirmation");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    const confirmation = await expectUnsavedConfirmation(page);
    const rect = await bounds(confirmation);
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(rect.y + rect.height).toBeLessThanOrEqual(viewport.height + 1);
    expect(await confirmation.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await expect(confirmation.getByRole("button", { name: "Teruskan Edit", exact: true })).toBeInViewport();
    await expect(confirmation.getByRole("button", { name: "Buang Perubahan", exact: true })).toBeInViewport();
    await assertPageFits(page);
    await testInfo.attach(`edit-unsaved-${theme}-${viewport.width}x${viewport.height}`, {
      body: await page.screenshot(), contentType: "image/png",
    });
    await discardPendingEdit(page);
    await expect(launcher).toBeFocused();
    expect(fixture.saves).toBe(0);
    expect(fixture.mutations).toEqual([]);
    expect(fixture.unexpected).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });
}

test.describe("Collection unsaved actual touch dismissal", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("Collection unsaved touch outside preserves safe focus through continue and discard", async ({ page, baseURL }) => {
    const fixture = await installFixture(page, baseURL, { count: 1 });
    await openRecords(page);
    const launcher = page.getByRole("button", { name: "Actions for record 1", exact: true });
    const dialog = await openFirstEdit(page);
    const name = dialog.getByLabel("Customer Name", { exact: true });
    await name.fill("Synthetic touch draft");
    // Radix defers touch outside dismissal to click rather than pointerdown.
    // Use a real touch sequence so desktop mouse coverage cannot mask that path.
    await page.touchscreen.tap(2, 2);
    const confirmation = await expectUnsavedConfirmation(page);
    await expect(confirmation).toHaveCSS("pointer-events", "auto");
    await confirmation.getByRole("button", { name: "Teruskan Edit", exact: true }).tap();
    await expect(confirmation).toHaveCount(0);
    await expect(name).toHaveValue("Synthetic touch draft");
    await expect(dialog).toHaveCSS("pointer-events", "auto");
    await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await page.touchscreen.tap(2, 2);
    await expectUnsavedConfirmation(page);
    await confirmation.getByRole("button", { name: "Buang Perubahan", exact: true }).tap();
    await expect(confirmation).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    await expect(launcher).toBeFocused();
    await expect(page.locator("body")).toHaveCSS("pointer-events", "auto");
    expect(fixture.saves).toBe(0);
    expect(fixture.mutations).toEqual([]);
    expect(fixture.unexpected).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });
});
