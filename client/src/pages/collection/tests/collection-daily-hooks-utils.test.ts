import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  MAX_COLLECTION_DAILY_YEAR,
  MIN_COLLECTION_DAILY_YEAR,
  normalizeCollectionDailyMonthInput,
  normalizeCollectionDailyYearInput,
  parseIntegerInput,
} from "@/pages/collection/useCollectionDailyPeriod";
import {
  formatCollectionDailySelectedUsersLabel,
  reconcileCollectionDailySelectedUsers,
} from "@/pages/collection/useCollectionDailyUserSelection";
import {
  parseApiError,
  parseCollectionApiErrorDetails,
} from "@/pages/collection/utils";
import {
  buildCollectionDailyCalendarPayloadDays,
  getCollectionDailyEmptyOverviewMessage,
  getCollectionDailyFirstWeekday,
  mapCollectionDailyEditableCalendarDays,
  selectCollectionDailyDirtyCalendarDays,
  shouldLoadCollectionDailyOverview,
  updateCollectionDailyEditableCalendarDay,
} from "@/pages/collection/useCollectionDailyData";
import { buildCollectionDailyReceiptKey } from "@/pages/collection/useCollectionDailyReceiptViewer";
import {
  inferReceiptExtension,
  mapDailyRecordToCollectionRecord,
  mapDailyReceiptToCollectionReceipt,
} from "@/pages/collection/collection-daily-receipt-viewer-utils";
import type { CollectionDailyDayDetailsResponse } from "@/lib/api";

test("parseIntegerInput returns integer values and rejects blanks", () => {
  assert.equal(parseIntegerInput("12"), 12);
  assert.equal(parseIntegerInput(" 08 "), 8);
  assert.equal(parseIntegerInput(""), null);
  assert.equal(parseIntegerInput("abc"), null);
});

test("normalizeCollectionDailyYearInput clamps to supported range", () => {
  assert.equal(normalizeCollectionDailyYearInput("1990", 2026), MIN_COLLECTION_DAILY_YEAR);
  assert.equal(normalizeCollectionDailyYearInput("9999", 2026), MAX_COLLECTION_DAILY_YEAR);
  assert.equal(normalizeCollectionDailyYearInput("", 2026), 2026);
  assert.equal(normalizeCollectionDailyYearInput("2027", 2026), 2027);
});

test("normalizeCollectionDailyMonthInput clamps to valid months", () => {
  assert.equal(normalizeCollectionDailyMonthInput("0", 3), 1);
  assert.equal(normalizeCollectionDailyMonthInput("13", 3), 12);
  assert.equal(normalizeCollectionDailyMonthInput("", 3), 3);
  assert.equal(normalizeCollectionDailyMonthInput("11", 3), 11);
});

test("reconcileCollectionDailySelectedUsers keeps valid selections", () => {
  const users = [
    { id: "1", username: "alice", role: "admin" },
    { id: "2", username: "bob", role: "user" },
  ];
  assert.deepEqual(reconcileCollectionDailySelectedUsers(["ALICE"], users), ["ALICE"]);
  assert.deepEqual(reconcileCollectionDailySelectedUsers(["carol"], users), ["alice"]);
  assert.deepEqual(reconcileCollectionDailySelectedUsers([], users, "bob"), ["bob"]);
  assert.deepEqual(reconcileCollectionDailySelectedUsers([], users), ["alice"]);
  assert.deepEqual(reconcileCollectionDailySelectedUsers(["carol"], []), []);
});

test("formatCollectionDailySelectedUsersLabel returns business-friendly labels", () => {
  const users = [
    { id: "1", username: "alice", role: "admin" },
    { id: "2", username: "bob", role: "user" },
  ];
  assert.equal(
    formatCollectionDailySelectedUsersLabel({
      canManage: false,
      currentUsername: "staff1",
      selectedUsernames: [],
      users,
    }),
    "staff1",
  );
  assert.equal(
    formatCollectionDailySelectedUsersLabel({
      canManage: true,
      currentUsername: "",
      selectedUsernames: [],
      users,
    }),
    "Select staff nicknames",
  );
  assert.equal(
    formatCollectionDailySelectedUsersLabel({
      canManage: true,
      currentUsername: "",
      selectedUsernames: ["alice"],
      users,
    }),
    "alice",
  );
  assert.equal(
    formatCollectionDailySelectedUsersLabel({
      canManage: true,
      currentUsername: "",
      selectedUsernames: ["alice", "bob"],
      users,
    }),
    "2 staff nicknames selected",
  );
});

