import process from "node:process";
import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { resolvePlaywrightLaunchOptions } from "./lib/playwright-chrome.mjs";
import { closeKeyboardMenu, openKeyboardMenu } from "./lib/ui-keyboard-menu.mjs";
import { attachSmokeWebSocketReadiness } from "./lib/ui-smoke-websocket-readiness.mjs";
import { cleanupSmokeSession } from "./lib/ui-smoke-session-cleanup.mjs";

const baseUrl = process.env.SMOKE_BASE_URL || "http://127.0.0.1:5000";
const username = process.env.SMOKE_TEST_USERNAME || "";
const password = process.env.SMOKE_TEST_PASSWORD || "";
const rawArtifactsDir = String(process.env.SMOKE_ARTIFACTS_DIR || "").trim();
const artifactsDir = rawArtifactsDir ? path.resolve(process.cwd(), rawArtifactsDir) : "";
const errors = [];
const BACKUP_JOB_TIMEOUT_MS = 180_000;
const BACKUP_JOB_POLL_INTERVAL_MS = 1_500;
const SMOKE_NAVIGATION_TIMEOUT_MS = 30_000;
const SMOKE_LOAD_STATE_TIMEOUT_MS = 10_000;
const SMOKE_TOTAL_TIMEOUT_MS = Number(process.env.SMOKE_TOTAL_TIMEOUT_MS || 8 * 60_000);
const SMOKE_PHASE_TIMEOUT_MS = Number(process.env.SMOKE_PHASE_TIMEOUT_MS || 60_000);
const SMOKE_CLEANUP_TIMEOUT_MS = Number(process.env.SMOKE_CLEANUP_TIMEOUT_MS || 15_000);
const SMOKE_TIMEOUT_EXIT_CODE = 124;
let activeSmokePhase = "browser startup";
const socketReadinessByPage = new WeakMap();

class SmokeTimeoutError extends Error {
  constructor(message) {
    super(message);
    this.name = "SmokeTimeoutError";
  }
}

const normalizePositiveTimeout = (value, fallback) =>
  Number.isFinite(value) && value > 0 ? Math.trunc(value) : fallback;

const smokeTotalTimeoutMs = normalizePositiveTimeout(SMOKE_TOTAL_TIMEOUT_MS, 8 * 60_000);
const smokePhaseTimeoutMs = normalizePositiveTimeout(SMOKE_PHASE_TIMEOUT_MS, 60_000);
const smokeCleanupTimeoutMs = normalizePositiveTimeout(SMOKE_CLEANUP_TIMEOUT_MS, 15_000);

const withTimeout = async (operation, timeoutMs, label) => {
  let timeoutHandle;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(new SmokeTimeoutError(
        `${label} exceeded ${timeoutMs}ms. Last active phase: ${activeSmokePhase}.`,
      ));
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      timeoutPromise,
    ]);
  } finally {
    clearTimeout(timeoutHandle);
  }
};

const runSmokePhase = async (label, operation, timeoutMs = smokePhaseTimeoutMs) => {
  activeSmokePhase = label;
  const startedAt = Date.now();
  console.log(`[smoke-ui] start: ${label}`);
  try {
    const result = await withTimeout(
      operation,
      normalizePositiveTimeout(timeoutMs, smokePhaseTimeoutMs),
      `Smoke phase "${label}"`,
    );
    console.log(`[smoke-ui] complete: ${label} (${Date.now() - startedAt}ms)`);
    return result;
  } catch (error) {
    console.error(`[smoke-ui] failed: ${label} (${Date.now() - startedAt}ms)`);
    throw error;
  }
};

const formatBestEffortError = (error) => {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
};

const recordBestEffortFailure = (operation, error) => {
  const message = `${operation} failed during smoke cleanup: ${formatBestEffortError(error)}`;
  errors.push(message);
  console.warn(message);
};

const assert = (condition, message) => {
  if (!condition) {
    throw new Error(message);
  }
};

const verifyDownloadedArtifact = async (download, extension, expectedSignature) => {
  const suggestedFilename = download.suggestedFilename();
  assert(
    suggestedFilename.toLowerCase().endsWith(extension),
    `Expected a ${extension} download, received "${suggestedFilename}"`,
  );
  const stream = await download.createReadStream();
  assert(stream, `Could not read downloaded ${extension} artifact`);
  let byteLength = 0;
  let signature = Buffer.alloc(0);
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    byteLength += buffer.length;
    if (signature.length < expectedSignature.length) {
      signature = Buffer.concat([signature, buffer]).subarray(0, expectedSignature.length);
    }
  }
  assert(byteLength > expectedSignature.length, `Downloaded ${extension} artifact is empty`);
  assert(signature.equals(expectedSignature), `Downloaded ${extension} artifact has an invalid signature`);
  await download.delete();
};

const downloadBillingPrincipalSmokeArtifact = async (page, format, extension, signature) => {
  const button = page.getByRole("button", {
    name: `Export Billing Principal report as ${format}`,
  });
  const deadline = Date.now() + 30_000;
  while (!(await button.isEnabled())) {
    assert(Date.now() < deadline, `${format} export button did not become enabled`);
    await page.waitForTimeout(100);
  }
  const downloadPromise = page.waitForEvent("download", { timeout: 30_000 });
  await button.click();
  const downloaded = await downloadPromise;
  console.log(`[smoke-ui] Billing ${format} download transport: ${new URL(downloaded.url()).protocol}`);
  await verifyDownloadedArtifact(downloaded, extension, signature);
};

const assertSmokeResponseStatus = (response, expectedStatus, operation) => {
  const actualStatus = response.status();
  assert(
    actualStatus === expectedStatus,
    `${operation} returned unexpected status ${actualStatus}; expected ${expectedStatus}.`,
  );
};

const waitMs = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const waitForSmokeDocumentReady = async (page) => {
  await page.waitForLoadState("load", {
    timeout: SMOKE_LOAD_STATE_TIMEOUT_MS,
  }).catch(() => undefined);
};

const waitForSmokeSocketReady = async (page) => {
  const cookieNames = await readCookieNames(page.context());
  if (cookieNames.has("sqr_auth")) {
    const readiness = socketReadinessByPage.get(page);
    assert(readiness, "Authenticated smoke navigation requires WebSocket observation.");
    await readiness.waitForOpen();
  }
};

const navigateForSmoke = async (page, routeOrUrl) => {
  const targetUrl = String(routeOrUrl).startsWith("http")
    ? String(routeOrUrl)
    : `${baseUrl}${routeOrUrl}`;
  // pagehide must tear down protected subscriptions before releasing tab ownership.
  // Do not deliberately unload that shell while its /ws handshake is pending.
  await waitForSmokeSocketReady(page);
  await page.goto(targetUrl, {
    timeout: SMOKE_NAVIGATION_TIMEOUT_MS,
    waitUntil: "domcontentloaded",
  });
  await waitForSmokeDocumentReady(page);
  await waitForSmokeSocketReady(page);
};

const reloadForSmoke = async (page) => {
  await waitForSmokeSocketReady(page);
  await page.reload({
    timeout: SMOKE_NAVIGATION_TIMEOUT_MS,
    waitUntil: "domcontentloaded",
  });
  await waitForSmokeDocumentReady(page);
  await waitForSmokeSocketReady(page);
};

const ensureArtifactsDir = async () => {
  if (!artifactsDir) {
    return;
  }
  await mkdir(artifactsDir, { recursive: true });
};

const captureFailureArtifacts = async ({ context, page, tracker, error }) => {
  if (!artifactsDir) {
    return;
  }

  await ensureArtifactsDir();

  const failureScreenshotPath = path.join(artifactsDir, "failure.png");
  const failureStatePath = path.join(artifactsDir, "failure-state.json");
  const failureHtmlPath = path.join(artifactsDir, "failure-page.html");

  await page
    .screenshot({ path: failureScreenshotPath, fullPage: true })
    .catch((error) => recordBestEffortFailure("capture failure screenshot", error));
  const pageHtml = await page.content().catch(() => "");
  if (pageHtml) {
    await writeFile(failureHtmlPath, pageHtml, "utf8").catch((error) => (
      recordBestEffortFailure("write failure HTML artifact", error)
    ));
  }

  const cookieNames = (await context.cookies(baseUrl).catch(() => []))
    .filter(isLiveCookie)
    .map((cookie) => cookie.name);
  const message = error instanceof Error ? error.stack || error.message : String(error);
  const failureState = {
    baseUrl,
    url: page.url(),
    message,
    activePhase: activeSmokePhase,
    failedRequests: tracker.failedRequests,
    consoleMessages: tracker.consoleMessages,
    cookieNames,
  };

  await writeFile(
    failureStatePath,
    JSON.stringify(failureState, null, 2),
    "utf8",
  ).catch((error) => recordBestEffortFailure("write failure state artifact", error));
};

const captureStartupFailureArtifact = async (error) => {
  if (!artifactsDir) {
    return;
  }

  await ensureArtifactsDir();
  const failureStatePath = path.join(artifactsDir, "failure-state.json");
  const message = error instanceof Error ? error.stack || error.message : String(error);
  await writeFile(
    failureStatePath,
    JSON.stringify({
      baseUrl,
      url: "",
      message,
      activePhase: activeSmokePhase,
      failedRequests: [],
      consoleMessages: [],
      cookieNames: [],
    }, null, 2),
    "utf8",
  );
};

const getVisibleUserMenuTrigger = async (page) => {
  // A document can be ready before the lazy authenticated shell has mounted.
  // Wait for a reachable control, not a fixed sleep or a hidden desktop copy.
  await page.locator('[data-testid="button-user-menu"]:visible, [data-testid="button-user-menu-mobile"]:visible, [data-testid="button-open-mobile-nav"]:visible')
    .first().waitFor({ state: "visible", timeout: SMOKE_NAVIGATION_TIMEOUT_MS });
  const desktopTrigger = page.getByTestId("button-user-menu");
  if (await desktopTrigger.isVisible().catch(() => false)) {
    return desktopTrigger;
  }

  const mobileTrigger = page.getByTestId("button-user-menu-mobile");
  if (await mobileTrigger.isVisible().catch(() => false)) {
    return mobileTrigger;
  }
  const drawerTrigger = page.getByTestId("button-open-mobile-nav");
  if (await drawerTrigger.isVisible().catch(() => false)) {
    await drawerTrigger.click();
    await mobileTrigger.waitFor({ state: "visible" });
    return mobileTrigger;
  }
  throw new Error("No reachable profile trigger exists in the authenticated shell");
};

const openUserMenu = async (page) => {
  const trigger = await getVisibleUserMenuTrigger(page);
  await trigger.click();
  await page.getByTestId("button-logout").waitFor();
};

const closeMenus = async (page) => {
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
};

const clickAndAcceptDialogIfShown = async (page, clickAction, timeoutMs = 2_000) => {
  const dialogPromise = page
    .waitForEvent("dialog", { timeout: timeoutMs })
    .then(async (dialog) => {
      await dialog.accept();
    })
    .catch(() => undefined);

  await clickAction();
  await dialogPromise;
};

const getNavGroupTrigger = (page, groupId) =>
  page.locator(`[data-testid^="nav-group-${groupId}"]`).first();

const createTracker = () => {
  const failedRequests = [];
  const consoleMessages = [];
  const baseOrigin = new URL(baseUrl).origin;

  return {
    failedRequests,
    consoleMessages,
    attach(page) {
      page.on("requestfailed", (request) => {
        const errorText = request.failure()?.errorText || "unknown";
        if (errorText === "net::ERR_ABORTED") {
          return;
        }
        failedRequests.push(`${request.method()} ${request.url()} :: ${errorText}`);
      });

      page.on("console", (message) => {
        const type = message.type();
        if (type === "error" || type === "warning") {
          const text = message.text();
          if (/^Failed to load resource: the server responded with a status of \d{3}/.test(text)) {
            return;
          }
          consoleMessages.push(`[${type}] ${text}`);
        }
      });

      page.on("response", (response) => {
        const url = response.url();
        if (
          response.status() >= 400
          && (url.startsWith(baseOrigin) || url.startsWith("/"))
        ) {
          failedRequests.push(
            `${response.request().method()} ${url} :: ${response.status()}`,
          );
        }
      });
    },
    assertClean(contextLabel) {
      assert(
        failedRequests.length === 0,
        `${contextLabel}: unexpected failed requests:\n${failedRequests.join("\n")}`,
      );
      assert(
        consoleMessages.length === 0,
        `${contextLabel}: unexpected console errors/warnings:\n${consoleMessages.join("\n")}`,
      );
    },
    clear() {
      failedRequests.length = 0;
      consoleMessages.length = 0;
    },
  };
};

const checkRoute = async (page, tracker, path, expectedText, contextLabel) => {
  await navigateForSmoke(page, path);
  await page.getByText(expectedText).first().waitFor();
  tracker.assertClean(contextLabel);
  tracker.clear();
};

const checkDesktopNavbar = async (page, tracker) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await waitForSmokeDocumentReady(page);

  await page.getByTestId("nav-home").waitFor();
  await page.locator("aside.workspace-sidebar").getByRole("navigation").waitFor();
  await page.getByTestId("nav-general-search").waitFor();
  await page.getByTestId("nav-collection-report").waitFor();
  await getNavGroupTrigger(page, "workspace").waitFor();
  await getNavGroupTrigger(page, "insights").waitFor();
  await getNavGroupTrigger(page, "settings").waitFor();

  assert(
    await page.getByTestId("nav-backup").count() === 0,
    "Backup should not appear as a top-level desktop navbar button",
  );

  await getNavGroupTrigger(page, "settings").click();
  const settingsFlyout = page.getByTestId("desktop-flyout-settings-menu");
  await settingsFlyout.getByRole("button", { name: /Backup & Restore/i }).waitFor();
  await settingsFlyout.getByRole("button", { name: /Backup & Restore/i }).click();
  await waitForSmokeDocumentReady(page);
  await page.waitForURL(/\/settings\?section=backup-restore/);
  await page.locator("#main-content").getByRole("heading", { name: "Backup & Restore", exact: true }).waitFor();
  await page.waitForFunction(() => {
    const content = document.querySelector("#main-content");
    const sidebar = document.querySelector("aside.workspace-sidebar");
    return content && sidebar && content.getBoundingClientRect().left >= sidebar.getBoundingClientRect().right - 1;
  });

  tracker.assertClean("desktop navbar");
  tracker.clear();
};

const checkKeyboardMenuAccess = async (page, tracker) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await waitForSmokeDocumentReady(page);

  const settingsTrigger = getNavGroupTrigger(page, "settings");
  const settingsMenu = page.getByTestId("desktop-flyout-settings-menu");
  await openKeyboardMenu(page, settingsTrigger, settingsMenu);
  await settingsMenu.getByRole("button", { name: /Backup & Restore/i }).waitFor();
  await closeKeyboardMenu(page, settingsTrigger, settingsMenu);

  const userTrigger = await getVisibleUserMenuTrigger(page);
  const userMenu = page.getByRole("menu").filter({ has: page.getByTestId("button-logout") });
  await openKeyboardMenu(page, userTrigger, userMenu);
  await page.getByTestId("button-logout").waitFor();
  await closeKeyboardMenu(page, userTrigger, userMenu);

  tracker.assertClean("keyboard menu access");
  tracker.clear();
};

const checkUserMenuThemeMode = async (page, tracker) => {
  const themeToggle = page.getByTestId("button-toggle-theme");
  if (await page.locator("html").evaluate((element) => element.classList.contains("dark"))) {
    await themeToggle.click();
  }
  assert(await themeToggle.getAttribute("aria-label") === "Switch to dark mode", "Theme action should describe the next mode");
  await themeToggle.click();

  let themeState = await page.evaluate(() => ({
    isDark: document.documentElement.classList.contains("dark"),
    storedTheme: localStorage.getItem("theme"),
  }));

  assert(themeState.isDark, "Dark mode should apply document dark class");
  assert(themeState.storedTheme === "dark", "Dark mode should persist in localStorage");

  assert(await themeToggle.getAttribute("aria-label") === "Switch to light mode", "Dark theme action should describe the next mode");
  await themeToggle.click();

  themeState = await page.evaluate(() => ({
    isDark: document.documentElement.classList.contains("dark"),
    storedTheme: localStorage.getItem("theme"),
  }));

  assert(!themeState.isDark, "Light mode should remove document dark class");
  assert(themeState.storedTheme === "light", "Light mode should persist in localStorage");

  tracker.assertClean("user menu theme toggle");
  tracker.clear();

  await closeMenus(page);
};

