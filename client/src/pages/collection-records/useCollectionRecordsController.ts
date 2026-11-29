import {
  useCallback,
  useMemo,
  useState,
} from "react";
import {
  getCollectionRecords,
  type CollectionRecord,
} from "@/lib/api";
import {
  buildCollectionRecordsTableViewModel,
  type CollectionRecordsToolbarViewModel,
} from "@/pages/collection-records/collection-records-view-models";
import { useCollectionRecordsActions } from "@/pages/collection-records/useCollectionRecordsActions";
import { useCollectionRecordEdit } from "@/pages/collection-records/useCollectionRecordEdit";
import { useCollectionRecordsData } from "@/pages/collection-records/useCollectionRecordsData";
import type { ReceiptPreviewRequest } from "@/pages/collection-records/ReceiptPreviewSession";
import { useCollectionViewAllRecords } from "@/pages/collection-records/useCollectionViewAllRecords";
import { canMutateCollectionRecords } from "@shared/user-roles";
import type { CollectionTableSort } from "./CollectionSortHeading";

type UseCollectionRecordsControllerParams = {
  role: string;
};

const COLLECTION_RECORDS_EXPORT_BATCH_SIZE = 200;

export function useCollectionRecordsController({
  role,
}: UseCollectionRecordsControllerParams) {
  const canEdit = canMutateCollectionRecords(role);
  const canDeleteGlobal = canMutateCollectionRecords(role);
  const canUseNicknameFilter =
    role === "admin" || role === "manager" || role === "superuser";
  const canUseTeamLeaderFilter = role === "manager" || role === "superuser";
  const canUseDuplicateFilter = role === "superuser";
  const canPurgeOldRecords = role === "superuser";

  const {
    records,
    loadingRecords,
    recordsLoadFailed,
    fromDate,
    toDate,
    searchInput,
    nicknameFilter,
    leaderFilter,
    sourceImportFilter,
    agingFilter,
    classificationFilter,
    duplicateOnly,
    sortValue,
    nicknameOptions,
    loadingNicknames,
    sourceOptions,
    loadingSources,
    teamOptions,
    loadingTeams,
    page,
    pageSize,
    pageOffset,
    pagedStart,
    pagedEnd,
    totalPages,
    totalRecords,
    totalAmount,
    hasNextPage,
    hasPreviousPage,
    setFromDate,
    setToDate,
    setSearchInput,
    setNicknameFilter,
    setLeaderFilter,
    setSourceImportFilter,
    setAgingFilter,
    setClassificationFilter,
    setDuplicateOnly,
    setSortValue,
    buildCurrentFilters,
    loadRecords,
    handleFilter,
    handleResetFilter,
    handlePrevPage,
    handleNextPage,
    handlePageSizeChange,
    getAppliedFilters,
  } = useCollectionRecordsData({ canUseNicknameFilter, canUseTeamLeaderFilter, canUseDuplicateFilter });
  const [receiptPreviewRequest, setReceiptPreviewRequest] = useState<ReceiptPreviewRequest | null>(null);
  const handleViewReceipt = useCallback((record: CollectionRecord, receiptId?: string) => {
    setReceiptPreviewRequest(receiptId ? { record, receiptId } : { record });
  }, []);
  const closeReceiptPreview = useCallback(() => setReceiptPreviewRequest(null), []);
  const receiptPreview = useMemo(() => ({
    request: receiptPreviewRequest,
    onClose: closeReceiptPreview,
  }), [closeReceiptPreview, receiptPreviewRequest]);

  const visibleRecords = records;
  const summary = useMemo(
    () => ({
      totalRecords,
      totalAmount,
    }),
    [totalAmount, totalRecords],
  );
  const {
    handleOpenViewAll,
    viewAll,
    viewAllLoading,
  } = useCollectionViewAllRecords({
    buildCurrentFilters,
    searchInput,
  });
  const refreshRecords = useCallback(
    () => loadRecords(getAppliedFilters()),
    [getAppliedFilters, loadRecords],
  );
  const loadExportRecords = useCallback(async () => {
    const appliedFilters = getAppliedFilters();
    if (summary.totalRecords <= 0) {
      return [];
    }

    const allRecords: CollectionRecord[] = [];
    let nextCursor: string | null = null;

    do {
      const response = await getCollectionRecords({
        ...appliedFilters,
        limit: COLLECTION_RECORDS_EXPORT_BATCH_SIZE,
        cursor: nextCursor,
      });
      const pageRecords = Array.isArray(response?.records) ? response.records : [];
      allRecords.push(...pageRecords);
      nextCursor =
        typeof response?.pagination?.nextCursor === "string"
          ? response.pagination.nextCursor
          : typeof response?.nextCursor === "string"
            ? response.nextCursor
            : null;
    } while (nextCursor);

    return allRecords;
  }, [getAppliedFilters, summary.totalRecords]);
  const actions = useCollectionRecordsActions({
    canPurgeOldRecords,
    canUseNicknameFilter,
    fromDate,
    toDate,
    nicknameFilter,
    summary,
    loadExportRecords,
    onRefreshRecords: refreshRecords,
  });
  const refreshAfterMutation = useCallback(
    async () =>
      Promise.all([
        refreshRecords(),
        actions.refreshPurgeSummary(),
      ]),
    [actions, refreshRecords],
  );
  const { editDialog, openEditDialog } = useCollectionRecordEdit({
    canManageManualSettlement: role === "superuser",
    loadingNicknames,
    nicknameOptions,
    onRefresh: refreshAfterMutation,
    onViewReceipt: handleViewReceipt,
  });
  const table = useMemo(
    () =>
      buildCollectionRecordsTableViewModel({
        visibleRecords,
        paginatedRecords: visibleRecords,
        pageOffset,
        loadingRecords,
        canEdit,
        canDeleteGlobal,
        onEdit: openEditDialog,
        onDelete: actions.requestDelete,
        onViewReceipt: (record, _launcher, receiptId) => handleViewReceipt(record, receiptId),
      }),
    [
      actions.requestDelete,
      canEdit,
      canDeleteGlobal,
      handleViewReceipt,
      loadingRecords,
      openEditDialog,
      pageOffset,
      visibleRecords,
    ],
  );
  const toolbar = useMemo<CollectionRecordsToolbarViewModel>(
    () => ({
      summary,
      loadingRecords,
      viewAllLoading,
      exportingExcel: actions.toolbar.exportingExcel,
      exportingPdf: actions.toolbar.exportingPdf,
      canPurgeOldRecords,
      purgeSummaryLoading: actions.toolbar.purgeSummaryLoading,
      purgingOldRecords: actions.toolbar.purgingOldRecords,
      purgeSummary: actions.toolbar.purgeSummary,
      pagedStart,
      pagedEnd,
      totalRecords,
      tablePage: page,
      totalPages,
      tablePageSize: pageSize,
      hasNextPage,
      hasPreviousPage,
      onOpenViewAll: () => void handleOpenViewAll(),
      onOpenPurgeDialog: () => void actions.toolbar.onOpenPurgeDialog(),
      onExportExcel: () => void actions.toolbar.onExportExcel(),
      onExportPdf: () => void actions.toolbar.onExportPdf(),
      onTablePageSizeChange: handlePageSizeChange,
      onPrevPage: handlePrevPage,
      onNextPage: handleNextPage,
    }),
    [
      actions.toolbar,
      canPurgeOldRecords,
      handleNextPage,
      handleOpenViewAll,
      handlePageSizeChange,
      handlePrevPage,
      hasNextPage,
      hasPreviousPage,
      loadingRecords,
      page,
      pageSize,
      pagedEnd,
      pagedStart,
      totalPages,
      totalRecords,
      summary,
      viewAllLoading,
    ],
  );

  const applied = getAppliedFilters();
  const sort: CollectionTableSort = {
    sortBy: applied.sortBy,
    sortDirection: applied.sortDirection,
    onChange(field, direction) {
      setSortValue(`${field}_${direction}`);
      void handleFilter();
    },
  };
  return {
    canEdit,
    recordsLoadFailed,
    canDeleteGlobal,
    canUseNicknameFilter,
    canUseTeamLeaderFilter,
    canPurgeOldRecords,
    filters: {
      canUseDuplicateFilter,
      duplicateOnly,
      onDuplicateOnlyChange: setDuplicateOnly,
      fromDate,
      toDate,
      searchInput,
      nicknameFilter,
      leaderFilter,
      sourceImportFilter,
      agingFilter,
      classificationFilter,
      sortValue,
      nicknameOptions,
      loadingNicknames,
      sourceOptions,
      loadingSources,
      teamOptions,
      loadingTeams,
      loadingRecords,
      onFromDateChange: setFromDate,
      onToDateChange: setToDate,
      onSearchInputChange: setSearchInput,
      onNicknameFilterChange: setNicknameFilter,
      onLeaderFilterChange: setLeaderFilter,
      onSourceImportFilterChange: setSourceImportFilter,
      onAgingFilterChange: setAgingFilter,
      onClassificationFilterChange: setClassificationFilter,
      onSortValueChange: setSortValue,
      onFilter: () => void handleFilter(),
      onReset: () => void handleResetFilter(),
    },
    table: { ...table, sort },
    toolbar,
    receiptPreview,
    editDialog: {
      ...editDialog,
    },
    deleteDialog: actions.deleteDialog,
    purgeDialog: actions.purgeDialog,
    viewAll: {
      ...viewAll,
      onViewReceipt: (record: CollectionRecord, _launcher?: HTMLElement, receiptId?: string) => handleViewReceipt(record, receiptId),
    },
  };
}

export type CollectionRecordsControllerValue = ReturnType<
  typeof useCollectionRecordsController
>;