test("shouldLoadCollectionDailyOverview blocks invalid loading states", () => {
  assert.equal(
    shouldLoadCollectionDailyOverview({
      canManage: true,
      currentUsername: "admin1",
      selectedUsernames: [],
    }),
    false,
  );
  assert.equal(
    shouldLoadCollectionDailyOverview({
      canManage: false,
      currentUsername: "",
      selectedUsernames: ["staff1"],
    }),
    false,
  );
  assert.equal(
    shouldLoadCollectionDailyOverview({
      canManage: true,
      currentUsername: "admin1",
      selectedUsernames: ["staff1"],
    }),
    true,
  );
});

test("getCollectionDailyEmptyOverviewMessage returns the correct empty-state copy", () => {
  assert.equal(
    getCollectionDailyEmptyOverviewMessage({
      canManage: true,
      currentUsername: "admin1",
      selectedUsernames: [],
    }),
    "Select at least one staff nickname to view Collection Daily.",
  );
  assert.equal(
    getCollectionDailyEmptyOverviewMessage({
      canManage: false,
      currentUsername: "",
      selectedUsernames: ["staff1"],
    }),
    "Current staff nickname session could not be resolved.",
  );
  assert.equal(
    getCollectionDailyEmptyOverviewMessage({
      canManage: true,
      currentUsername: "admin1",
      selectedUsernames: ["staff1"],
    }),
    "No overview data found.",
  );
});

test("mapCollectionDailyEditableCalendarDays normalizes nullable holiday names", () => {
  const response = {
    ok: true,
    username: "staff1",
    usernames: ["staff1"],
    role: "user",
    month: { year: 2026, month: 3, daysInMonth: 31 },
    summary: {
      monthlyTarget: 1000,
      collectedToDate: 100,
      collectedAmount: 100,
      remainingTarget: 900,
      balancedAmount: 900,
      workingDays: 20,
      elapsedWorkingDays: 2,
      remainingWorkingDays: 18,
      requiredPerRemainingWorkingDay: 50,
      completedDays: 1,
      incompleteDays: 1,
      noCollectionDays: 1,
      neutralDays: 0,
      baseDailyTarget: 50,
      dailyTarget: 50,
      expectedProgressAmount: 100,
      progressVarianceAmount: 0,
      achievedAmount: 100,
      remainingAmount: 900,
      metDays: 1,
      yellowDays: 1,
      redDays: 1,
    },
    days: [
      {
        day: 1,
        date: "2026-03-01",
        amount: 0,
        target: 50,
        calendarStatus: "WORKING" as const,
        leaveType: null,
        note: null,
        isWorkingDay: true,
        isHoliday: false,
        holidayName: null,
        customerCount: 0,
        status: "red" as const,
      },
      {
        day: 2,
        date: "2026-03-02",
        amount: 100,
        target: 50,
        calendarStatus: "HOLIDAY" as const,
        leaveType: "AL" as const,
        note: "Public Holiday",
        isWorkingDay: false,
        isHoliday: true,
        holidayName: "Public Holiday",
        customerCount: 1,
        status: "neutral" as const,
      },
    ],
  };
  assert.deepEqual(mapCollectionDailyEditableCalendarDays(response), [
    { day: 1, status: "WORKING", leaveType: null, note: "", isWorkingDay: true, isHoliday: false, holidayName: "" },
    { day: 2, status: "HOLIDAY", leaveType: "AL", note: "Public Holiday", isWorkingDay: false, isHoliday: true, holidayName: "Public Holiday" },
  ]);
});