const checkMobileNavbar = async (page, tracker) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await waitForSmokeDocumentReady(page);

  const mobileNavTrigger = page.getByTestId("button-open-mobile-nav");
  await mobileNavTrigger.waitFor();
  await mobileNavTrigger.click();

  const mobileNavigation = page.getByRole("navigation", { name: "Mobile navigation", exact: true });
  await page.locator("#mobile-navigation-drawer").waitFor();
  await mobileNavigation.getByRole("button", { name: /^Home\b/i }).waitFor();
  await page.getByTestId("mobile-nav-group-settings-menu").click();
  await page.getByTestId("mobile-submenu-settings-menu").getByRole("button", { name: /Backup & Restore/i }).waitFor();

  tracker.assertClean("mobile navbar");
  tracker.clear();

  await page.keyboard.press("Escape");
  await page.getByTestId("mobile-submenu-settings-menu").waitFor({ state: "hidden" });
  assert(await page.getByTestId("mobile-nav-group-settings-menu").evaluate((element) => element === document.activeElement), "Escape returns focus to the mobile group before closing the drawer");
  await page.keyboard.press("Escape");
  await page.locator("#mobile-navigation-drawer").waitFor({ state: "hidden" });
  assert(await mobileNavTrigger.evaluate((element) => element === document.activeElement), "Closing the drawer restores its trigger");
};

const checkHomeEntryPoint = async (page, tracker) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await navigateForSmoke(page, "/settings");
  await page.getByRole("navigation", { name: "Settings Navigation" }).waitFor();
  await page.getByTestId("nav-home").click();
  await waitForSmokeDocumentReady(page);
  await page.waitForURL(/\/$/);
  await page.getByTestId("home-dashboard").waitFor();
  await page.getByTestId("card-general-search").waitFor();

  tracker.assertClean("home entry point");
  tracker.clear();
};

const checkCollectionDailyPage = async (page, context, tracker) => {
  // A fresh CI database has accounts but no governed Collection nicknames.
  // The calendar (including its legend) needs a selected nickname/overview.
  await ensureCollectionSmokeNicknames(context);
  await page.setViewportSize({ width: 1440, height: 900 });
  await navigateForSmoke(page, "/collection/daily");
  await page.getByTestId("collection-daily-page").waitFor();
  await page.getByTestId("collection-daily-title").waitFor();
  const legendDisclosure = page.getByTestId("collection-daily-calendar")
    .locator("summary").filter({ hasText: "Calendar legend and status codes" });
  await legendDisclosure.focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("collection-daily-legend").waitFor();
  await legendDisclosure.press("Enter");
  await page.getByTestId("collection-daily-legend").waitFor({ state: "hidden" });
  await page.getByTestId("collection-daily-calendar").waitFor();

  const summaryCount = await page.getByTestId("collection-daily-page")
    .getByRole("heading", { name: "Daily Performance Summary", exact: true }).count();
  assert(summaryCount === 1, "Collection Daily should render exactly one loaded summary");

  const userTriggerCount = await page.getByTestId("collection-daily-user-trigger").count();
  if (userTriggerCount > 0) {
    const userTrigger = page.getByTestId("collection-daily-user-trigger");
    await userTrigger.waitFor();
    await userTrigger.click();
    const userPopover = page.getByTestId("collection-daily-user-popover");
    await userPopover.waitFor();
    const clearButton = userPopover.getByRole("button", { name: "Clear" });
    const noUsersMessage = userPopover.getByText(/No staff nicknames available\./i);

    let hasReadyState = false;
    const startedAt = Date.now();
    while (!hasReadyState && Date.now() - startedAt < 10_000) {
      const clearVisible = await clearButton.isVisible().catch(() => false);
      const noUsersVisible = await noUsersMessage.isVisible().catch(() => false);
      hasReadyState = clearVisible || noUsersVisible;
      if (!hasReadyState) {
        await page.waitForTimeout(100);
      }
    }

    assert(
      hasReadyState,
      "Collection Daily user popover did not resolve to a ready state (user list or empty message)",
    );

    const canClearSelection = await clearButton.isVisible().catch(() => false);
    if (canClearSelection) {
      await clearButton.click();
    }

    const userRows = userPopover.locator("label");
    const userCount = await userRows.count();
    if (canClearSelection && userCount > 0) {
      const emptySelectionPattern = /Select (users|staff nicknames)/i;
      const multiSelectionPattern = /(\d+)\s+(users|staff nicknames)\s+selected/i;
      assert(
        emptySelectionPattern.test(await userTrigger.innerText()),
        "Collection Daily user trigger should show empty state after clearing selection",
      );

      await userRows.first().click();
      if (userCount > 1) {
        await userRows.nth(1).click();
        await page.waitForTimeout(100);
        assert(
          /2\s+(users|staff nicknames)\s+selected/i.test(await userTrigger.innerText()),
          "Collection Daily should reflect multi-user selection in the trigger label",
        );
      }

      const selectAll = userPopover.getByText("Select all staff nicknames", { exact: true })
        .locator("..").getByRole("checkbox");
      await selectAll.check();
      assert(await selectAll.getAttribute("aria-checked") === "true", "Collection Daily select-all should check the real aggregate control");
      await page.waitForTimeout(100);
      if (userCount > 1) {
        const selectedAllLabel = await userTrigger.innerText();
        assert(
          multiSelectionPattern.test(selectedAllLabel) && !emptySelectionPattern.test(selectedAllLabel),
          "Collection Daily should reflect a non-empty multi-user state after select-all",
        );
      }
    } else if (userCount === 0) {
      assert(
        await noUsersMessage.isVisible().catch(() => false),
        "Collection Daily popover has no user rows but did not show the expected empty-state message",
      );
    }

    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
  }

  const firstDayCell = page.getByTestId("collection-daily-calendar")
    .locator('button[data-collection-daily-date]').first();
  await firstDayCell.waitFor();
  if (await firstDayCell.count()) {
    await firstDayCell.click();
    await page.getByTestId("collection-daily-day-dialog").waitFor();

    const dayDialog = page.getByTestId("collection-daily-day-dialog");
    const receiptButtons = dayDialog
      .locator('button')
      .filter({ hasText: /View Receipt|\.pdf|\.png|\.jpg|\.jpeg/i });
    const receiptButtonCount = await receiptButtons.count();

    if (receiptButtonCount > 0) {
      const receiptTrigger = receiptButtons.first();
      for (let cycle = 1; cycle <= 2; cycle += 1) {
        await receiptTrigger.click();
        await page.getByRole("heading", { name: "Receipt Preview" }).waitFor();
        const closeButton = page
          .getByRole("dialog")
          .locator("button")
          .filter({ hasText: /^Close$/ })
          .first();
        await closeButton.waitFor();
        await closeButton.click();
        await page.waitForTimeout(100);
        assert(
          await page.getByRole("heading", { name: "Receipt Preview" }).count() === 0,
          `Receipt preview should fully close after cycle ${cycle}`,
        );
      }
    }

    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
  }

  tracker.assertClean("collection daily page");
  tracker.clear();
};

const ensureCollectionSmokeNicknames = async (context) => {
  const nicknamesResponse = await apiJsonRequestWithRetry(
    context,
    "GET",
    "/api/collection/nicknames?includeInactive=1",
    undefined,
    [200],
  );
  const rows = Array.isArray(nicknamesResponse.payload?.nicknames)
    ? nicknamesResponse.payload.nicknames
    : [];
  const activeNicknames = rows
    .filter((item) => item?.isActive === true)
    .map((item) => String(item?.nickname || "").trim())
    .filter(Boolean);

  const selected = Array.from(new Set(activeNicknames));
  while (selected.length < 2) {
    const generatedNickname = `Smoke Collector ${Date.now()}-${selected.length + 1}`;
    const createResponse = await apiJsonRequestWithRetry(
      context,
      "POST",
      "/api/collection/nicknames",
      {
        nickname: generatedNickname,
        roleScope: "both",
      },
      [200],
    );
    const createdNickname = String(createResponse.payload?.nickname?.nickname || "").trim();
    if (createdNickname) {
      selected.push(createdNickname);
    }
  }

  return selected.slice(0, 2);
};

const smokeFixtureDir = artifactsDir
  ? path.join(artifactsDir, "_fixtures")
  : path.resolve(process.cwd(), "var", "smoke-ui-fixtures");

const createSmokeReceiptPngBuffer = () =>
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+lmioAAAAASUVORK5CYII=",
    "base64",
  );

const ensureCollectionSmokeAsset = async (fileName) => {
  const normalizedName = String(fileName || "").trim();
  assert(normalizedName, "collection smoke asset file name is required");

  await mkdir(smokeFixtureDir, { recursive: true });
  const filePath = path.join(smokeFixtureDir, normalizedName);
  await writeFile(filePath, createSmokeReceiptPngBuffer());
  return filePath;
};

const createCollectionSmokeSourceImport = async (context, values) => {
  const sourceName = `Smoke Saved Source ${values.uniqueSuffix}`;
  const sourceFilename = `smoke-saved-source-${values.uniqueSuffix}.csv`;
  const data = [{
    "Customer Name": values.customerName,
    "IC Number": values.icNumber,
    "Customer Phone Number": values.customerPhone,
    "Account No": values.accountNumber,
    "Card No": values.cardNumber || "",
    "TOTAL DUE": String(values.totalDue ?? "12.34"),
    "Billing Principal (OSP)": String(values.billingPrincipalOsp ?? "10.00"),
    "DC_STS": String(values.dcSts ?? "6"),
    "Calling Date": String(values.callingDate ?? getLocalIsoDate()),
  }];
  if (values.noRecordAccountNumber) {
    data.push({
      "Customer Name": `Smoke No Collection ${values.uniqueSuffix}`,
      "IC Number": `810202${values.uniqueSuffix.slice(-6)}`,
      "Customer Phone Number": `013${values.uniqueSuffix.slice(-7)}`,
      "Account No": values.noRecordAccountNumber,
      "Card No": "",
      "TOTAL DUE": "99.00",
      "Billing Principal (OSP)": "88.00",
      "DC_STS": String(values.dcSts ?? "6"),
      "Calling Date": String(values.callingDate ?? getLocalIsoDate()),
    });
  }
  const response = await apiJsonRequestWithRetry(
    context,
    "POST",
    "/api/imports",
    {
      name: sourceName,
      filename: sourceFilename,
      data,
    },
    [200],
  );
  const sourceImportId = String(response.payload?.id || "").trim();

  assert(sourceImportId, "collection smoke should create a Saved source import");
  await apiJsonRequestWithRetry(
    context,
    "PUT",
    `/api/collection/source-configs/${encodeURIComponent(sourceImportId)}`,
    {
      validFrom: values.validFrom ?? "2000-01-01",
      validTo: values.validTo ?? "2099-12-31",
      enabled: true,
    },
    [200],
  );
  return {
    id: sourceImportId,
    name: String(response.payload?.name || sourceName).trim(),
    filename: String(response.payload?.filename || sourceFilename).trim(),
  };
};

