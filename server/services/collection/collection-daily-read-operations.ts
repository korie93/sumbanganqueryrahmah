import { badRequest } from "../../http/errors";
import { readPageLimit } from "../../http/validation";
import { safeParseInteger } from "../../lib/safe-parse";
import {
  parseCollectionAmountMyrInput,
  parseCollectionAmountMyrNumber,
} from "../../../shared/collection-amount-types";
import type { AuthenticatedUser } from "../../auth/guards";
import { resolveCurrentCollectionNicknameFromSession } from "../../routes/collection-access";
import {
  isValidCollectionDate,
  isValidCollectionMonthKey,
  normalizeCollectionText,
} from "../../routes/collection.validation";
import { getCollectionDailyStatusMessage } from "./collection-daily-utils";
import { getDailyTargetForOwner } from "./collection-daily-target-operations";
import { CollectionDailyOverviewService } from "./collection-daily-overview.service";
import {
  parseRequestedDailyUsernames,
  resolveDailySelectedUsers,
} from "./collection-daily-user-operations";
import {
  CollectionServiceSupport,
  type CollectionStoragePort,
  type ListQuery,
} from "./collection-service-support";
import { getCollectionReportFreshness } from "./collection-report-freshness";

type RequireUserFn = (user?: AuthenticatedUser) => AuthenticatedUser;

export class CollectionDailyReadOperations extends CollectionServiceSupport {
  private readonly dailyOverviewService: CollectionDailyOverviewService;
  private readonly requireUserFn: RequireUserFn;

  constructor(
    storage: CollectionStoragePort,
    requireUser: RequireUserFn,
  ) {
    super(storage);
    this.requireUserFn = requireUser;
    this.dailyOverviewService = new CollectionDailyOverviewService(this.storage);
  }

  async getDailyOverview(userInput: AuthenticatedUser | undefined, query: ListQuery) {
    const user = this.requireUserFn(userInput);
    const year = safeParseInteger(query.year, { min: 2000, max: 2100 });
    const month = safeParseInteger(query.month, { min: 1, max: 12 });

    if (year === null) throw badRequest("Invalid year.");
    if (month === null) throw badRequest("Invalid month.");
    const computation = await this.dailyOverviewService.buildDailyOverviewComputation(user, year, month, query);
    const selectedUsernames = computation.selectedUsers.map((item) => item.username);
    const currentNickname = await resolveCurrentCollectionNicknameFromSession(this.storage, user);
    const freshness = await getCollectionReportFreshness(this.storage, {
      from: `${year}-${String(month).padStart(2, "0")}-01`,
      to: `${year}-${String(month).padStart(2, "0")}-${String(computation.daysInMonth).padStart(2, "0")}`,
      nicknames: selectedUsernames,
    });

    return {
      ok: true as const,
      username: selectedUsernames[0] || normalizeCollectionText(currentNickname) || user.username.toLowerCase(),
      usernames: selectedUsernames,
      role: computation.selectedUsers.length === 1 ? computation.selectedUsers[0].role : "mixed",
      month: {
        year,
        month,
        daysInMonth: computation.daysInMonth,
      },
      summary: computation.summary,
      days: computation.days,
      carryForwardRule:
        "Daily requirement is calculated from remaining target divided by remaining working days, capped by the monthly target.",
      freshness,
    };
  }

  async getMonthlyTarget(userInput: AuthenticatedUser | undefined, query: ListQuery) {
    const user = this.requireUserFn(userInput);
    const monthKey = normalizeCollectionText(query.month || query.targetMonth);
    if (!monthKey || !isValidCollectionMonthKey(monthKey)) {
      throw badRequest("Invalid month.");
    }

    const [yearText, monthText] = monthKey.split("-");
    const year = safeParseInteger(yearText, { min: 2000, max: 2100 });
    const month = safeParseInteger(monthText, { min: 1, max: 12 });
    if (year === null || month === null) {
      throw badRequest("Invalid month.");
    }
    const [availableUsers, currentNickname] = await Promise.all([
      this.dailyOverviewService.listAvailableDailyUsers(user),
      resolveCurrentCollectionNicknameFromSession(this.storage, user),
    ]);
    const selectedUsers = resolveDailySelectedUsers(
      user,
      parseRequestedDailyUsernames(query),
      availableUsers,
      currentNickname,
    );

    if (selectedUsers.length !== 1) {
      throw badRequest("Please select exactly one staff nickname to load monthly target.");
    }

    const selectedUser = selectedUsers[0]!;
    const currentNicknameLower = normalizeCollectionText(currentNickname).toLowerCase();
    const currentUsernameLower = normalizeCollectionText(user.username).toLowerCase();
    const fallbackUsernames =
      currentNicknameLower &&
      currentUsernameLower &&
      selectedUser.username.toLowerCase() === currentNicknameLower &&
      currentNicknameLower !== currentUsernameLower
        ? [currentUsernameLower]
        : [];
    const target = await getDailyTargetForOwner(
      this.storage,
      selectedUser.username,
      year,
      month,
      fallbackUsernames,
    );
    const monthlyTarget = parseCollectionAmountMyrInput(target?.monthlyTarget ?? 0, {
      allowZero: true,
    }) ?? 0;

    return {
      ok: true as const,
      nickname: selectedUser.username,
      month: {
        key: monthKey,
        year,
        month,
      },
      monthlyTarget,
      configured: Boolean(target),
      source: target ? "configured" as const : "missing" as const,
    };
  }