test("buildCollectionDailyCalendarPayloadDays converts blank holiday names to null", () => {
  assert.deepEqual(
    buildCollectionDailyCalendarPayloadDays([
      { day: 1, status: "WORKING", leaveType: null, note: "", isWorkingDay: true, isHoliday: false, holidayName: "" },
      { day: 2, status: "HOLIDAY", leaveType: "AL", note: "Public Holiday", isWorkingDay: false, isHoliday: true, holidayName: "AL" },
    ]),
    [
      { day: 1, status: "WORKING", leaveType: null, note: null, isWorkingDay: true, isHoliday: false, holidayName: null },
      { day: 2, status: "HOLIDAY", leaveType: "AL", note: "Public Holiday", isWorkingDay: false, isHoliday: true, holidayName: "AL" },
    ],
  );
});

test("selectCollectionDailyDirtyCalendarDays returns only changed dates", () => {
  const calendarDays = [
    {
      day: 1,
      status: "WORKING" as const,
      leaveType: null,
      note: "",
      isWorkingDay: true,
      isHoliday: false,
      holidayName: "",
    },
    {
      day: 2,
      status: "HOLIDAY" as const,
      leaveType: "AL" as const,
      note: "Annual leave",
      isWorkingDay: false,
      isHoliday: true,
      holidayName: "AL",
    },
    {
      day: 3,
      status: "WORKING" as const,
      leaveType: null,
      note: "",
      isWorkingDay: true,
      isHoliday: false,
      holidayName: "",
    },
  ];

  assert.deepEqual(selectCollectionDailyDirtyCalendarDays(calendarDays, new Set([2])), [
    calendarDays[1],
  ]);
  assert.deepEqual(selectCollectionDailyDirtyCalendarDays(calendarDays, new Set()), []);
});

test("updateCollectionDailyEditableCalendarDay updates only the targeted day", () => {
  const previous = [
    { day: 1, status: "WORKING" as const, leaveType: null, note: "", isWorkingDay: true, isHoliday: false, holidayName: "" },
    { day: 2, status: "WORKING" as const, leaveType: null, note: "", isWorkingDay: true, isHoliday: false, holidayName: "" },
  ];
  assert.deepEqual(
    updateCollectionDailyEditableCalendarDay(previous, 2, { status: "HOLIDAY", isHoliday: true, holidayName: "AL", leaveType: "AL" }),
    [
      { day: 1, status: "WORKING", leaveType: null, note: "", isWorkingDay: true, isHoliday: false, holidayName: "" },
      { day: 2, status: "HOLIDAY", leaveType: "AL", note: "", isWorkingDay: true, isHoliday: true, holidayName: "AL" },
    ],
  );
});

test("getCollectionDailyFirstWeekday matches JavaScript month indexing correctly", () => {
  assert.equal(getCollectionDailyFirstWeekday(2026, 3), 0);
  assert.equal(getCollectionDailyFirstWeekday(2026, 4), 3);
});

test("buildCollectionDailyReceiptKey normalizes primary and specific receipt keys", () => {
  assert.equal(buildCollectionDailyReceiptKey("record-1"), "record-1:primary");
  assert.equal(buildCollectionDailyReceiptKey("record-1", ""), "record-1:primary");
  assert.equal(buildCollectionDailyReceiptKey("record-1", "receipt-2"), "record-1:receipt-2");
});