const checkBillingPrincipalV9UiFlow = async (page, context, tracker) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const uniqueSuffix = String(Date.now());
  const asOf = getLocalIsoDate();
  const shiftedDate = (offset) => {
    const seed = new Date(asOf + "T12:00:00");
    seed.setDate(seed.getDate() + offset);
    return [seed.getFullYear(), String(seed.getMonth() + 1).padStart(2, "0"), String(seed.getDate()).padStart(2, "0")].join("-");
  };
  const from = shiftedDate(-1);
  const to = shiftedDate(1);
  let targetName = "Smoke V3 Target " + uniqueSuffix;
  const sourceImport = await createCollectionSmokeSourceImport(context, {
    uniqueSuffix, customerName: "Smoke V3 Customer " + uniqueSuffix,
    icNumber: "900101" + uniqueSuffix.slice(-6), customerPhone: "012" + uniqueSuffix.slice(-7),
    accountNumber: "000" + uniqueSuffix, cardNumber: "001" + uniqueSuffix,
    callingDate: asOf, dcSts: "3", totalDue: "100.00", billingPrincipalOsp: "100.00",
    validFrom: from, validTo: to,
  });
  let targetDeleted = false;
  let savedTarget;
  try {
    const options = await apiJsonRequestWithRetry(context, "GET",
      "/api/collection/report/billing-principal/saved-targets/options", undefined, [200]);
    const admin = options.payload?.admins?.find((item) => item.username === process.env.SEED_ADMIN_USERNAME)
      ?? options.payload?.admins?.[0];
    assert(admin?.id, "Billing V3 smoke requires an eligible seeded admin account.");
    await navigateForSmoke(page, "/collection/billing-principal");
    await page.getByRole("heading", { name: "Billing Principal (OSP)", exact: true }).waitFor({ timeout: 20_000 });
    await page.getByRole("button", { name: "Create Target", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("heading", { name: "Create Billing OSP target" }).waitFor();
    await dialog.getByLabel("Search admin accounts").fill(admin.username);
    await dialog.locator("#osp-assigned-admin").selectOption(admin.id);
    await dialog.getByLabel("Search configured sources").fill(sourceImport.filename);
    await dialog.locator("#osp-configured-source").selectOption(sourceImport.id);
    await dialog.getByRole("table", { name: "Shared target baseline preview" }).waitFor();
    assert(await dialog.locator('input[type="date"]').count() === 0, "Configured source validity must be read-only.");
    await dialog.getByText(from + " — " + to, { exact: true }).waitFor();
    await dialog.getByLabel("D3 shared target percentage").fill("30");
    await dialog.getByLabel("4. Target name", { exact: true }).fill(targetName);
    const createResponse = page.waitForResponse((response) => response.request().method() === "POST"
      && new URL(response.url()).pathname === "/api/collection/report/billing-principal/saved-targets");
    await dialog.getByRole("button", { name: "Save Target", exact: true }).click();
    const created = await createResponse;
    assertSmokeResponseStatus(created, 200, "Create Billing OSP V3 target");
    savedTarget = (await created.json()).target;
    assert(savedTarget.assignedAdminUserId === admin.id, "Creation must persist the selected stable admin ID.");
    assert(savedTarget.activeRevision.from === from && savedTarget.activeRevision.to === to,
      "Target validity must match configured source dates, including tomorrow.");
    await page.getByRole("heading", { name: targetName, exact: true }).waitFor();
    const tableA = page.getByRole("table", { name: "Table A System Billing Principal result" });
    const tableB = page.getByRole("table", { name: "Table B Client Billing Principal result" });
    await tableA.waitFor(); await tableB.waitFor();
    assert(await tableA.getByRole("columnheader").count() === 8, "Table A must have eight columns.");
    assert(await tableB.getByRole("columnheader").count() === 7, "Private Table B must have seven columns, without Accounts.");
    await page.getByText("Unsaved — defaults from TABLE A", { exact: true }).waitFor();
    await page.getByLabel("D3 private target percentage").fill("25");
    await page.getByLabel("D3 client result percentage").fill("20");
    const clientResponse = page.waitForResponse((response) => response.request().method() === "PUT"
      && /\/client-results$/.test(new URL(response.url()).pathname));
    await page.getByRole("button", { name: "Save Client Result", exact: true }).click();
    const saved = await clientResponse;
    assertSmokeResponseStatus(saved, 200, "Save owner-private Billing OSP percentages");
    const client = (await saved.json()).clientResult;
    const d3 = client.rows.find((row) => row.aging === "D3");
    assert(d3.targetPercentage === "25.0000" && d3.resultPercentage === "20.0000"
      && d3.targetOsp === "25.00" && d3.ospClosed === "20.00" && d3.balanceOsp === "5.00"
      && client.all.balanceOsp === "5.00", "Private target/result amounts and weighted ALL must use the saved TT baseline.");
    await page.getByText("Saved to your account", { exact: true }).waitFor();
    await navigateForSmoke(page, "/collection/billing-principal");
    await page.getByLabel("D3 private target percentage").waitFor();
    assert(await page.getByLabel("D3 private target percentage").inputValue() === "25.0000",
      "Private target percentages must survive a full page reload.");
    assert(await page.getByLabel("D3 client result percentage").inputValue() === "20.0000",
      "Private result percentages must survive a full page reload.");
    await page.getByRole("button", { name: "Edit Target", exact: true }).click();
    await dialog.getByRole("heading", { name: "Edit shared target" }).waitFor();
    await dialog.getByLabel("D3 shared target percentage").fill("32");
    targetName += " edited";
    await dialog.getByLabel("4. Target name", { exact: true }).fill(targetName);
    const editResponse = page.waitForResponse((response) => response.request().method() === "PATCH"
      && /\/saved-targets\/[^/]+$/.test(new URL(response.url()).pathname));
    await dialog.getByRole("button", { name: "Save Target", exact: true }).click();
    const edited = await editResponse;
    assertSmokeResponseStatus(edited, 200, "Edit shared target without changing the private owner result");
    const changedTarget = (await edited.json()).target;
    assert(changedTarget.activeRevision.id === savedTarget.activeRevision.id, "Shared edits must retain the frozen baseline revision.");
    savedTarget = changedTarget;
    await page.getByRole("heading", { name: targetName, exact: true }).waitFor();
    await page.getByLabel("D3 private target percentage").waitFor();
    assert(await page.getByLabel("D3 private target percentage").inputValue() === "25.0000", "A 30→32 must not overwrite private B 25%.");
    await page.getByRole("heading", { name: "System calendar", exact: true }).waitFor();
    // The validity window can start in the previous month (or year).
    await page.getByLabel("Month", { exact: true }).fill(asOf.slice(0, 7));
    await page.getByRole("button", { name: new RegExp("^" + asOf + ", 0 accounts") }).click();
    await dialog.getByRole("heading", { name: "Accounts closed · " + asOf, exact: true }).waitFor();
    await dialog.getByText("No ALL accounts closed on this date.", { exact: true }).waitFor();
    await dialog.getByRole("tab", { name: "D6", exact: true }).click();
    await dialog.getByText("No D6 accounts closed on this date.", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert(await page.getByRole("heading", { name: "OSP Closed Accounts", exact: true }).count() === 0,
      "There must be no standalone cumulative account section.");
    assert(await page.getByRole("button", { name: "Add Table C Entry" }).count() === 0, "No Table C mutation may be exposed.");
    let visualDatasetRequestCount = 0;
    const trackVisual = (request) => {
      const url = new URL(request.url());
      if (/\/saved-targets\/[^/]+\/revisions\/[^/]+\/export$/.test(url.pathname)) {
        console.log(`[smoke-ui] Billing export request: ${request.method()} ${url.searchParams.get("format")} ${request.resourceType()}`);
      }
      if (request.method() === "GET" && /\/saved-targets\/[^/]+\/revisions\/[^/]+\/export$/.test(url.pathname)
        && url.searchParams.get("format") === "json") visualDatasetRequestCount += 1;
    };
    page.on("request", trackVisual);
    try {
      await downloadBillingPrincipalSmokeArtifact(page, "XLSX", ".xlsx", Buffer.from("PK"));
      await downloadBillingPrincipalSmokeArtifact(page, "PNG", ".png", Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      await downloadBillingPrincipalSmokeArtifact(page, "PDF", ".pdf", Buffer.from("%PDF"));
    } finally { page.off("request", trackVisual); }
    assert(visualDatasetRequestCount === 2, "PNG and PDF must each fetch fresh authorized private data; observed " + visualDatasetRequestCount);
    await page.getByRole("button", { name: "Delete Target", exact: true }).click();
    const deleteDialog = page.getByRole("alertdialog");
    await deleteDialog.getByRole("heading", { name: "Delete saved target?" }).waitFor();
    const deleteResponse = page.waitForResponse((response) => response.request().method() === "DELETE"
      && /\/saved-targets\/[^/]+$/.test(new URL(response.url()).pathname));
    await deleteDialog.getByRole("button", { name: "Delete Target", exact: true }).click();
    assertSmokeResponseStatus(await deleteResponse, 200, "Deactivate Billing OSP V3 target");
    await page.getByRole("heading", { name: targetName, exact: true }).waitFor({ state: "hidden" });
    targetDeleted = true;
    tracker.assertClean("Billing Principal V3 UI flow");
    tracker.clear();
  } finally {
    if (!targetDeleted && savedTarget?.id) {
      const response = await apiJsonRequestWithRetry(context, "GET",
        "/api/collection/report/billing-principal/saved-targets/" + encodeURIComponent(savedTarget.id), undefined, [200, 404]).catch(() => null);
      const target = response?.payload?.target;
      if (target?.id && target?.version) await apiJsonRequestWithRetry(context, "DELETE",
        "/api/collection/report/billing-principal/saved-targets/" + encodeURIComponent(target.id) + "?version=" + target.version,
        undefined, [200, 404]).catch((error) => recordBestEffortFailure("cleanup Billing V3 target", error));
    }
    await apiJsonRequestWithRetry(context, "DELETE", "/api/imports/" + encodeURIComponent(sourceImport.id), undefined, [200, 404])
      .catch((error) => recordBestEffortFailure("cleanup Billing V3 source", error));
  }
};
const submitCollectionSmokeGeneralSearch = async (page, accountNumber, expectedState) => {
  assert(
    expectedState === "recorded" || expectedState === "not_recorded",
    "General Search smoke requires a supported Collection status.",
  );
  const query = String(accountNumber || "").trim();
  assert(query, "General Search smoke requires a fixture account.");
  // Arm before filling: the response must belong to this search, not an earlier
  // page/query or a stale badge that remains visible while the new search loads.
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => {
      const url = new URL(candidate.url());
      return candidate.request().method() === "GET"
        && url.origin === new URL(baseUrl).origin
        && url.pathname === "/api/search/global"
        && url.searchParams.get("q") === query
        && url.searchParams.get("page") === "1";
    }, { timeout: 15_000 }),
    (async () => {
      await page.getByTestId("input-search").fill(query);
      await page.getByTestId("button-search").click();
    })(),
  ]);
  assertSmokeResponseStatus(response, 200, "Search Collection fixture in General Search");
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("General Search returned an invalid JSON payload.");
  }
  assert(Array.isArray(payload?.rows), "General Search must return result rows.");
  const fixtureRow = payload.rows.find((row) => row?.["Account No"] === query);
  assert(fixtureRow, "General Search must return the exact fixture account.");
  assert(
    fixtureRow._collectionStatus?.state === expectedState,
    `General Search fixture must have Collection status ${expectedState}.`,
  );
  return fixtureRow;
};

const verifyCollectionSmokeGeneralSearch = async (page, values) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await navigateForSmoke(page, "/general-search");
  await page.getByRole("heading", { name: "Data Search" }).waitFor({ timeout: 15_000 });

  await submitCollectionSmokeGeneralSearch(page, values.accountNumber, "recorded");
  await page.getByText("Collection direkodkan", { exact: true }).first().waitFor({ timeout: 15_000 });

  const historyRequests = [];
  const trackHistoryRequest = (request) => {
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/api/search/collection-history") {
      historyRequests.push(url.toString());
    }
  };
  page.on("request", trackHistoryRequest);
  await page.getByTestId("button-view-0").click();
  const recordDialog = page.getByRole("dialog").filter({
    has: page.getByRole("heading", { name: "Record Details" }),
  }).first();
  try {
    await recordDialog.waitFor({ timeout: 15_000 });
    await recordDialog.getByText(values.sourceImportName, { exact: false }).waitFor({ timeout: 15_000 });
    await recordDialog.getByText(`Disimpan oleh: ${values.nickname}`, { exact: true }).waitFor({ timeout: 15_000 });
    await recordDialog.getByText("Akaun Collection", { exact: true }).waitFor({ timeout: 15_000 });
    await recordDialog.getByText(values.accountNumber, { exact: true }).first().waitFor({ timeout: 15_000 });
    await recordDialog.getByText("Jumlah terkini", { exact: true }).waitFor({ timeout: 15_000 });
    await recordDialog.getByText(/RM\s*12\.34/).first().waitFor({ timeout: 15_000 });
    await recordDialog
      .getByText(formatIsoDateForSmokeButtonLabel(values.paymentDate), { exact: true })
      .first()
      .waitFor({ timeout: 15_000 });

    await page.waitForTimeout(200);
    assert(historyRequests.length === 0, "General Search Collection history must remain lazy until explicitly expanded");
    const historyResponsePromise = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return response.request().method() === "GET"
        && url.pathname === "/api/search/collection-history"
        && url.searchParams.get("page") === "1"
        && url.searchParams.get("pageSize") === "10";
    }, { timeout: 20_000 });
    await recordDialog.getByRole("button", { name: "Lihat sejarah" }).click();
    const historyResponse = await historyResponsePromise;
    assertSmokeResponseStatus(historyResponse, 200, "Load complete General Search Collection history");
    const historyPayload = await historyResponse.json();
    assert(historyPayload?.summary?.recordCount >= 1, "General Search history should report the matching Collection count");
    assert(Array.isArray(historyPayload?.items) && historyPayload.items.length >= 1, "General Search history should return matching entries");
    assert(historyRequests.length === 1, "General Search history expansion should issue one bounded page request");
    const historyPanel = recordDialog.getByTestId("general-search-collection-history");
    await historyPanel.getByText("Sejarah collection penuh", { exact: true }).waitFor({ timeout: 15_000 });
    await historyPanel.getByText("Collection pengguna", { exact: true }).last().waitFor({ timeout: 15_000 });
    await historyPanel.getByText(/RM\s*12\.34/).first().waitFor({ timeout: 15_000 });
    await historyPanel.getByRole("button", { name: "Tutup sejarah" }).click();
    await recordDialog.getByRole("button", { name: "Close" }).click();
    await recordDialog.waitFor({ state: "hidden", timeout: 15_000 });
  } finally {
    page.off("request", trackHistoryRequest);
  }

  await submitCollectionSmokeGeneralSearch(page, values.noRecordAccountNumber, "not_recorded");
  await page.getByText("Tiada rekod collection", { exact: true }).first().waitFor({ timeout: 15_000 });
};

const getInputByLabel = (page, labelText) =>
  page
    .locator("label", { hasText: labelText })
    .locator("xpath=..")
    .locator("input")
    .first();

const getDatePickerButtonByLabel = (page, labelText) =>
  page
    .locator("label", { hasText: labelText })
    .locator("xpath=..")
    .locator('button[type="button"]')
    .first();

const getOrdinalSuffix = (day) => {
  const normalizedDay = Number(day);
  const mod100 = normalizedDay % 100;
  if (mod100 >= 11 && mod100 <= 13) {
    return "th";
  }

  switch (normalizedDay % 10) {
    case 1:
      return "st";
    case 2:
      return "nd";
    case 3:
      return "rd";
    default:
      return "th";
  }
};

