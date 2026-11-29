import { useContext } from "react";
import { Button } from "@/components/ui/button";
import { CollectionRecordsTranslation } from "./collection-records-translation";
import { buildCollectionRecordsPaginationControlsState } from "@/pages/collection-records/collection-records-toolbar-utils";

export interface RecordsPaginationProps {
  loadingRecords: boolean;
  pagedStart: number;
  pagedEnd: number;
  totalRecords: number;
  tablePage: number;
  totalPages: number;
  tablePageSize: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  onTablePageSizeChange: (value: number) => void;
  onPrevPage: () => void;
  onNextPage: () => void;
}

export function CollectionRecordsPagination({
  selectId, sizes, loadingRecords, pagedStart, pagedEnd, totalRecords, tablePage, totalPages,
  tablePageSize, hasNextPage, hasPreviousPage, onTablePageSizeChange, onPrevPage, onNextPage,
}: RecordsPaginationProps & { selectId: string; sizes: readonly number[] }) {
  const t = useContext(CollectionRecordsTranslation);
  const paginationControls = buildCollectionRecordsPaginationControlsState({
    hasNextPage,
    hasPreviousPage,
    loadingRecords,
  });
  const visibleRangeLabel =
    totalRecords > 0 && pagedEnd >= pagedStart ? `${pagedStart}–${pagedEnd}` : "0";
  const paginationBusyProps = paginationControls.paginationBusy
    ? { "aria-busy": "true" as const }
    : {};

  return (
    <div
      className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border py-3"
      data-floating-ai-avoid="true"
      {...paginationBusyProps}
    >
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          {paginationControls.paginationBusy
            ? t("common.collection.pages.updating")
            : t("common.collection.pages.range", { range: visibleRangeLabel, total: totalRecords })}
        </p>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
        <label className="sr-only" htmlFor={selectId}>
          {t("common.collection.pages.size")}
        </label>
        <select
          id={selectId}
          name="collectionRecordsPageSize"
          value={String(tablePageSize)}
          onChange={(event) => onTablePageSizeChange(Number(event.target.value))}
          disabled={paginationControls.pageSizeDisabled}
          className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm sm:h-9 sm:w-[132px]"
        >
          {sizes.map(size => (
            <option key={size} value={size}>{t("common.collection.pages.perPage", { size })}</option>
          ))}
        </select>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="flex-1 rounded-md px-4 sm:flex-none"
          disabled={paginationControls.previousDisabled}
          onClick={onPrevPage}
        >
          {t("common.collection.pages.previous")}
        </Button>
        <span className="text-center text-xs font-medium text-muted-foreground sm:text-left">
          {t("common.collection.pages.page", { page: tablePage, total: totalPages })}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="flex-1 rounded-md px-4 sm:flex-none"
          disabled={paginationControls.nextDisabled}
          onClick={onNextPage}
        >
          {t("common.collection.pages.next")}
        </Button>
      </div>
    </div>
  );
}