test("collection daily receipt download ignores stale async completions", () => {
  const source = readFileSync(
    path.resolve(process.cwd(), "client/src/pages/collection/useCollectionDailyReceiptViewer.ts"),
    "utf8",
  );

  assert.match(
    source,
    /controller\.signal\.aborted \|\|\s*!isMountedRef\.current \|\|\s*downloadAbortControllerRef\.current !== controller/s,
  );
  assert.match(
    source,
    /isAbortError\(error\) \|\|\s*!isMountedRef\.current \|\|\s*downloadAbortControllerRef\.current !== controller/s,
  );
  assert.match(
    source,
    /const isCurrentDownload = downloadAbortControllerRef\.current === controller;\s*if \(isCurrentDownload\) \{\s*downloadAbortControllerRef\.current = null;\s*\}\s*if \(isMountedRef\.current && isCurrentDownload\) \{\s*setReceiptPreviewDownloading\(false\);/s,
  );
  assert.doesNotMatch(source, /if \(isMountedRef\.current\) \{\s*setReceiptPreviewDownloading\(false\);/s);
});

test("collection daily receipt viewer utils map daily receipts into collection records", () => {
  const receipt: CollectionDailyDayDetailsResponse["records"][number]["receipts"][number] = {
    id: "receipt-1",
    storagePath: "collection-receipts/receipt-1.PDF",
    originalFileName: "receipt-1.PDF",
    originalMimeType: "application/pdf",
    fileSize: 1234,
    receiptAmount: "25.00",
    createdAt: "2026-03-31T08:00:00.000Z",
  };

  assert.equal(inferReceiptExtension("receipt-1.PDF"), "pdf");
  assert.equal(inferReceiptExtension("receipt-without-extension"), "");

  assert.deepEqual(mapDailyReceiptToCollectionReceipt("record-1", receipt), {
    id: "receipt-1",
    collectionRecordId: "record-1",
    storagePath: "collection-receipts/receipt-1.PDF",
    originalFileName: "receipt-1.PDF",
    originalMimeType: "application/pdf",
    originalExtension: "pdf",
    fileSize: 1234,
    receiptAmount: "25.00",
    extractedAmount: null,
    extractionStatus: "unprocessed",
    extractionConfidence: null,
    receiptDate: null,
    receiptReference: null,
    fileHash: null,
    createdAt: "2026-03-31T08:00:00.000Z",
  });

  const record: CollectionDailyDayDetailsResponse["records"][number] = {
    id: "record-1",
    customerName: "Alice Tan",
    accountNumber: "ACC-1",
    batch: "P10",
    paymentDate: "2026-03-31",
    amount: 25,
    username: "staff1",
    collectionStaffNickname: "Staff Alpha",
    createdAt: "2026-03-31T07:00:00.000Z",
    paymentReference: "REF-1",
    receiptFile: null,
    receipts: [receipt],
  };
  const mappedRecord = mapDailyRecordToCollectionRecord(record);

  assert.equal(mappedRecord.id, "record-1");
  assert.equal(mappedRecord.amount, "25.00");
  assert.equal(mappedRecord.receiptCount, 1);
  assert.equal(mappedRecord.receiptTotalAmount, "25.00");
  assert.equal(mapDailyRecordToCollectionRecord({
    ...record, receipts: [receipt, { ...receipt, id: "extra", receiptAmount: "12.03" }],
  }).receiptTotalAmount, "37.03");
  assert.equal(mapDailyRecordToCollectionRecord({
    ...record, receipts: [receipt, { ...receipt, id: "legacy", receiptAmount: null }],
  }).receiptTotalAmount, "");
  assert.equal(mappedRecord.receipts[0]?.originalExtension, "pdf");
  assert.match(mappedRecord.receiptValidationMessage || "", /menunggu semakan/i);
});

test("parseCollectionApiErrorDetails extracts status, code, and message from API error payloads", () => {
  const parsed = parseCollectionApiErrorDetails(
    new Error(
      '409: {"ok":false,"message":"Collection record has changed since you opened it. Refresh and try again.","requestId":"req-409","error":{"code":"COLLECTION_RECORD_VERSION_CONFLICT","message":"Collection record has changed since you opened it. Refresh and try again."}}',
    ),
  );

  assert.equal(parsed.status, 409);
  assert.equal(parsed.code, "COLLECTION_RECORD_VERSION_CONFLICT");
  assert.equal(parsed.requestId, "req-409");
  assert.match(parsed.message, /changed since you opened/i);
  const parsedTopLevelCode = parseCollectionApiErrorDetails(
    new Error('409: {"ok":false,"message":"Conflict happened","code":"COLLECTION_RECORD_VERSION_CONFLICT"}'),
  );
  assert.equal(parsedTopLevelCode.code, "COLLECTION_RECORD_VERSION_CONFLICT");
  assert.match(parseApiError(new Error("409: {\"message\":\"Conflict happened\"}")), /conflict happened/i);
});

test("parseCollectionApiErrorDetails falls back safely for non-JSON errors", () => {
  const parsed = parseCollectionApiErrorDetails(new Error("Network Error"));
  assert.equal(parsed.status, null);
  assert.equal(parsed.code, null);
  assert.equal(parsed.requestId, null);
  assert.equal(parsed.message, "Network Error");
});