const parseIsoDateParts = (isoDate) => {
  const matched = String(isoDate || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  assert(matched, `Expected an ISO date in YYYY-MM-DD format, got "${String(isoDate || "")}"`);
  return {
    year: Number(matched[1]),
    month: Number(matched[2]),
    day: Number(matched[3]),
  };
};

const formatDatePickerDayLabel = (isoDate) => {
  const { year, month, day } = parseIsoDateParts(isoDate);
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekdayLabel = date.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const monthLabel = date.toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  return `${day}${getOrdinalSuffix(day)} ${monthLabel} (${weekdayLabel})`;
};

const formatDatePickerMonthCaption = (isoDate) => {
  const { year, month } = parseIsoDateParts(isoDate);
  const date = new Date(Date.UTC(year, month - 1, 1));
  const monthLabel = date.toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  return `${monthLabel} ${year}`;
};

const formatIsoDateForSmokeButtonLabel = (isoDate) => {
  const { year, month, day } = parseIsoDateParts(isoDate);
  return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
};

const getDatePickerDayButton = (page, isoDate) => {
  const { day } = parseIsoDateParts(isoDate);
  return page
    .locator('button[name="day"]:not(.day-outside):not([disabled])')
    .filter({ hasText: new RegExp(`^\\s*${day}\\s*$`) })
    .first();
};

const readCaptionMonthIndex = async (captionLocator) => {
  const captionText = String((await captionLocator.textContent()) || "").trim();
  const matched = captionText.match(/^([A-Za-z]+)\s+(\d{4})$/);
  assert(matched, `Could not parse date-picker month caption "${captionText}"`);
  const parsedMonthDate = new Date(`${matched[1]} 1, ${matched[2]} 00:00:00 UTC`);
  assert(!Number.isNaN(parsedMonthDate.getTime()), `Could not parse date-picker month caption "${captionText}"`);
  return parsedMonthDate.getUTCFullYear() * 12 + parsedMonthDate.getUTCMonth();
};

const setDateFieldValue = async (page, { labelText, value, buttonTestId }) => {
  const input = getInputByLabel(page, labelText);
  if (await input.isVisible().catch(() => false)) {
    await input.fill(value);
    return;
  }

  const button = buttonTestId
    ? page.getByTestId(buttonTestId).first()
    : getDatePickerButtonByLabel(page, labelText);
  await button.waitFor({ state: "visible", timeout: 15_000 });
  await button.click();

  const targetDayButtonByLabel = page.getByRole("button", { name: formatDatePickerDayLabel(value), exact: true }).last();
  const targetDayButton = getDatePickerDayButton(page, value);
  const clickTargetDayIfVisible = async () => {
    if (await targetDayButtonByLabel.isVisible().catch(() => false)) {
      await targetDayButtonByLabel.click();
      return true;
    }
    if (await targetDayButton.isVisible().catch(() => false)) {
      await targetDayButton.click();
      return true;
    }
    return false;
  };

  if (await clickTargetDayIfVisible()) {
    return;
  }

  const targetMonthCaptionText = formatDatePickerMonthCaption(value);
  const monthCaption = page.getByText(targetMonthCaptionText, { exact: true }).last();
  if (await monthCaption.isVisible().catch(() => false)) {
    if (await clickTargetDayIfVisible()) {
      return;
    }
  }

  const targetMonthIndex = (() => {
    const { year, month } = parseIsoDateParts(value);
    return year * 12 + (month - 1);
  })();
  const visibleMonthCaption = page
    .locator("div, span")
    .filter({ hasText: /^[A-Za-z]+\s+\d{4}$/ })
    .last();
  await visibleMonthCaption.waitFor({ state: "visible", timeout: 15_000 });

  for (let attempt = 0; attempt < 24; attempt += 1) {
    const currentMonthIndex = await readCaptionMonthIndex(visibleMonthCaption);
    if (currentMonthIndex === targetMonthIndex) {
      break;
    }

    const navigateButton = currentMonthIndex < targetMonthIndex
      ? page.getByRole("button", { name: "Go to next month" }).last()
      : page.getByRole("button", { name: "Go to previous month" }).last();
    await navigateButton.click();
  }

  if (await targetDayButtonByLabel.isVisible().catch(() => false)) {
    await targetDayButtonByLabel.click();
  } else {
    await targetDayButton.waitFor({ state: "visible", timeout: 15_000 });
    await targetDayButton.click();
  }

  if (buttonTestId) {
    const expectedVisibleValue = formatIsoDateForSmokeButtonLabel(value);
    await page.waitForFunction(
      ({ testId, expectedText }) => {
        const element = document.querySelector(`[data-testid="${testId}"]`);
        return Boolean(element?.textContent?.includes(expectedText));
      },
      { testId: buttonTestId, expectedText: expectedVisibleValue },
      { timeout: 15_000 },
    );
  }
};

const applySmokeCollectionNicknameSession = async (page, nickname) => {
  await page.evaluate((staffNickname) => {
    let username = String(localStorage.getItem("username") || "").trim().toLowerCase();
    let role = String(localStorage.getItem("role") || "user").trim().toLowerCase();

    try {
      const rawUser = localStorage.getItem("user");
      const parsedUser = rawUser ? JSON.parse(rawUser) : null;
      username = String(parsedUser?.username || username).trim().toLowerCase();
      role = String(parsedUser?.role || role).trim().toLowerCase();
    } catch {
      // Ignore stale localStorage shape differences during smoke.
    }

    sessionStorage.setItem("collection_staff_nickname", staffNickname);
    sessionStorage.setItem(
      "collection_staff_nickname_auth",
      JSON.stringify({
        nickname: staffNickname,
        username,
        role,
        verifiedAt: Date.now(),
      }),
    );
  }, nickname);
};

const waitForCollectionListResponse = async (page, searchValue, timeoutMs = 20_000) => {
  const normalizedSearchValue = String(searchValue || "").trim();
  return page.waitForResponse(
    (response) => {
      if (response.request().method() !== "GET") {
        return false;
      }

      let parsedUrl;
      try {
        parsedUrl = new URL(response.url());
      } catch {
        return false;
      }

      if (parsedUrl.pathname !== "/api/collection/list") {
        return false;
      }

      return String(parsedUrl.searchParams.get("search") || "").trim() === normalizedSearchValue;
    },
    { timeout: timeoutMs },
  );
};

const recordMatchesCollectionSearch = (record, searchValue) => {
  const normalizedSearchValue = String(searchValue || "").trim().toLowerCase();
  if (!normalizedSearchValue) {
    return false;
  }

  const candidateFields = [
    record?.customerName,
    record?.icNumber,
    record?.accountNumber,
    record?.batch,
    record?.customerPhone,
    record?.amount,
  ];

  return candidateFields.some((fieldValue) =>
    String(fieldValue ?? "").trim().toLowerCase().includes(normalizedSearchValue),
  );
};

const findVisibleCollectionRecord = async (page, searchValue, timeoutMs = 20_000) => {
  const normalizedSearchValue = String(searchValue || "").trim();
  const desktopRow = page.locator("tr", { hasText: normalizedSearchValue }).first();
  const mobileCard = page.locator("article", { hasText: normalizedSearchValue }).first();

  const waitForVisible = async (locator, surface) => {
    try {
      await locator.waitFor({ state: "visible", timeout: timeoutMs });
      return true;
    } catch (error) {
      if (process.env.SMOKE_LOCATOR_DIAGNOSTICS === "1") {
        const message = error instanceof Error ? error.message : String(error);
        errors.push(`Collection ${surface} locator did not become visible: ${message}`);
      }
      return false;
    }
  };

  if (await waitForVisible(desktopRow, "desktop row")) {
    return desktopRow;
  }

  if (await waitForVisible(mobileCard, "mobile card")) {
    return mobileCard;
  }

  return null;
};

const waitForCollectionRecordVisible = async (page, searchValue, timeoutMs = 20_000) => {
  const target = await findVisibleCollectionRecord(page, searchValue, timeoutMs);
  if (target) {
    return target;
  }

  throw new Error(`Collection record "${String(searchValue || "").trim()}" did not become visible.`);
};

const waitForCollectionRecordsSettled = async (page, timeoutMs = 8_000) => {
  const recordsPage = page.getByTestId("collection-records-page");
  try {
    // Filter controls are unmounted while collapsed. Observe the actual records
    // lifecycle instead, including after applying a filter closes the panel.
    await recordsPage.getByText("Loading records...", { exact: true }).waitFor({ state: "hidden", timeout: timeoutMs });
    await recordsPage.locator('[aria-busy="true"]').filter({ has: page.locator("#collection-records-page-size") }).waitFor({ state: "hidden", timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
};

const openCollectionRecordsFilters = async (page) => {
  const panel = page.locator("#collection-records-filter-panel");
  if (!(await panel.isVisible())) {
    await page.getByTestId("collection-records-filter-toggle").click();
  }
  await panel.waitFor({ state: "visible", timeout: 15_000 });
  return panel;
};

const filterCollectionRecordsBySearch = async (page, searchValue) => {
  const normalizedSearchValue = String(searchValue || "").trim();
  // This flow explicitly uses the desktop layout; help-copy changes must not
  // break the shared search used by stale-delete, settlement and receipt smoke.
  const searchInput = page.locator("#collection-records-search");
  let lastListResponse = null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    // Arm before typing: the old unfiltered row can still be visible during
    // the search debounce. Opening its menu then races the pending refresh.
    const autoResponsePromise = waitForCollectionListResponse(page, normalizedSearchValue, 1_500).catch(() => null);
    if (attempt > 0) {
      await searchInput.fill("");
    }
    await searchInput.fill(normalizedSearchValue);

    const autoResponse = await autoResponsePromise;
    if (autoResponse) {
      lastListResponse = autoResponse;
      const autoPayload = await autoResponse.json().catch(() => null);
      if (autoResponse.status() === 429) {
        await waitForRateLimitRecovery(autoPayload, 1_000);
        continue;
      }

      const autoRecords = Array.isArray(autoPayload?.records) ? autoPayload.records : [];
      if (autoRecords.some((record) => recordMatchesCollectionSearch(record, normalizedSearchValue))) {
        if (await waitForCollectionRecordsSettled(page)) {
          return waitForCollectionRecordVisible(page, normalizedSearchValue, 10_000);
        }
        continue;
      }
    }

    if (!(await waitForCollectionRecordsSettled(page))) {
      continue;
    }

    const filterPanel = await openCollectionRecordsFilters(page);
    const filterButton = filterPanel.getByRole("button", { name: "Filter", exact: true });
    const listResponsePromise = waitForCollectionListResponse(page, normalizedSearchValue, 5_000).catch(() => null);
    await filterButton.click();
    await filterPanel.waitFor({ state: "hidden", timeout: 15_000 });
    const listResponse = await listResponsePromise;
    if (listResponse) {
      lastListResponse = listResponse;
      const payload = await listResponse.json().catch(() => null);

      if (listResponse.status() === 429) {
        await waitForRateLimitRecovery(payload, 1_000);
        continue;
      }

      const records = Array.isArray(payload?.records) ? payload.records : [];
      if (records.some((record) => recordMatchesCollectionSearch(record, normalizedSearchValue))) {
        if (await waitForCollectionRecordsSettled(page)) {
          return waitForCollectionRecordVisible(page, normalizedSearchValue, 10_000);
        }
        continue;
      }
    }

    // A repeated query may use the existing cache instead of making a request.
    // Still require the explicit Filter action and a settled loading state.
    if (!(await waitForCollectionRecordsSettled(page))) continue;
    const delayedTarget = await findVisibleCollectionRecord(page, normalizedSearchValue, 5_000);
    if (delayedTarget) {
      return delayedTarget;
    }
  }

  throw new Error(
    `Collection records search did not surface "${normalizedSearchValue}" after filtering. `
    + `Last status: ${lastListResponse ? lastListResponse.status() : "unknown"}`,
  );
};

const fillReceiptAmountInput = async (scope, amountValue) => {
  const receiptAmountInput = scope.getByPlaceholder("Receipt Amount (RM)").last();
  await receiptAmountInput.waitFor({ timeout: 15_000 });
  await receiptAmountInput.fill(amountValue);
};

const closeReceiptPreviewDialog = async (page) => {
  const previewHeading = page.getByRole("heading", { name: "Receipt Preview" });
  await previewHeading.waitFor({ timeout: 15_000 });
  await page
    .getByRole("dialog")
    .locator("button")
    .filter({ hasText: /^Close$/ })
    .first()
    .click();
  await previewHeading.waitFor({ state: "hidden", timeout: 15_000 });
};

const cleanupCollectionReceiptSmokeRecord = async (context, {
  recordId,
  accountNumber,
  expectedUpdatedAt,
}) => {
  let targetRecordId = String(recordId || "").trim();
  let targetVersion = String(expectedUpdatedAt || "").trim();
  let targetManualSettlement = null;

  if (accountNumber) {
    const params = new URLSearchParams();
    params.set("search", accountNumber);
    params.set("limit", "10");
    const listResponse = await apiJsonRequestWithRetry(
      context,
      "GET",
      `/api/collection/list?${params.toString()}`,
      undefined,
      [200],
    );
    const records = Array.isArray(listResponse.payload?.records)
      ? listResponse.payload.records
      : [];
    const matchedRecord = records.find((record) => (
      (targetRecordId && String(record?.id || "").trim() === targetRecordId)
      || String(record?.accountNumber || "").trim() === accountNumber
    ));
    if (matchedRecord) {
      targetRecordId = String(matchedRecord.id || "").trim();
      targetVersion = String(
        matchedRecord.updatedAt || matchedRecord.createdAt || targetVersion || "",
      ).trim();
      targetManualSettlement = matchedRecord.manualSettlement ?? null;
    }
  }

  if (!targetRecordId) {
    return;
  }

  const manualSettlementVersion = Number(targetManualSettlement?.version);
  if (
    targetManualSettlement?.status === "ACTIVE"
    && Number.isSafeInteger(manualSettlementVersion)
    && manualSettlementVersion > 0
  ) {
    const revokeResponse = await apiJsonRequestWithRetry(
      context,
      "DELETE",
      `/api/collection/${encodeURIComponent(targetRecordId)}/manual-settlement`,
      {
        expectedVersion: manualSettlementVersion,
        revokeReason: "Synthetic smoke cleanup after interrupted verification.",
        confirmed: true,
      },
      [200, 404],
    );
    const revokedRecord = revokeResponse.payload?.record;
    targetVersion = String(
      revokedRecord?.updatedAt || revokedRecord?.createdAt || targetVersion || "",
    ).trim();
  }

  await apiJsonRequest(
    context,
    "DELETE",
    `/api/collection/${encodeURIComponent(targetRecordId)}`,
    targetVersion ? { expectedUpdatedAt: targetVersion } : undefined,
    [200, 404],
  );
};

const cleanupBackupByName = async (context, backupName) => {
  const normalizedName = String(backupName || "").trim();
  if (!normalizedName) {
    return;
  }

  const params = new URLSearchParams();
  params.set("searchName", normalizedName);
  params.set("pageSize", "25");
  const listResponse = await apiJsonRequestWithRetry(
    context,
    "GET",
    `/api/backups?${params.toString()}`,
    undefined,
    [200],
  );
  const backups = Array.isArray(listResponse.payload?.backups)
    ? listResponse.payload.backups
    : [];

  for (const backup of backups) {
    if (String(backup?.name || "").trim() !== normalizedName) {
      continue;
    }

    await apiJsonRequest(
      context,
      "DELETE",
      `/api/backups/${encodeURIComponent(String(backup.id || "").trim())}`,
      undefined,
      [200, 404],
    );
  }
};

const readJsonResponseBody = async (response) => {
  const rawText = await response.text().catch(() => "");
  try {
    return rawText ? JSON.parse(rawText) : null;
  } catch {
    return null;
  }
};

const waitForBackupJobTerminal = async (context, jobId, timeoutMs = BACKUP_JOB_TIMEOUT_MS) => {
  const normalizedJobId = String(jobId || "").trim();
  assert(normalizedJobId, "backup smoke expected the create response to include a job id");

  const deadline = Date.now() + timeoutMs;
  let lastJob = null;

  while (Date.now() < deadline) {
    const response = await apiJsonRequestWithRetry(
      context,
      "GET",
      `/api/backups/jobs/${encodeURIComponent(normalizedJobId)}`,
      undefined,
      [200],
    );
    lastJob = response.payload;
    const status = String(lastJob?.status || "").trim().toLowerCase();

    if (status === "completed") {
      return lastJob;
    }

    if (status === "failed") {
      const message = String(lastJob?.error?.message || "Backup background job failed.").trim();
      throw new Error(`Backup background job ${normalizedJobId} failed: ${message}`);
    }

    await waitMs(BACKUP_JOB_POLL_INTERVAL_MS);
  }

  throw new Error(
    `Backup background job ${normalizedJobId} did not finish within ${timeoutMs}ms. Last status: ${String(lastJob?.status || "unknown")}`,
  );
};

const checkCollectionManualSettlementV9UiFlow = async (page, context, tracker) => {
  const [nickname] = await ensureCollectionSmokeNicknames(context);
  const uniqueSuffix = `${Date.now()}`;
  const paymentDate = getLocalIsoDate();
  const customerName = `Smoke Manual POOL ${uniqueSuffix}`;
  const icNumber = `880101${uniqueSuffix.slice(-6)}`;
  const customerPhone = `011${uniqueSuffix.slice(-7)}`;
  const accountNumber = `SMOKE-POOL-${uniqueSuffix}`;
  const cardNumber = "4377044001076221";
  let recordId = "";
  let expectedUpdatedAt = "";
  let sourceImport = null;

  try {
    sourceImport = await createCollectionSmokeSourceImport(context, {
      accountNumber,
      billingPrincipalOsp: "400.00",
      callingDate: paymentDate,
      cardNumber,
      customerName,
      customerPhone,
      dcSts: "3",
      icNumber,
      totalDue: "500.00",
      uniqueSuffix,
    });
    const createResponse = await apiJsonRequestWithRetry(context, "POST", "/api/collection", {
      customerName,
      icNumber,
      customerPhone,
      accountNumber,
      sourceImportId: sourceImport.id,
      agingBucket: "D3",
      batch: "P10",
      paymentDate,
      amount: "150.00",
      collectionStaffNickname: nickname,
    }, [200]);
    const createdRecord = createResponse.payload?.record;
    recordId = String(createdRecord?.id || "").trim();
    expectedUpdatedAt = String(createdRecord?.updatedAt || createdRecord?.createdAt || "").trim();
    assert(recordId && expectedUpdatedAt, "manual POOL smoke should create a versioned Collection record");
    assert(
      createdRecord?.automaticCpStatus === "cp"
      && createdRecord?.cpStatus === "cp"
      && String(createdRecord?.amount || "") === "150.00"
      && String(createdRecord?.totalDue || "") === "500.00",
      "manual POOL smoke fixture must begin as an unsettled RM150 of RM500 user Collection",
    );

    await applySmokeCollectionNicknameSession(page, nickname);
    await page.setViewportSize({ width: 1440, height: 900 });
    await navigateForSmoke(page, "/collection/records");
    await page.getByRole("navigation", { name: "Collection sections", exact: true })
      .getByRole("button", { name: "View Rekod Collection", exact: true })
      .waitFor({ timeout: 15_000 });
    const recordFilters = await openCollectionRecordsFilters(page);
    await recordFilters.locator("#collection-records-leader-desktop").waitFor({ timeout: 15_000 });
    await page.getByTestId("collection-records-filter-toggle").click();
    await recordFilters.waitFor({ state: "hidden", timeout: 15_000 });
    let targetRow = await filterCollectionRecordsBySearch(page, accountNumber);
    await targetRow.getByText(cardNumber, { exact: true }).waitFor({ timeout: 15_000 });
    await targetRow.getByRole("button", { name: /^Actions for record / }).click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();

    let editDialog = page.getByRole("dialog").filter({
      has: page.getByRole("heading", { name: "Edit Collection Record" }),
    }).first();
    await editDialog.waitFor({ timeout: 15_000 });
    const manualPanel = editDialog.locator("section[aria-labelledby='manual-settlement-heading']");
    await manualPanel.getByText("Manual Verified ABORT", { exact: false }).waitFor({ timeout: 15_000 });
    await manualPanel.locator("#manual-pool-amount").fill("350.00");
    await manualPanel.locator("#manual-settlement-date").fill(paymentDate);
    await manualPanel.locator("#manual-settlement-reference").fill(`POOL-${uniqueSuffix}`);
    await manualPanel.locator("#manual-settlement-note").fill("Verified external payment smoke evidence.");
    await manualPanel.getByRole("checkbox").first().click();
    const verifyResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "PUT"
      && new URL(response.url()).pathname === `/api/collection/${recordId}/manual-settlement`
    ));
    await manualPanel.getByRole("button", { name: "Verify Manual ABORT" }).click();
    const verifyResponse = await verifyResponsePromise;
    assertSmokeResponseStatus(verifyResponse, 200, "Verify Manual ABORT with separate POOL evidence");
    const verifyPayload = await verifyResponse.json();
    const verifiedRecord = verifyPayload?.record;
    expectedUpdatedAt = String(verifiedRecord?.updatedAt || verifiedRecord?.createdAt || expectedUpdatedAt).trim();
    assert(
      String(verifiedRecord?.amount || "") === "150.00"
      && String(verifiedRecord?.cumulativeCollected || "") === "150.00"
      && String(verifiedRecord?.manualSettlement?.poolAmount || "") === "350.00"
      && String(verifiedRecord?.manualSettlement?.effectiveTotal || "") === "500.00"
      && verifiedRecord?.automaticCpStatus === "cp"
      && verifiedRecord?.cpStatus === "abort_cp",
      "manual settlement must change effective status without crediting RM350 POOL to Collection",
    );
    await manualPanel.getByText("EFFECTIVE", { exact: true }).waitFor({ timeout: 15_000 });
    assert(await editDialog.locator("#edit-collection-amount").inputValue() === "150.00", "manual POOL must leave the editable user Collection amount at RM150");

    const verifyHistoryResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "GET"
      && new URL(response.url()).pathname === `/api/collection/${recordId}/manual-settlement/history`
    ));
    await manualPanel.getByRole("button", { name: "Audit history" }).click();
    assertSmokeResponseStatus(await verifyHistoryResponsePromise, 200, "Load Manual ABORT verification audit history");
    await manualPanel.getByText("VERIFIED", { exact: true }).waitFor({ timeout: 15_000 });
    await editDialog.getByRole("button", { name: "Cancel" }).click();
    await editDialog.waitFor({ state: "hidden", timeout: 15_000 });

    await navigateForSmoke(page, "/general-search");
    await submitCollectionSmokeGeneralSearch(page, accountNumber, "recorded");
    await page.getByText("Collection direkodkan", { exact: true }).first().waitFor({ timeout: 15_000 });
    await page.getByTestId("button-view-0").click();
    const recordDialog = page.getByRole("dialog").filter({
      has: page.getByRole("heading", { name: "Record Details" }),
    }).first();
    await recordDialog.waitFor({ timeout: 15_000 });
    const searchHistoryResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "GET"
      && new URL(response.url()).pathname === "/api/search/collection-history"
    ));
    await recordDialog.getByRole("button", { name: "Lihat sejarah" }).click();
    const searchHistoryResponse = await searchHistoryResponsePromise;
    assertSmokeResponseStatus(searchHistoryResponse, 200, "Load General Search history with separate POOL entry");
    const searchHistory = await searchHistoryResponse.json();
    assert(
      String(searchHistory?.summary?.collectionAmount || "") === "150.00"
      && String(searchHistory?.summary?.poolAmount || "") === "350.00"
      && searchHistory?.summary?.effectiveStatus === "abort_cp"
      && searchHistory?.items?.some((item) => item?.kind === "collection" && String(item.amount) === "150.00")
      && searchHistory?.items?.some((item) => item?.kind === "pool" && String(item.amount) === "350.00"),
      "General Search must expose user Collection and POOL as distinct canonical history entries",
    );
    const historyPanel = recordDialog.getByTestId("general-search-collection-history");
    await historyPanel.getByText("POOL / bayaran luaran", { exact: true }).waitFor({ timeout: 15_000 });
    await historyPanel.getByText("Collection pengguna", { exact: true }).last().waitFor({ timeout: 15_000 });
    await recordDialog.getByRole("button", { name: "Close" }).click();
    await recordDialog.waitFor({ state: "hidden", timeout: 15_000 });

    await navigateForSmoke(page, "/collection/records");
    targetRow = await filterCollectionRecordsBySearch(page, accountNumber);
    await targetRow.getByRole("button", { name: /^Actions for record / }).click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    editDialog = page.getByRole("dialog").filter({
      has: page.getByRole("heading", { name: "Edit Collection Record" }),
    }).first();
    await editDialog.waitFor({ timeout: 15_000 });
    const revokePanel = editDialog.locator("section[aria-labelledby='manual-settlement-heading']");
    await revokePanel.locator("#manual-revoke-reason").fill("Synthetic smoke revocation after verification.");
    await revokePanel.getByRole("checkbox").last().click();
    const revokeResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "DELETE"
      && new URL(response.url()).pathname === `/api/collection/${recordId}/manual-settlement`
    ));
    await revokePanel.getByRole("button", { name: "Revoke Manual ABORT" }).click();
    const revokeResponse = await revokeResponsePromise;
    assertSmokeResponseStatus(revokeResponse, 200, "Revoke Manual ABORT while retaining its audit history");
    const revokePayload = await revokeResponse.json();
    const revokedRecord = revokePayload?.record;
    expectedUpdatedAt = String(revokedRecord?.updatedAt || revokedRecord?.createdAt || expectedUpdatedAt).trim();
    assert(
      String(revokedRecord?.amount || "") === "150.00"
      && revokedRecord?.automaticCpStatus === "cp"
      && revokedRecord?.cpStatus === "cp"
      && revokedRecord?.manualSettlement?.status === "REVOKED",
      "revoking Manual ABORT must restore automatic CP without changing user Collection",
    );
    const revokeHistoryResponsePromise = page.waitForResponse((response) => (
      response.request().method() === "GET"
      && new URL(response.url()).pathname === `/api/collection/${recordId}/manual-settlement/history`
    ));
    await revokePanel.getByRole("button", { name: "Audit history" }).click();
    assertSmokeResponseStatus(await revokeHistoryResponsePromise, 200, "Load retained Manual ABORT revoke history");
    await revokePanel.locator("strong").filter({ hasText: /^REVOKED$/ }).waitFor({ timeout: 15_000 });
    await editDialog.getByRole("button", { name: "Cancel" }).click();

    consumeExpectedCollectionPurgeSummaryRateLimit(tracker);
    consumeExpectedCollectionListRateLimit(tracker, accountNumber);
    consumeExpectedCollectionRecordsBootstrapRateLimitNoise(tracker, accountNumber);
    tracker.assertClean("Collection Manual Verified ABORT V9 UI flow");
    tracker.clear();
  } finally {
    await cleanupCollectionReceiptSmokeRecord(context, {
      recordId,
      accountNumber,
      expectedUpdatedAt,
    }).catch((error) => recordBestEffortFailure("cleanup Manual ABORT V9 Collection record", error));
    if (sourceImport?.id) {
      await apiJsonRequestWithRetry(
        context,
        "DELETE",
        `/api/imports/${encodeURIComponent(sourceImport.id)}`,
        undefined,
        [200, 404],
      ).catch((error) => recordBestEffortFailure("cleanup Manual ABORT V9 source import", error));
    }
  }
};