  async getDailyDayDetails(userInput: AuthenticatedUser | undefined, query: ListQuery) {
    const user = this.requireUserFn(userInput);
    const date = normalizeCollectionText(query.date);
    if (!date || !isValidCollectionDate(date)) throw badRequest("Invalid date.");

    const [yearText, monthText] = date.split("-");
    const year = safeParseInteger(yearText, { min: 2000, max: 2100 });
    const month = safeParseInteger(monthText, { min: 1, max: 12 });
    if (year === null || month === null) throw badRequest("Invalid date.");
    const pageRaw = safeParseInteger(query.page);
    const pageSize = readPageLimit(query.pageSize, 10, 100);
    const requestedPage = pageRaw !== null ? Math.max(1, pageRaw) : 1;

    const computation = await this.dailyOverviewService.buildDailyOverviewComputation(user, year, month, query);
    const selectedUsernames = computation.selectedUsers.map((item) => item.username);
    const dayOverview = computation.days.find((item) => item.date === date);
    if (!dayOverview) {
      throw badRequest("Date is outside selected month.");
    }

    const totalRecords = Math.max(0, Number(dayOverview.customerCount || 0));
    const totalPages = Math.max(1, Math.ceil(totalRecords / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const offset = (page - 1) * pageSize;
    const pagedRecords = await this.storage.listCollectionRecords({
      from: date,
      to: date,
      nicknames: selectedUsernames,
      limit: pageSize,
      offset,
    });
    const pagedCustomers = pagedRecords.map((record) => ({
      id: record.id,
      customerName: record.customerName,
      accountNumber: record.accountNumber,
      amount: parseCollectionAmountMyrNumber(record.amount),
      collectionStaffNickname: record.collectionStaffNickname,
    }));

    const status = dayOverview.status;
    const message = getCollectionDailyStatusMessage(status);
    const freshness = await getCollectionReportFreshness(this.storage, {
      from: date,
      to: date,
      nicknames: selectedUsernames,
    });

    await this.auditCollectionPiiAccess({
      action: "READ_COLLECTION_PII_DAY_DETAILS",
      user,
      targetResource: "collection:day-details",
      recordCount: pagedRecords.length,
      totalRecords,
      page,
      pageSize,
      date,
      nicknameCount: selectedUsernames.length,
    });

    return {
      ok: true as const,
      username: selectedUsernames[0] || normalizeCollectionText(
        await resolveCurrentCollectionNicknameFromSession(this.storage, user),
      ) || user.username.toLowerCase(),
      usernames: selectedUsernames,
      date,
      status,
      message,
      amount: dayOverview.amount,
      dailyTarget: dayOverview.target,
      customers: pagedCustomers,
      summary: {
        monthlyTarget: computation.summary.monthlyTarget,
        collected: computation.summary.collectedAmount,
        balanced: computation.summary.balancedAmount,
        totalForDate: dayOverview.amount,
        targetForDate: dayOverview.target,
      },
      pagination: {
        page,
        pageSize,
        totalRecords,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
      records: pagedRecords.map((record) => ({
        id: record.id,
        customerName: record.customerName,
        accountNumber: record.accountNumber,
        paymentDate: record.paymentDate,
        amount: parseCollectionAmountMyrNumber(record.amount),
        batch: record.batch,
        paymentReference: record.accountNumber,
        username: record.createdByLogin,
        collectionStaffNickname: record.collectionStaffNickname,
        createdAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : String(record.createdAt),
        receiptFile: record.receiptFile,
        receipts: (record.receipts || []).map((receipt) => ({
          id: receipt.id,
          storagePath: receipt.storagePath,
          originalFileName: receipt.originalFileName,
          originalMimeType: receipt.originalMimeType,
          fileSize: receipt.fileSize,
          receiptAmount: receipt.receiptAmount ?? null,
          createdAt: receipt.createdAt instanceof Date ? receipt.createdAt.toISOString() : String(receipt.createdAt),
        })),
      })),
      freshness,
    };
  }
}