const checkCollectionReceiptUiFlow = async (page, context, tracker) => {
  const [nickname] = await ensureCollectionSmokeNicknames(context);
  const uniqueSuffix = `${Date.now()}`;
  const customerName = `Smoke Receipt ${uniqueSuffix}`;
  const icNumber = `900101${uniqueSuffix.slice(-6)}`;
  const customerPhone = `012${uniqueSuffix.slice(-7)}`;
  const accountNumber = `SMOKE-RCPT-${uniqueSuffix}`;
  const noRecordAccountNumber = `SMOKE-NONE-${uniqueSuffix}`;
  const saveReceiptName = "receipt-smoke-save.png";
  const replaceReceiptName = "receipt-replace.png";
  const saveReceiptPath = await ensureCollectionSmokeAsset(saveReceiptName);
  const replaceReceiptPath = await ensureCollectionSmokeAsset(replaceReceiptName);
  const paymentDate = getLocalIsoDate();
  let recordId = "";
  let expectedUpdatedAt = "";
  let recordDeleted = false;
  let sourceImport = null;

  try {
    sourceImport = await createCollectionSmokeSourceImport(context, {
      accountNumber,
      customerName,
      customerPhone,
      icNumber,
      noRecordAccountNumber,
      callingDate: paymentDate,
      uniqueSuffix,
    });
    await navigateForSmoke(page, "/collection/save");
    await page.getByRole("navigation", { name: "Collection sections", exact: true })
      .getByRole("button", { name: "Simpan Collection Individual", exact: true })
      .waitFor();

    // Superuser saves require an explicit UI selection, not a browser auth marker.
    const nicknamePicker = page.locator("#save-collection-superuser-nickname");
    await nicknamePicker.waitFor({ state: "visible", timeout: 15_000 });
    assert(
      await page.locator("#save-collection-customer-name").count() === 0,
      "superuser save form should wait for an explicit nickname selection",
    );
    await nicknamePicker.click();
    await page.getByRole("button", { name: nickname, exact: true }).click();
    await page.locator("#save-collection-customer-name").waitFor({ state: "visible", timeout: 15_000 });
    assert(
      (await nicknamePicker.innerText()).includes(nickname),
      "collection receipt smoke should show the selected superuser nickname",
    );

    await getInputByLabel(page, "Customer Name").fill(customerName);
    await getInputByLabel(page, "IC Number").fill(icNumber);
    await getInputByLabel(page, "Customer Phone Number").fill(customerPhone);
    await getInputByLabel(page, "Account Number").fill(accountNumber);
    await setDateFieldValue(page, {
      labelText: "Payment Date",
      value: paymentDate,
      buttonTestId: "save-collection-payment-date",
    });
    // Register the listener before the last matching field becomes valid.
    const [sourceMatchResponse] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().method() === "POST"
          && new URL(response.url()).pathname === "/api/collection/source-matches",
      ),
      getInputByLabel(page, "Amount (RM)").fill("12.34"),
    ]);
    await page.locator('input[type="file"]').setInputFiles(saveReceiptPath);
    await page.getByText(saveReceiptName).first().waitFor({ timeout: 15_000 });
    await fillReceiptAmountInput(page, "12.34");

    const sourceMatchRawText = await sourceMatchResponse.text();
    const sourceMatchPayload = sourceMatchRawText ? JSON.parse(sourceMatchRawText) : {};
    assert(
      sourceMatchResponse.status() === 200,
      [
        `collection receipt UI smoke should match a Saved source with HTTP 200, got ${sourceMatchResponse.status()}`,
        `response body: ${sourceMatchRawText || "(empty)"}`,
      ].join("\n"),
    );
    const matchedSource = Array.isArray(sourceMatchPayload?.matches)
      ? sourceMatchPayload.matches.find((match) => match?.sourceImportId === sourceImport.id)
      : null;
    assert(matchedSource, "collection receipt UI smoke should find its Saved source import");
    assert(
      String(matchedSource.totalDue || "") === "12.34",
      "collection receipt UI smoke should receive TOTAL DUE from the Saved source",
    );
    assert(
      String(matchedSource.callingDate || "") === paymentDate
      && String(matchedSource.existingCumulative || "") === "0.00"
      && String(matchedSource.projectedCumulative || "") === "12.34"
      && matchedSource.projectedCpStatus === "abort_cp",
      "collection receipt UI smoke should receive authoritative Calling Date and cumulative settlement",
    );

    await page.locator("#save-collection-source-match-status")
      .filter({ hasText: "Padanan Saved ditemui." }).waitFor({ timeout: 15_000 });

    const createResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "POST"
        && new URL(response.url()).pathname === "/api/collection",
    );
    await page.getByRole("button", { name: "Save Collection" }).click();
    const createResponse = await createResponsePromise;
    const createRawText = await createResponse.text();
    const createPayload = createRawText ? JSON.parse(createRawText) : {};
    assert(
      createResponse.status() === 200,
      [
        `collection receipt UI smoke should create a record with HTTP 200, got ${createResponse.status()}`,
        `response body: ${createRawText || "(empty)"}`,
      ].join("\n"),
    );
    recordId = String(createPayload?.record?.id || "").trim();
    expectedUpdatedAt = String(
      createPayload?.record?.updatedAt || createPayload?.record?.createdAt || "",
    ).trim();
    assert(recordId, "collection receipt UI smoke should receive a created record id");
    assert(expectedUpdatedAt, "collection receipt UI smoke should capture the created record version");
    assert(
      createPayload?.record?.collectionStaffNickname === nickname
      && createPayload?.record?.createdByLogin === username,
      "collection receipt UI smoke should persist the selected nickname and authenticated superuser actor",
    );
    assert(
      String(createPayload?.record?.sourceImportId || "").trim() === sourceImport.id,
      "collection receipt UI smoke should persist the backend-selected verified Saved source import",
    );
    assert(
      String(createPayload?.record?.sourceDataRowId || "").trim(),
      "collection receipt UI smoke should server-link the exact matching Saved data row",
    );
    assert(
      createPayload?.record?.agingBucket === "D6",
      "collection receipt UI smoke should persist the source-row Aging bucket",
    );
    assert(
      createPayload?.record?.totalDue === "12.34"
      && createPayload?.record?.billingPrincipalOsp === "10.00"
      && createPayload?.record?.callingDate === paymentDate
      && createPayload?.record?.cumulativeCollected === "12.34"
      && createPayload?.record?.cpStatus === "abort_cp",
      "collection receipt UI smoke should persist Saved coverage and derive Abort CP at TOTAL DUE",
    );
    await page.waitForTimeout(250);

    await verifyCollectionSmokeGeneralSearch(page, {
      accountNumber,
      nickname,
      noRecordAccountNumber,
      paymentDate,
      sourceImportName: sourceImport.name,
    });

    await navigateForSmoke(page, "/collection/records");
    await page.getByRole("navigation", { name: "Collection sections", exact: true })
      .getByRole("button", { name: "View Rekod Collection", exact: true })
      .waitFor();
    let targetRow = await filterCollectionRecordsBySearch(page, accountNumber);
    // Source provenance belongs to the full view; records now start compact.
    await page.getByRole("group", { name: "Paparan rekod", exact: true })
      .getByRole("button", { name: "Lengkap", exact: true }).click();
    await targetRow.getByText(sourceImport.name, { exact: true }).waitFor({ timeout: 15_000 });

    await targetRow.getByRole("button", { name: /^(?:Lihat \d+ resit untuk|View \d+ receipts? for) / }).click();
    await page.getByText(saveReceiptName).first().waitFor({ timeout: 15_000 });
    await closeReceiptPreviewDialog(page);

    await targetRow.getByRole("button", { name: /^Actions for record / }).click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    const editDialog = page.getByRole("dialog").filter({
      has: page.getByRole("heading", { name: "Edit Collection Record" }),
    }).first();
    await editDialog.waitFor({ timeout: 15_000 });
    await editDialog.getByText(saveReceiptName).first().waitFor({ timeout: 15_000 });
    await editDialog.getByRole("button", { name: "Remove" }).first().click();
    await editDialog.locator('input[type="file"]').setInputFiles(replaceReceiptPath);
    await editDialog.getByText(replaceReceiptName).first().waitFor({ timeout: 15_000 });
    await editDialog.getByText("Replacement Pending").first().waitFor({ timeout: 15_000 });
    await fillReceiptAmountInput(editDialog, "12.34");

    const firstUpdatePayload = await submitCollectionRecordDialogSaveWithRetry(
      page,
      editDialog,
      recordId,
      "collection receipt UI smoke should update record with HTTP 200,",
    );
    expectedUpdatedAt = String(
      firstUpdatePayload?.record?.updatedAt || firstUpdatePayload?.record?.createdAt || expectedUpdatedAt,
    ).trim();
    await editDialog.waitFor({ state: "hidden", timeout: 15_000 });

    targetRow = await filterCollectionRecordsBySearch(page, accountNumber);
    await targetRow.getByRole("button", { name: /^(?:Lihat \d+ resit untuk|View \d+ receipts? for) / }).click();
    await page.getByText(replaceReceiptName).first().waitFor({ timeout: 15_000 });
    await closeReceiptPreviewDialog(page);

    await targetRow.getByRole("button", { name: /^Actions for record / }).click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    const removeDialog = page.getByRole("dialog").filter({
      has: page.getByRole("heading", { name: "Edit Collection Record" }),
    }).first();
    await removeDialog.waitFor({ timeout: 15_000 });
    await removeDialog.getByText(replaceReceiptName).first().waitFor({ timeout: 15_000 });
    await removeDialog.getByRole("button", { name: "Remove" }).first().click();

    const removePayload = await submitCollectionRecordDialogSaveWithRetry(
      page,
      removeDialog,
      recordId,
      "collection receipt UI smoke should remove receipt with HTTP 200,",
    );
    expectedUpdatedAt = String(
      removePayload?.record?.updatedAt || removePayload?.record?.createdAt || expectedUpdatedAt,
    ).trim();
    await removeDialog.waitFor({ state: "hidden", timeout: 15_000 });

    await page.waitForTimeout(1_500);
    const postRemoveParams = new URLSearchParams();
    postRemoveParams.set("search", accountNumber);
    postRemoveParams.set("limit", "10");
    const postRemoveResponse = await apiJsonRequestWithRetry(
      context,
      "GET",
      `/api/collection/list?${postRemoveParams.toString()}`,
      undefined,
      [200],
    );
    const postRemoveRecords = Array.isArray(postRemoveResponse.payload?.records)
      ? postRemoveResponse.payload.records
      : [];
    const postRemoveRecord = postRemoveRecords.find(
      (record) => String(record?.accountNumber || "").trim() === accountNumber,
    );
    assert(postRemoveRecord, "collection receipt UI smoke should still find the edited record after receipt removal");
    assert(
      Array.isArray(postRemoveRecord.receipts) && postRemoveRecord.receipts.length === 0,
      "collection receipt UI smoke should leave the record without any linked receipts after removal",
    );
    expectedUpdatedAt = String(
      postRemoveRecord.updatedAt || postRemoveRecord.createdAt || expectedUpdatedAt,
    ).trim();

    consumeExpectedCollectionPatchRateLimit(tracker, recordId);
    consumeExpectedCollectionPurgeSummaryRateLimit(tracker);
    consumeExpectedCollectionListRateLimit(tracker, accountNumber);
    consumeExpectedCollectionRecordsBootstrapRateLimitNoise(tracker, accountNumber);
    tracker.assertClean("collection receipt UI flow");
    tracker.clear();
  } finally {
    if (!recordDeleted) {
      await cleanupCollectionReceiptSmokeRecord(context, {
        recordId,
        accountNumber,
        expectedUpdatedAt,
      }).catch((error) => recordBestEffortFailure("cleanup collection receipt smoke record", error));
    }
    if (sourceImport?.id) {
      await apiJsonRequestWithRetry(
        context,
        "DELETE",
        `/api/imports/${encodeURIComponent(sourceImport.id)}`,
        undefined,
        [200, 404],
      ).catch((error) => recordBestEffortFailure("cleanup collection smoke source import", error));
    }
  }
};

const checkBackupRestoreUiFlow = async (page, context, tracker) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await navigateForSmoke(page, "/settings?section=backup-restore");
  await page.locator("#main-content").getByRole("heading", { name: "Backup & Restore", exact: true }).waitFor();

  if (await page.getByTestId("button-create-backup").count() === 0) {
    consumeExpectedBackupRestoreBootstrapRateLimitNoise(tracker);
    consumeExpectedBackupJobRateLimit(tracker);
    tracker.assertClean("backup restore UI flow");
    tracker.clear();
    return;
  }

  const backupName = `Smoke UI Backup ${Date.now()}`;
  let backupDeleted = false;

  try {
    await page.getByTestId("button-create-backup").click();
    await page.getByText("Create New Backup").first().waitFor({ timeout: 15_000 });
    await page.getByTestId("input-backup-name").fill(backupName);
    const createResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "POST"
        && response.url().includes("/api/backups?async=1"),
      { timeout: 30_000 },
    );
    await page.getByTestId("button-confirm-create").click();
    const createResponse = await createResponsePromise;
    const createPayload = await readJsonResponseBody(createResponse);
    assert(
      createResponse.status() === 202,
      `backup create UI smoke expected a queued job response, got ${createResponse.status()}`,
    );
    const backupJob = await waitForBackupJobTerminal(context, createPayload?.job?.id);
    assert(
      String(backupJob?.backupName || "").trim() === backupName,
      "backup create UI smoke completed a job with an unexpected backup name",
    );

    const createdBackupItem = page
      .locator('[data-testid^="backup-item-"]')
      .filter({ hasText: backupName })
      .first();
    await createdBackupItem.waitFor({ state: "visible", timeout: 20_000 }).catch(async () => {
      await navigateForSmoke(page, "/settings?section=backup-restore");
      await page.locator("#main-content").getByRole("heading", { name: "Backup & Restore", exact: true }).waitFor();
      await createdBackupItem.waitFor({ state: "visible", timeout: 30_000 });
    });

    await createdBackupItem.getByRole("button", { name: "Delete" }).click();
    await page.getByText("Delete Backup?").first().waitFor({ timeout: 15_000 });
    await page.getByTestId("button-confirm-delete").click();
    await createdBackupItem.waitFor({ state: "hidden", timeout: 60_000 });
    backupDeleted = true;

    consumeExpectedRecoveredBackupListRateLimit(tracker);
    consumeExpectedBackupJobRateLimit(tracker);
    tracker.assertClean("backup restore UI flow");
    tracker.clear();
  } finally {
    if (!backupDeleted) {
      await cleanupBackupByName(context, backupName).catch((error) => (
        recordBestEffortFailure("cleanup backup restore smoke artifact", error)
      ));
    }
  }
};

const fetchCollectionSummaryYear = async (context, year, nicknames) => {
  const params = new URLSearchParams();
  params.set("year", String(year));
  if (Array.isArray(nicknames) && nicknames.length > 0) {
    params.set("nicknames", nicknames.join(","));
  }
  const response = await apiJsonRequestWithRetry(
    context,
    "GET",
    `/api/collection/summary?${params.toString()}`,
    undefined,
    [200],
  );
  return response.payload;
};

const fetchNicknameSummary = async (context, { from, to, nicknames }) => {
  const params = new URLSearchParams();
  params.set("from", from);
  params.set("to", to);
  params.set("nicknames", nicknames.join(","));
  params.set("summaryOnly", "1");
  const response = await apiJsonRequestWithRetry(
    context,
    "GET",
    `/api/collection/nickname-summary?${params.toString()}`,
    undefined,
    [200],
  );
  return response.payload;
};

const fetchDailyOverview = async (context, { year, month, usernames }) => {
  const params = new URLSearchParams();
  params.set("year", String(year));
  params.set("month", String(month));
  params.set("usernames", usernames.join(","));
  const response = await apiJsonRequestWithRetry(
    context,
    "GET",
    `/api/collection/daily/overview?${params.toString()}`,
    undefined,
    [200],
  );
  return response.payload;
};

const checkCollectionMutationConsistency = async (context) => {
  const [nicknameA, nicknameB] = await ensureCollectionSmokeNicknames(context);
  assert(nicknameA && nicknameB, "collection mutation smoke requires two active nicknames");

  const now = new Date();
  const yearA = now.getFullYear();
  const monthA = now.getMonth() + 1;
  const monthB = monthA === 1 ? 12 : monthA - 1;
  const yearB = monthA === 1 ? yearA - 1 : yearA;
  const dateA = toIsoDate(yearA, monthA, Math.max(1, Math.min(now.getDate(), 10)));
  const dateB = toIsoDate(yearB, monthB, Math.min(15, getDaysInMonth(yearB, monthB)));
  const rangeFrom = toIsoDate(yearB, monthB, 1);
  const rangeTo = dateA;
  const scopedNicknames = [nicknameA, nicknameB];
  const initialAmount = 111.11;
  const bumpedAmount = 333.33;
  const monthlyTarget = 100000;

  const readMonthTotals = async () => {
    const summaryYearA = await fetchCollectionSummaryYear(context, yearA, scopedNicknames);
    const summaryYearB = yearA === yearB
      ? summaryYearA
      : await fetchCollectionSummaryYear(context, yearB, scopedNicknames);
    return {
      monthATotal: readMonthTotalAmount(summaryYearA, monthA),
      monthBTotal: readMonthTotalAmount(summaryYearB, monthB),
    };
  };

  const readNicknameTotals = async () => {
    const summary = await fetchNicknameSummary(context, {
      from: rangeFrom,
      to: rangeTo,
      nicknames: scopedNicknames,
    });
    return {
      nicknameATotal: readNicknameTotalAmount(summary, nicknameA),
      nicknameBTotal: readNicknameTotalAmount(summary, nicknameB),
    };
  };

  const baselineMonths = await readMonthTotals();
  const baselineNicknames = await readNicknameTotals();

  let createdRecordId = "";
  let createdAccountNumber = "";
  let expectedUpdatedAt = "";
  let recordDeleted = false;
  let sourceImport = null;
  const uniqueSuffix = `${Date.now()}`;
  const customerName = `Smoke Mutation ${uniqueSuffix}`;
  const icNumber = `900101${uniqueSuffix.slice(-6)}`;
  const customerPhone = `012${uniqueSuffix.slice(-7)}`;
  const accountNumber = `SMOKE-MUT-${uniqueSuffix}`;

  try {
    sourceImport = await createCollectionSmokeSourceImport(context, {
      accountNumber,
      customerName,
      customerPhone,
      icNumber,
      callingDate: dateB,
      totalDue: "1000.00",
      uniqueSuffix,
    });
    const createResponse = await apiJsonRequestWithRetry(
      context,
      "POST",
      "/api/collection",
      {
        customerName,
        icNumber,
        customerPhone,
        accountNumber,
        sourceImportId: sourceImport.id,
        agingBucket: "D3",
        batch: "P10",
        paymentDate: dateA,
        amount: initialAmount,
        collectionStaffNickname: nicknameA,
      },
      [200],
    );
    const createdRecord = createResponse.payload?.record;
    createdRecordId = String(createdRecord?.id || "");
    createdAccountNumber = String(createdRecord?.accountNumber || `SMOKE-MUT-${uniqueSuffix}`);
    expectedUpdatedAt = String(createdRecord?.updatedAt || createdRecord?.createdAt || "");
    assert(createdRecordId, "collection mutation smoke should receive a created record id");
    assert(expectedUpdatedAt, "collection mutation smoke should receive a version timestamp from create API");

    const afterCreateMonths = await readMonthTotals();
    const afterCreateNicknames = await readNicknameTotals();
    assertMoneyClose(
      afterCreateMonths.monthATotal,
      baselineMonths.monthATotal + initialAmount,
      "Collection Summary month A total should increase after create",
    );
    assertMoneyClose(
      afterCreateNicknames.nicknameATotal,
      baselineNicknames.nicknameATotal + initialAmount,
      "Nickname Summary for staff A should increase after create",
    );

    const reassignResponse = await apiCollectionRecordVersionedRequestWithRetry(context, {
      accountNumber: createdAccountNumber,
      body: {
        collectionStaffNickname: nicknameB,
        expectedUpdatedAt,
      },
      expectedStatuses: [200],
      method: "PATCH",
      recordId: createdRecordId,
    });
    expectedUpdatedAt = String(
      reassignResponse.payload?.record?.updatedAt
      || reassignResponse.payload?.record?.createdAt
      || expectedUpdatedAt,
    );
    const afterReassignNicknames = await readNicknameTotals();
    assertMoneyClose(
      afterReassignNicknames.nicknameATotal,
      baselineNicknames.nicknameATotal,
      "Nickname Summary for staff A should decrease after reassignment",
    );
    assertMoneyClose(
      afterReassignNicknames.nicknameBTotal,
      baselineNicknames.nicknameBTotal + initialAmount,
      "Nickname Summary for staff B should increase after reassignment",
    );

    const moveDateResponse = await apiCollectionRecordVersionedRequestWithRetry(context, {
      accountNumber: createdAccountNumber,
      body: {
        paymentDate: dateB,
        expectedUpdatedAt,
      },
      expectedStatuses: [200],
      method: "PATCH",
      recordId: createdRecordId,
    });
    expectedUpdatedAt = String(
      moveDateResponse.payload?.record?.updatedAt
      || moveDateResponse.payload?.record?.createdAt
      || expectedUpdatedAt,
    );
    const afterDateMoveMonths = await readMonthTotals();
    assertMoneyClose(
      afterDateMoveMonths.monthATotal,
      baselineMonths.monthATotal,
      "Collection Summary month A total should decrease after payment-date month move",
    );
    assertMoneyClose(
      afterDateMoveMonths.monthBTotal,
      baselineMonths.monthBTotal + initialAmount,
      "Collection Summary month B total should increase after payment-date month move",
    );

    const amountUpdateResponse = await apiCollectionRecordVersionedRequestWithRetry(context, {
      accountNumber: createdAccountNumber,
      body: {
        amount: bumpedAmount,
        expectedUpdatedAt,
      },
      expectedStatuses: [200],
      method: "PATCH",
      recordId: createdRecordId,
    });
    expectedUpdatedAt = String(
      amountUpdateResponse.payload?.record?.updatedAt
      || amountUpdateResponse.payload?.record?.createdAt
      || expectedUpdatedAt,
    );
    const afterAmountMonths = await readMonthTotals();
    const afterAmountNicknames = await readNicknameTotals();
    assertMoneyClose(
      afterAmountMonths.monthBTotal,
      baselineMonths.monthBTotal + bumpedAmount,
      "Collection Summary month B total should reflect amount edit",
    );
    assertMoneyClose(
      afterAmountNicknames.nicknameBTotal,
      baselineNicknames.nicknameBTotal + bumpedAmount,
      "Nickname Summary for staff B should reflect amount edit",
    );

    await apiJsonRequestWithRetry(
      context,
      "PUT",
      "/api/collection/daily/target",
      {
        username: nicknameB,
        year: yearB,
        month: monthB,
        monthlyTarget,
      },
      [200],
    );
    const dailyOverview = await fetchDailyOverview(context, {
      year: yearB,
      month: monthB,
      usernames: [nicknameB],
    });
    const summary = dailyOverview?.summary || {};
    const collectedToDate = Number(summary.collectedToDate || 0);
    const expectedProgressAmount = Number(summary.expectedProgressAmount || 0);
    const remainingTarget = Number(summary.remainingTarget || 0);
    const remainingWorkingDays = Number(summary.remainingWorkingDays || 0);
    const requiredPerRemainingWorkingDay = Number(summary.requiredPerRemainingWorkingDay || 0);
    const boundedRemainingTarget = Math.max(0, monthlyTarget - collectedToDate);

    assert(
      expectedProgressAmount <= monthlyTarget + 0.01,
      `Daily expected progress must not exceed monthly target (${expectedProgressAmount} > ${monthlyTarget})`,
    );
    assertMoneyClose(
      remainingTarget,
      boundedRemainingTarget,
      "Daily remaining target should equal monthlyTarget - collectedToDate",
    );
    if (remainingWorkingDays > 0) {
      assertMoneyClose(
        requiredPerRemainingWorkingDay,
        boundedRemainingTarget / remainingWorkingDays,
        "Daily required per remaining working day should be mathematically consistent",
      );
    }

    const deleteResponse = await apiCollectionRecordVersionedRequestWithRetry(context, {
      accountNumber: createdAccountNumber,
      body: expectedUpdatedAt ? { expectedUpdatedAt } : undefined,
      expectedStatuses: [200],
      method: "DELETE",
      recordId: createdRecordId,
    });
    assert(deleteResponse.payload?.ok === true, "Delete flow should succeed in collection mutation smoke");
    recordDeleted = true;

    const finalMonths = await readMonthTotals();
    const finalNicknames = await readNicknameTotals();
    assertMoneyClose(
      finalMonths.monthATotal,
      baselineMonths.monthATotal,
      "Collection Summary month A should return to baseline after delete",
    );
    assertMoneyClose(
      finalMonths.monthBTotal,
      baselineMonths.monthBTotal,
      "Collection Summary month B should return to baseline after delete",
    );
    assertMoneyClose(
      finalNicknames.nicknameATotal,
      baselineNicknames.nicknameATotal,
      "Nickname Summary for staff A should return to baseline after delete",
    );
    assertMoneyClose(
      finalNicknames.nicknameBTotal,
      baselineNicknames.nicknameBTotal,
      "Nickname Summary for staff B should return to baseline after delete",
    );
  } finally {
    if (createdRecordId && !recordDeleted) {
      await cleanupStaleDeleteConflictRecord(context, {
        id: createdRecordId,
        accountNumber: createdAccountNumber,
        expectedUpdatedAt,
      }).catch((error) => recordBestEffortFailure("cleanup stale delete conflict record", error));
    }
    if (sourceImport?.id) {
      await apiJsonRequestWithRetry(
        context,
        "DELETE",
        `/api/imports/${encodeURIComponent(sourceImport.id)}`,
        undefined,
        [200, 404],
      ).catch((error) => recordBestEffortFailure("cleanup collection mutation source import", error));
    }
  }
};

const checkCollectionRecordsStaleDeleteConflict = async (page, context, tracker) => {
  const smokeRecord = await provisionStaleDeleteConflictRecord(context);
  let cleanupVersion = smokeRecord.expectedUpdatedAt;

  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await navigateForSmoke(page, "/collection/records");
    await page.getByRole("navigation", { name: "Collection sections", exact: true })
      .getByRole("button", { name: "View Rekod Collection", exact: true })
      .waitFor();

    const targetRow = await filterCollectionRecordsBySearch(page, smokeRecord.accountNumber);
    await targetRow.getByRole("button", { name: /^Actions for record / }).click();
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();

    await page.getByText("Adakah anda pasti mahu padam rekod collection ini?").waitFor({ timeout: 15_000 });

    const mutationResponse = await apiJsonRequest(
      context,
      "PATCH",
      `/api/collection/${encodeURIComponent(smokeRecord.id)}`,
      {
        amount: smokeRecord.bumpedAmount,
        expectedUpdatedAt: smokeRecord.expectedUpdatedAt,
      },
      [200],
    );
    const updatedRecord = mutationResponse.payload?.record;
    cleanupVersion = String(updatedRecord?.updatedAt || updatedRecord?.createdAt || cleanupVersion || "");
    assert(cleanupVersion, "stale-delete smoke should capture the updated version timestamp for cleanup");

    await page.getByRole("button", { name: "Padam" }).click();
    let consumedConflicts = 0;
    const conflictDeadline = Date.now() + 15_000;
    while (Date.now() < conflictDeadline && consumedConflicts < 1) {
      consumedConflicts += consumeExpectedCollectionDeleteConflict(tracker, smokeRecord.id);
      if (consumedConflicts > 0) {
        break;
      }
      await page.waitForTimeout(100);
    }
    assert(
      consumedConflicts >= 1,
      `Expected at least one 409 DELETE /api/collection/${smokeRecord.id} response during stale-delete smoke flow`,
    );
    await waitForCollectionRecordVisible(page, smokeRecord.accountNumber);

    consumeExpectedCollectionRecordsBootstrapRateLimitNoise(tracker, smokeRecord.accountNumber);
    // A later critical 429 can replace the earlier critical conflict toast in the bounded toast queue.
    consumeExpectedCollectionPurgeSummaryRateLimit(tracker);
    tracker.assertClean("collection records stale-delete conflict");
    tracker.clear();
  } finally {
    try {
      await cleanupStaleDeleteConflictRecord(context, {
        ...smokeRecord,
        expectedUpdatedAt: cleanupVersion,
      });
    } finally {
      if (smokeRecord.sourceImportId) {
        await apiJsonRequestWithRetry(
          context,
          "DELETE",
          `/api/imports/${encodeURIComponent(smokeRecord.sourceImportId)}`,
          undefined,
          [200, 404],
        ).catch((error) => recordBestEffortFailure("cleanup stale-delete source import", error));
      }
    }
  }
};

const isLiveCookie = (cookie) => {
  if (!cookie || typeof cookie.name !== "string") {
    return false;
  }

  const value = String(cookie.value || "");
  if (value.length === 0) {
    return false;
  }

  const expires = Number(cookie.expires);
  return expires === -1 || expires * 1000 > Date.now();
};

const readCookieNames = async (context) =>
  new Set(
    (await context.cookies(baseUrl))
      .filter(isLiveCookie)
      .map((cookie) => cookie.name),
  );

const readLiveCookies = async (context) =>
  (await context.cookies(baseUrl)).filter(isLiveCookie);

const waitForAuthCookies = async (context, timeoutMs = 5_000) => {
  const startedAt = Date.now();
  let cookieNames = await readCookieNames(context);

  while (
    Date.now() - startedAt < timeoutMs
    && (!cookieNames.has("sqr_auth") || !cookieNames.has("sqr_auth_hint"))
  ) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    cookieNames = await readCookieNames(context);
  }

  return cookieNames;
};

const waitForClearedAuthCookies = async (context, timeoutMs = 5_000) => {
  const startedAt = Date.now();
  let cookieNames = await readCookieNames(context);

  while (
    Date.now() - startedAt < timeoutMs
    && (cookieNames.has("sqr_auth") || cookieNames.has("sqr_auth_hint"))
  ) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    cookieNames = await readCookieNames(context);
  }

  return cookieNames;
};

const getLocalIsoDate = (referenceDate = new Date()) =>
  `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, "0")}-${String(referenceDate.getDate()).padStart(2, "0")}`;

const readCsrfToken = async (context) => {
  const csrfCookie = (await context.cookies(baseUrl))
    .find((cookie) => cookie.name === "sqr_csrf" && isLiveCookie(cookie));
  return String(csrfCookie?.value || "");
};

const apiJsonRequest = async (context, method, apiPath, body, expectedStatuses = [200]) => {
  const uppercaseMethod = String(method || "").toUpperCase();
  const headers = {
    Accept: "application/json",
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (["POST", "PUT", "PATCH", "DELETE"].includes(uppercaseMethod)) {
    const csrfToken = await readCsrfToken(context);
    if (csrfToken) {
      headers["X-CSRF-Token"] = csrfToken;
    }
  }

  const response = await context.request.fetch(`${baseUrl}${apiPath}`, {
    method: uppercaseMethod,
    headers,
    data: body,
    failOnStatusCode: false,
    // Playwright retries only ECONNRESET here, not HTTP errors. Never replay writes.
    maxRetries: ["GET", "HEAD"].includes(uppercaseMethod) ? 2 : 0,
  });

  const status = response.status();
  const rawText = await response.text();
  let payload = null;
  try {
    payload = rawText ? JSON.parse(rawText) : null;
  } catch {
    payload = null;
  }

  if (!expectedStatuses.includes(status)) {
    throw new Error(
      [
        `${uppercaseMethod} ${apiPath} returned unexpected status ${status}.`,
        `Expected statuses: ${expectedStatuses.join(", ")}`,
        `Response body: ${rawText || "(empty)"}`,
      ].join("\n"),
    );
  }

  return { status, payload };
};

const apiJsonRequestWithRetry = async (
  context,
  method,
  apiPath,
  body,
  expectedStatuses = [200],
  maxAttempts = 6,
) => {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await apiJsonRequest(
      context,
      method,
      apiPath,
      body,
      Array.from(new Set([...expectedStatuses, 429])),
    );

    if (response.status !== 429) {
      return response;
    }

    if (attempt === maxAttempts) {
      break;
    }
    await waitForRateLimitRecovery(response.payload, 800);
  }

  throw new Error(`${String(method).toUpperCase()} ${apiPath} remained rate-limited after ${maxAttempts} attempts.`);
};

const isCollectionRecordVersionConflictPayload = (payload) =>
  String(payload?.error?.code || payload?.code || "").trim() === "COLLECTION_RECORD_VERSION_CONFLICT";

const readCollectionRecordVersionBySearch = async (
  context,
  {
    accountNumber,
    recordId,
  },
  maxAttempts = 6,
) => {
  const normalizedRecordId = String(recordId || "").trim();
  const normalizedAccountNumber = String(accountNumber || "").trim();
  if (!normalizedRecordId) {
    return "";
  }

  const apiPaths = [];
  if (normalizedAccountNumber) {
    apiPaths.push(`/api/collection/list?search=${encodeURIComponent(normalizedAccountNumber)}&limit=100&offset=0`);
  }
  apiPaths.push("/api/collection/list?limit=100&offset=0");

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    for (const apiPath of apiPaths) {
      const response = await apiJsonRequest(context, "GET", apiPath, undefined, [200, 429]);
      if (response.status === 429) {
        if (attempt === maxAttempts) {
          break;
        }
        await waitForRateLimitRecovery(response.payload, 800);
        continue;
      }

      const rows = Array.isArray(response.payload?.records) ? response.payload.records : [];
      const matched = rows.find((row) => String(row?.id || "").trim() === normalizedRecordId);
      const version = String(matched?.updatedAt || matched?.createdAt || "").trim();
      if (version) {
        return version;
      }
    }

    if (attempt < maxAttempts) {
      await new Promise((resolve) => {
        setTimeout(resolve, 250);
      });
    }
  }

  return "";
};

const apiCollectionRecordVersionedRequestWithRetry = async (
  context,
  {
    accountNumber,
    body,
    expectedStatuses = [200],
    maxAttempts = 6,
    method,
    recordId,
  },
) => {
  const normalizedRecordId = String(recordId || "").trim();
  const apiPath = `/api/collection/${encodeURIComponent(normalizedRecordId)}`;
  let nextBody = body && typeof body === "object" && !Array.isArray(body) ? { ...body } : body;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const response = await apiJsonRequest(
      context,
      method,
      apiPath,
      nextBody,
      Array.from(new Set([...expectedStatuses, 409, 429])),
    );

    if (response.status === 429) {
      if (attempt === maxAttempts) {
        break;
      }
      await waitForRateLimitRecovery(response.payload, 800);
      continue;
    }

    if (
      response.status === 409
      && isCollectionRecordVersionConflictPayload(response.payload)
      && nextBody
      && typeof nextBody === "object"
      && !Array.isArray(nextBody)
      && Object.prototype.hasOwnProperty.call(nextBody, "expectedUpdatedAt")
      && attempt < maxAttempts
    ) {
      const currentVersion = String(nextBody.expectedUpdatedAt || "").trim();
      const refreshedVersion = await readCollectionRecordVersionBySearch(context, {
        accountNumber,
        recordId: normalizedRecordId,
      });
      if (refreshedVersion && refreshedVersion !== currentVersion) {
        nextBody = {
          ...nextBody,
          expectedUpdatedAt: refreshedVersion,
        };
        continue;
      }
    }

    if (expectedStatuses.includes(response.status)) {
      return response;
    }

    throw new Error(
      [
        `${String(method).toUpperCase()} ${apiPath} returned unexpected status ${response.status}.`,
        `Expected statuses: ${expectedStatuses.join(", ")}`,
        `Response body: ${JSON.stringify(response.payload) || "(empty)"}`,
      ].join("\n"),
    );
  }

  throw new Error(
    `${String(method).toUpperCase()} ${apiPath} could not recover from rate limit or version conflicts after ${maxAttempts} attempts.`,
  );
};

const pad2 = (value) => String(value).padStart(2, "0");

const toIsoDate = (year, month, day) => `${year}-${pad2(month)}-${pad2(day)}`;

const getDaysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

const readMonthTotalAmount = (payload, month) => {
  const rows = Array.isArray(payload?.summary) ? payload.summary : [];
  const matched = rows.find((row) => Number(row?.month) === Number(month));
  return Number(matched?.totalAmount || 0);
};

const readNicknameTotalAmount = (payload, nickname) => {
  const rows = Array.isArray(payload?.nicknameTotals) ? payload.nicknameTotals : [];
  const normalized = String(nickname || "").trim().toLowerCase();
  const matched = rows.find((row) => String(row?.nickname || "").trim().toLowerCase() === normalized);
  return Number(matched?.totalAmount || 0);
};

const assertMoneyClose = (actual, expected, message) => {
  const actualValue = Number(actual || 0);
  const expectedValue = Number(expected || 0);
  const delta = Math.abs(actualValue - expectedValue);
  assert(
    delta <= 0.01,
    `${message}. Expected ${expectedValue.toFixed(2)}, got ${actualValue.toFixed(2)} (delta ${delta.toFixed(4)}).`,
  );
};

const provisionStaleDeleteConflictRecord = async (context) => {
  const nicknamesResponse = await apiJsonRequest(
    context,
    "GET",
    "/api/collection/nicknames?includeInactive=1",
    undefined,
    [200],
  );
  const nicknames = Array.isArray(nicknamesResponse.payload?.nicknames)
    ? nicknamesResponse.payload.nicknames
    : [];
  const activeNickname = nicknames.find((nickname) => nickname?.isActive === true);
  let targetNickname = String(activeNickname?.nickname || "").trim();

  if (!targetNickname) {
    const generatedNickname = `Smoke Conflict ${Date.now()}`;
    const createNicknameResponse = await apiJsonRequest(
      context,
      "POST",
      "/api/collection/nicknames",
      {
        nickname: generatedNickname,
        roleScope: "both",
      },
      [200],
    );
    targetNickname = String(createNicknameResponse.payload?.nickname?.nickname || "").trim();
  }
  assert(targetNickname, "stale-delete smoke requires at least one active collection nickname");

  const uniqueSuffix = String(Date.now());
  const customerName = `Smoke Stale Delete ${uniqueSuffix}`;
  const accountNumber = `SMK-${uniqueSuffix}`;
  const icNumber = `900101${uniqueSuffix.slice(-6)}`;
  const customerPhone = `012${uniqueSuffix.slice(-7)}`;
  let sourceImport = null;

  try {
    sourceImport = await createCollectionSmokeSourceImport(context, {
      accountNumber,
      customerName,
      customerPhone,
      icNumber,
      callingDate: getLocalIsoDate(),
      totalDue: "100.00",
      uniqueSuffix,
    });
    const createRecordResponse = await apiJsonRequest(
      context,
      "POST",
      "/api/collection",
      {
        customerName,
        icNumber,
        customerPhone,
        accountNumber,
        sourceImportId: sourceImport.id,
        agingBucket: "D3",
        batch: "P10",
        paymentDate: getLocalIsoDate(),
        amount: 55.3,
        collectionStaffNickname: targetNickname,
      },
      [200],
    );

    const createdRecord = createRecordResponse.payload?.record;
    const id = String(createdRecord?.id || "");
    const expectedUpdatedAt = String(createdRecord?.updatedAt || createdRecord?.createdAt || "");
    assert(id, "stale-delete smoke should receive a record id from create API");
    assert(expectedUpdatedAt, "stale-delete smoke should receive a record version timestamp from create API");

    return {
      id,
      customerName,
      accountNumber,
      expectedUpdatedAt,
      bumpedAmount: 77.7,
      sourceImportId: sourceImport.id,
    };
  } catch (error) {
    if (sourceImport?.id) {
      await apiJsonRequestWithRetry(
        context,
        "DELETE",
        `/api/imports/${encodeURIComponent(sourceImport.id)}`,
        undefined,
        [200, 404],
      ).catch((cleanupError) => (
        recordBestEffortFailure("cleanup failed stale-delete source import", cleanupError)
      ));
    }
    throw error;
  }
};

const waitForRateLimitRecovery = async (payload, fallbackMs = 1_000) => {
  const retryAfterMs = Number(payload?.retryAfterMs);
  const boundedRetryMs = Number.isFinite(retryAfterMs)
    ? Math.min(8_000, Math.max(250, retryAfterMs))
    : fallbackMs;
  await new Promise((resolve) => setTimeout(resolve, boundedRetryMs));
};

const submitCollectionRecordDialogSaveWithRetry = async (
  page,
  dialog,
  recordId,
  failureMessage,
  maxAttempts = 4,
) => {
  let lastStatus = 0;
  let lastRawText = "";
  let lastPayload = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const responsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH"
        && response.url().includes(`/api/collection/${recordId}`),
    );
    await clickAndAcceptDialogIfShown(
      page,
      () => dialog.getByRole("button", { name: /^Save$/ }).click(),
    );
    const response = await responsePromise;
    lastStatus = response.status();
    lastRawText = await response.text();
    lastPayload = lastRawText ? JSON.parse(lastRawText) : {};

    if (lastStatus === 429 && attempt < maxAttempts) {
      await waitForRateLimitRecovery(lastPayload, 1_000);
      continue;
    }

    break;
  }

  assert(
    lastStatus === 200,
    [
      `${failureMessage} got ${lastStatus}`,
      `response body: ${lastRawText || "(empty)"}`,
    ].join("\n"),
  );

  return lastPayload;
};

const cleanupStaleDeleteConflictRecord = async (
  context,
  record,
) => {
  let expectedUpdatedAt = String(record.expectedUpdatedAt || "");

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const deleteResponse = await apiJsonRequest(
      context,
      "DELETE",
      `/api/collection/${encodeURIComponent(record.id)}`,
      expectedUpdatedAt ? { expectedUpdatedAt } : undefined,
      [200, 404, 409, 429],
    );
    if (deleteResponse.status === 429) {
      await waitForRateLimitRecovery(deleteResponse.payload, 1_000);
      continue;
    }
    if (deleteResponse.status === 200 || deleteResponse.status === 404) {
      return;
    }

    const listResponse = await apiJsonRequest(
      context,
      "GET",
      `/api/collection/list?search=${encodeURIComponent(record.accountNumber)}&limit=100&offset=0`,
      undefined,
      [200, 429],
    );
    if (listResponse.status === 429) {
      await waitForRateLimitRecovery(listResponse.payload, 1_000);
      continue;
    }
    const rows = Array.isArray(listResponse.payload?.records) ? listResponse.payload.records : [];
    const matched = rows.find((item) => String(item?.id || "") === record.id);
    const refreshedVersion = String(matched?.updatedAt || matched?.createdAt || "");
    if (!refreshedVersion) {
      return;
    }
    expectedUpdatedAt = refreshedVersion;
  }

  throw new Error(`stale-delete smoke cleanup could not delete record ${record.id}`);
};

const consumeExpectedCollectionDeleteConflict = (tracker, recordId) => {
  const pattern = `/api/collection/${recordId}`;
  let consumed = 0;
  for (let index = tracker.failedRequests.length - 1; index >= 0; index -= 1) {
    const entry = String(tracker.failedRequests[index] || "");
    if (entry.includes("DELETE") && entry.includes(pattern) && entry.includes(":: 409")) {
      tracker.failedRequests.splice(index, 1);
      consumed += 1;
    }
  }
  return consumed;
};

const consumeExpectedCollectionPurgeSummaryRateLimit = (tracker) => {
  const pattern = "/api/collection/purge-summary";
  let consumed = 0;
  for (let index = tracker.failedRequests.length - 1; index >= 0; index -= 1) {
    const entry = String(tracker.failedRequests[index] || "");
    if (entry.includes("GET") && entry.includes(pattern) && entry.includes(":: 429")) {
      tracker.failedRequests.splice(index, 1);
      consumed += 1;
    }
  }
  return consumed;
};

const consumeExpectedCollectionListRateLimit = (tracker, searchValue = "") => {
  const pattern = "/api/collection/list";
  const normalizedSearchValue = String(searchValue || "").trim();
  let consumed = 0;

  for (let index = tracker.failedRequests.length - 1; index >= 0; index -= 1) {
    const entry = String(tracker.failedRequests[index] || "");
    if (!entry.includes("GET") || !entry.includes(pattern) || !entry.includes(":: 429")) {
      continue;
    }
    if (normalizedSearchValue && !entry.includes(normalizedSearchValue)) {
      continue;
    }
    tracker.failedRequests.splice(index, 1);
    consumed += 1;
  }

  return consumed;
};

const consumeExpectedCollectionPatchRateLimit = (tracker, recordId) => {
  const normalizedRecordId = String(recordId || "").trim();
  if (!normalizedRecordId) {
    return 0;
  }

  const pattern = `/api/collection/${normalizedRecordId}`;
  let consumed = 0;

  for (let index = tracker.failedRequests.length - 1; index >= 0; index -= 1) {
    const entry = String(tracker.failedRequests[index] || "");
    if (!entry.includes("PATCH") || !entry.includes(pattern) || !entry.includes(":: 429")) {
      continue;
    }

    tracker.failedRequests.splice(index, 1);
    consumed += 1;
  }

  return consumed;
};

const consumeExpectedCollectionRecordsBootstrapRateLimitNoise = (tracker, searchValue = "") => {
  const normalizedSearchValue = String(searchValue || "").trim();
  const expectedPaths = [
    "/api/app-config",
    "/api/imports?pageSize=1",
  ];
  let consumed = 0;

  for (let index = tracker.failedRequests.length - 1; index >= 0; index -= 1) {
    const entry = String(tracker.failedRequests[index] || "");
    if (!entry.includes("GET") || !entry.includes(":: 429")) {
      continue;
    }

    const isExpectedBootstrapPath = expectedPaths.some((pathFragment) => entry.includes(pathFragment));
    const isExpectedCollectionList =
      entry.includes("/api/collection/list")
      && (!normalizedSearchValue || entry.includes(normalizedSearchValue) || entry.includes("pageSize=50"));

    if (!isExpectedBootstrapPath && !isExpectedCollectionList) {
      continue;
    }

    tracker.failedRequests.splice(index, 1);
    consumed += 1;
  }

  return consumed;
};

const consumeExpectedBackupRestoreBootstrapRateLimitNoise = (tracker) => {
  const expectedPaths = [
    "/api/app-config",
    "/api/imports?pageSize=1",
  ];
  let consumed = 0;

  for (let index = tracker.failedRequests.length - 1; index >= 0; index -= 1) {
    const entry = String(tracker.failedRequests[index] || "");
    if (!entry.includes("GET") || !entry.includes(":: 429")) {
      continue;
    }

    const isExpectedBootstrapPath = expectedPaths.some((pathFragment) => entry.includes(pathFragment));
    if (!isExpectedBootstrapPath) {
      continue;
    }

    tracker.failedRequests.splice(index, 1);
    consumed += 1;
  }

  return consumed;
};

const consumeExpectedRecoveredBackupListRateLimit = (tracker) => {
  const pattern = "/api/backups?";
  let consumed = 0;

  for (let index = tracker.failedRequests.length - 1; index >= 0; index -= 1) {
    const entry = String(tracker.failedRequests[index] || "");
    if (!entry.includes("GET") || !entry.includes(pattern) || !entry.includes(":: 429")) {
      continue;
    }

    tracker.failedRequests.splice(index, 1);
    consumed += 1;
  }

  return consumed;
};

const consumeExpectedBackupJobRateLimit = (tracker) => {
  const pattern = "/api/backups/jobs/";
  let consumed = 0;

  for (let index = tracker.failedRequests.length - 1; index >= 0; index -= 1) {
    const entry = String(tracker.failedRequests[index] || "");
    if (!entry.includes("GET") || !entry.includes(pattern) || !entry.includes(":: 429")) {
      continue;
    }
    tracker.failedRequests.splice(index, 1);
    consumed += 1;
  }

  return consumed;
};

const consumeExpectedPostLogoutRateLimitNoise = (tracker) => {
  const expectedPaths = ["/api/imports", "/api/app-config"];
  let consumed = 0;
  for (let index = tracker.failedRequests.length - 1; index >= 0; index -= 1) {
    const entry = String(tracker.failedRequests[index] || "");
    if (!entry.includes("GET") || !entry.includes(":: 429")) {
      continue;
    }
    const matchedExpectedPath = expectedPaths.some((pathFragment) => entry.includes(pathFragment));
    if (!matchedExpectedPath) {
      continue;
    }
    tracker.failedRequests.splice(index, 1);
    consumed += 1;
  }
  return consumed;
};

const probeAuthSession = async (page) =>
  page.evaluate(async () => {
    const response = await fetch("/api/me", { credentials: "include" });
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    return {
      ok: response.ok,
      status: response.status,
      hasUser: Boolean(payload?.user),
      message: payload?.message || null,
    };
  });

const waitForVisible = async (locator, timeout = 1_500) => {
  try {
    await locator.waitFor({ state: "visible", timeout });
    return true;
  } catch {
    return false;
  }
};

const ensureLoginPageVisible = async (page) => {
  const loginHeading = page.getByRole("heading", { name: /^(Selamat kembali|Welcome back)$/, level: 1 });
  const usernameInput = page.getByTestId("input-username");
  const waitForInteractiveLogin = async () => {
    await page.locator("html.app-ready").waitFor({
      state: "attached",
      timeout: SMOKE_NAVIGATION_TIMEOUT_MS,
    });
    await usernameInput.waitFor({ state: "visible", timeout: 10_000 });
    await loginHeading.waitFor({ state: "visible", timeout: 10_000 });
  };

  if (await waitForVisible(loginHeading) || await waitForVisible(usernameInput)) {
    await waitForInteractiveLogin();
    return;
  }

  const publicLoginButton = page.getByRole("link", { name: /^(Log in|Sign In)$/ }).first();
  if (await waitForVisible(publicLoginButton, 2_000)) {
    try {
      await publicLoginButton.click({ force: true, timeout: 5_000 });
      await waitForSmokeDocumentReady(page);
      if (await waitForVisible(usernameInput, 5_000)) {
        await waitForInteractiveLogin();
        return;
      }
    } catch (error) {
      if (page.isClosed()) {
        throw error;
      }
    }
  }

  // Landing animations can keep Playwright's stability check busy on loaded CI
  // workers. The smoke contract needs the login route, so use its canonical URL
  // as a bounded fallback and still require the complete form to render.
  await navigateForSmoke(page, "/login");
  await waitForInteractiveLogin();
};

const checkLogoutFlow = async (page, context, tracker) => {
  // Ignore stale request noise from prior smoke sections; this assertion scopes logout only.
  tracker.clear();
  await page.setViewportSize({ width: 1440, height: 900 });
  await navigateForSmoke(page, baseUrl);
  await (await getVisibleUserMenuTrigger(page)).waitFor();
  await waitForSmokeDocumentReady(page);
  await openUserMenu(page);
  await page.getByTestId("button-logout").click();
  await waitForSmokeDocumentReady(page);
  await ensureLoginPageVisible(page);

  const cookieNames = await waitForClearedAuthCookies(context);
  if (cookieNames.has("sqr_auth") || cookieNames.has("sqr_auth_hint")) {
    const liveCookieNames = (await readLiveCookies(context)).map((cookie) => cookie.name);
    const authProbe = await probeAuthSession(page);
    throw new Error([
      "auth session cookie should be cleared after logout",
      `Live cookie names after logout: ${JSON.stringify(liveCookieNames)}`,
      `GET /api/me after logout: ${JSON.stringify(authProbe)}`,
      `localStorage.activityId after logout: ${JSON.stringify(await page.evaluate(() => localStorage.getItem("activityId")))}`,
    ].join("\n"));
  }

  const loggedOutState = await page.evaluate(() => ({
    storedUser: localStorage.getItem("user"),
    storedUsername: localStorage.getItem("username"),
    storedRole: localStorage.getItem("role"),
  }));
  assert(loggedOutState.storedUser === null, "stored user should be cleared after logout");
  assert(loggedOutState.storedUsername === null, "stored username should be cleared after logout");
  assert(loggedOutState.storedRole === null, "stored role should be cleared after logout");

  // Login bootstrap probes may be rate-limited in CI under peak load right after logout.
  // Ignore only these known post-logout GET 429s; keep all other failures strict.
  await page.waitForTimeout(250);
  consumeExpectedPostLogoutRateLimitNoise(tracker);
  tracker.assertClean("logout");
  tracker.clear();
};

const run = async () => {
  let browser = null;
  let context = null;
  let page = null;
  const tracker = createTracker();
  let traceStarted = false;
  let shouldSaveTrace = false;
  let smokeTimedOut = false;
  let smokeFailed = false;
  let socketReadiness = null;

  try {
    await withTimeout(async () => {
      await runSmokePhase("browser startup", async () => {
        const launchedBrowser = await chromium.launch(resolvePlaywrightLaunchOptions());
        if (smokeTimedOut) {
          await launchedBrowser.close().catch((error) => (
            recordBestEffortFailure("close late smoke browser", error)
          ));
          throw new SmokeTimeoutError("Browser startup completed after the smoke watchdog expired.");
        }
        browser = launchedBrowser;
        context = await browser.newContext();
        page = await context.newPage();
        tracker.attach(page);
        socketReadiness = await attachSmokeWebSocketReadiness({ context, page, baseUrl });
        socketReadinessByPage.set(page, socketReadiness);

        if (artifactsDir) {
          await ensureArtifactsDir();
          await context.tracing.start({ screenshots: true, snapshots: true, sources: false });
          traceStarted = true;
        }
      });

      await runSmokePhase("public login bootstrap", async () => {
        await navigateForSmoke(page, baseUrl);
        await ensureLoginPageVisible(page);
      });

      await runSmokePhase("stale browser session cleanup", async () => {
        await context.clearCookies();
        await page.evaluate(() => {
          localStorage.clear();
          sessionStorage.clear();
          localStorage.setItem(
            "user",
            JSON.stringify({
              id: 999,
              username: "stale-user",
              role: "superuser",
              fullName: "Stale User",
              status: "active",
              mustChangePassword: false,
              passwordResetBySuperuser: false,
              isBanned: false,
            }),
          );
          localStorage.setItem("activeTab", "home");
        });
        await reloadForSmoke(page);
        const staleUserValue = await page.evaluate(() => localStorage.getItem("user"));
        assert(staleUserValue === null, "stale localStorage user should be cleared when no auth cookie exists");
        await ensureLoginPageVisible(page);
        tracker.assertClean("unauth bootstrap");
        tracker.clear();
      });

      if (username && password) {
        await runSmokePhase("authenticated login", async () => {
          await page.getByTestId("input-username").fill(username);
          await page.getByTestId("input-password").fill(password);
          const [loginResponse] = await Promise.all([
            page.waitForResponse(
              (response) =>
                response.request().method() === "POST"
                && response.url().includes("/api/auth/login"),
            ),
            page.getByTestId("button-login").click(),
          ]);
          await waitForSmokeDocumentReady(page);
          await page.waitForTimeout(250);
          let loginPayload = null;
          try {
            loginPayload = await loginResponse.json();
          } catch {
            loginPayload = null;
          }

          const cookieNames = await waitForAuthCookies(context);
          const authProbe = await probeAuthSession(page);
          assert(
            authProbe.ok && authProbe.hasUser,
            [
              "Login should establish an authenticated session.",
              `POST /api/auth/login status: ${loginResponse.status()}`,
              `POST /api/auth/login message: ${String(loginPayload?.message || "(none)")}`,
              `GET /api/me status: ${authProbe.status}`,
              `GET /api/me message: ${String(authProbe.message || "(none)")}`,
              `Cookies seen after login: ${Array.from(cookieNames).join(", ") || "(none)"}`,
            ].join("\n"),
          );

          const loginUsernameInput = page.getByTestId("input-username");
          await loginUsernameInput.waitFor({ state: "hidden", timeout: 10_000 }).catch(() => undefined);
          assert(
            !(await loginUsernameInput.isVisible().catch(() => false)),
            "login page should be replaced after successful login",
          );
          await waitForSmokeSocketReady(page);
          tracker.assertClean("login");
          tracker.clear();
        });

        await runSmokePhase("desktop navigation", () => checkDesktopNavbar(page, tracker));
        await runSmokePhase("keyboard navigation", () => checkKeyboardMenuAccess(page, tracker));
        await runSmokePhase("theme controls", () => checkUserMenuThemeMode(page, tracker));
        await runSmokePhase("mobile navigation", () => checkMobileNavbar(page, tracker));
        await runSmokePhase("home entry point", () => checkHomeEntryPoint(page, tracker));
        await runSmokePhase("collection daily page", () => checkCollectionDailyPage(page, context, tracker));
        await runSmokePhase(
          "collection mutation consistency",
          () => checkCollectionMutationConsistency(context),
        );
        await runSmokePhase(
          "collection stale delete conflict",
          () => checkCollectionRecordsStaleDeleteConflict(page, context, tracker),
        );
        await runSmokePhase(
          "Collection Manual Verified ABORT V9 UI flow",
          () => checkCollectionManualSettlementV9UiFlow(page, context, tracker),
        );
        await runSmokePhase(
          "Billing Principal V9 UI flow",
          () => checkBillingPrincipalV9UiFlow(page, context, tracker),
        );
        await runSmokePhase(
          "collection receipt flow",
          () => checkCollectionReceiptUiFlow(page, context, tracker),
        );
        await runSmokePhase(
          "backup restore flow",
          () => checkBackupRestoreUiFlow(page, context, tracker),
          BACKUP_JOB_TIMEOUT_MS + smokePhaseTimeoutMs,
        );
        await runSmokePhase("logout", () => checkLogoutFlow(page, context, tracker));
      } else {
        console.log(
          "Skipping authenticated smoke navigation because SMOKE_TEST_USERNAME and SMOKE_TEST_PASSWORD are not set.",
        );
      }
    }, smokeTotalTimeoutMs, "UI smoke run");
  } catch (error) {
    smokeFailed = true;
    smokeTimedOut = error instanceof SmokeTimeoutError;
    shouldSaveTrace = Boolean(artifactsDir);
    await withTimeout(
      () => (
        context && page
          ? captureFailureArtifacts({ context, page, tracker, error })
          : captureStartupFailureArtifact(error)
      ),
      smokeCleanupTimeoutMs,
      "capture smoke failure artifacts",
    ).catch((artifactError) => (
      recordBestEffortFailure("capture smoke failure artifacts", artifactError)
    ));
    throw error;
  } finally {
    // A closed browser leaves its activity session active by design. End only
    // this smoke context's session so follow-up CI checks can log in normally.
    if (smokeFailed && context) {
      await cleanupSmokeSession({ context, baseUrl, timeoutMs: smokeCleanupTimeoutMs })
        .catch((error) => recordBestEffortFailure("end failed smoke session", error));
    }
    if (traceStarted && context) {
      if (shouldSaveTrace && artifactsDir) {
        const tracePath = path.join(artifactsDir, "trace.zip");
        await withTimeout(
          () => context.tracing.stop({ path: tracePath }),
          smokeCleanupTimeoutMs,
          "save smoke trace",
        ).catch((error) => (
          recordBestEffortFailure("save smoke trace", error)
        ));
      } else {
        await withTimeout(
          () => context.tracing.stop(),
          smokeCleanupTimeoutMs,
          "stop smoke trace",
        ).catch((error) => (
          recordBestEffortFailure("stop smoke trace", error)
        ));
      }
    }
    if (socketReadiness) {
      await withTimeout(
        () => socketReadiness.dispose(),
        smokeCleanupTimeoutMs,
        "detach smoke WebSocket observation",
      )
        .catch((error) => recordBestEffortFailure("detach smoke WebSocket observation", error));
    }
    if (browser) {
      await withTimeout(
        () => browser.close(),
        smokeCleanupTimeoutMs,
        "close smoke browser",
      ).catch((error) => recordBestEffortFailure("close smoke browser", error));
    }
  }
};

run().catch((error) => {
  let message = error instanceof Error ? error.stack || error.message : String(error);
  if (message.includes("ERR_CONNECTION_REFUSED")) {
    message = `${message}\n\nSmoke UI requires the app server to be running at ${baseUrl}. Start it first with: npm start`;
  }
  errors.push(message);
  console.error(message);
  process.exitCode = error instanceof SmokeTimeoutError ? SMOKE_TIMEOUT_EXIT_CODE : 1;
});
