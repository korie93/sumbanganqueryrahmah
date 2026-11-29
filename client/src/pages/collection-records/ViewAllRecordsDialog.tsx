import { CollectionRecordCard } from "./CollectionRecordCard";
import "@/components/data/table-scroll-frame.css";
import { CollectionRecordBrowser } from "./CollectionRecordBrowser";
import { Suspense, lazy } from "react";
import { Button } from "@/components/ui/button";
import { mobileFullscreenDialogViewportClassName } from "@/components/ui/dialog-viewport";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { STANDARD_PAGE_SIZE_OPTIONS } from "@/components/data/AppPaginationBar";
import { useIsMobile } from "@/hooks/use-mobile";
import type { CollectionRecord } from "@/lib/api";
import type { ViewCollectionReceipt } from "./types";
import type { CollectionTableSort } from "./CollectionSortHeading";
import { CollectionRecordsPagination } from "./CollectionRecordsPagination";
import { formatAmountRM } from "@/pages/collection/utils";
import type { CollectionAmountMyrNumber } from "@shared/collection-amount-types";

const VIEW_ALL_PAGE_SIZE_OPTIONS = [...STANDARD_PAGE_SIZE_OPTIONS];
const ViewAllRecordsDesktopTable = lazy(() =>
  import("@/pages/collection-records/ViewAllRecordsDesktopTable").then((module) => ({
    default: module.ViewAllRecordsDesktopTable,
  })),
);

export interface ViewAllRecordsDialogProps {
  sort?: CollectionTableSort | undefined;
  open: boolean;
  loading: boolean;
  pageFailed?: boolean;
  fromDate: string;
  toDate: string;
  viewAllRecords: CollectionRecord[];
  viewAllSummary: { totalRecords: number; totalAmount: CollectionAmountMyrNumber };
  page: number;
  pageSize: number;
  totalPages: number;
  onOpenChange: (open: boolean) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  onOpenRecord?: ((record: CollectionRecord) => void) | undefined;
  onViewReceipt: ViewCollectionReceipt;
  toDisplayDate: (value: string) => string;
}

function ViewAllRecordsDesktopTableFallback() {
  return (
    <div className="rounded-md border border-border/60 px-4 py-6 text-center text-sm text-muted-foreground">
      Loading full records table...
    </div>
  );
}

export function ViewAllRecordsDialog({
  sort,
  open,
  loading,
  pageFailed,
  fromDate,
  toDate,
  viewAllRecords,
  viewAllSummary,
  page,
  pageSize,
  totalPages,
  onOpenChange,
  onPageChange,
  onPageSizeChange,
  onOpenRecord,
  onViewReceipt,
  toDisplayDate,
}: ViewAllRecordsDialogProps) {
  const isMobile = useIsMobile();
  const dialogDescription = `Dari ${toDisplayDate(fromDate)} hingga ${toDisplayDate(toDate)}`;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={
          isMobile
            ? `${mobileFullscreenDialogViewportClassName} flex w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0`
            : "flex h-[90vh] w-[96vw] max-w-[96vw] flex-col gap-0 overflow-hidden p-0"
        }
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Senarai Penuh Rekod Collection</DialogTitle>
          <DialogDescription>{dialogDescription}</DialogDescription>
        </DialogHeader>
        <CollectionRecordBrowser records={viewAllRecords} offset={(page - 1) * pageSize} totalRecords={viewAllSummary.totalRecords} loading={loading} failed={pageFailed}
          previousPage={page > 1 ? () => onPageChange(page - 1) : undefined}
          nextPage={page < totalPages ? () => onPageChange(page + 1) : undefined}
          onOpenRecord={onOpenRecord} onViewReceipt={onViewReceipt}>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div
            className={
              isMobile
                ? "shrink-0 border-b bg-background px-4 py-4 pr-12"
                : "shrink-0 border-b bg-background px-6 py-4"
            }
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-xl font-semibold">Senarai Penuh Rekod Collection</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {dialogDescription}
                </p>
                <div className="mt-2 text-sm text-muted-foreground">
                  Total Records:{" "}
                  <span className="font-medium text-foreground">
                    {viewAllSummary.totalRecords}
                  </span>
                  {" | "}
                  Total Collection:{" "}
                  <span className="font-medium text-foreground">
                    {formatAmountRM(viewAllSummary.totalAmount)}
                  </span>
                </div>
              </div>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </div>
          </div>

          <div
            className={`flex min-h-0 flex-1 flex-col overflow-hidden ${isMobile ? "px-3 pb-3 pt-3" : "gap-3 p-4"}`}
          >
            <div
              className={
                isMobile
                  ? "shrink-0 border-b border-border/60 bg-background pb-[calc(var(--safe-area-inset-bottom)+0.25rem)] shadow-sm"
                  : ""
              }
              data-floating-ai-avoid="true"
            >
              <CollectionRecordsPagination
                selectId="collection-view-all-page-size" sizes={VIEW_ALL_PAGE_SIZE_OPTIONS}
                loadingRecords={loading} totalRecords={viewAllSummary.totalRecords}
                pagedStart={(page - 1) * pageSize + 1} pagedEnd={(page - 1) * pageSize + viewAllRecords.length}
                tablePage={page} totalPages={totalPages} tablePageSize={pageSize}
                hasPreviousPage={page > 1} hasNextPage={page < totalPages}
                onPrevPage={() => onPageChange(page - 1)} onNextPage={() => onPageChange(page + 1)}
                onTablePageSizeChange={onPageSizeChange}
              />
            </div>

            <div
              className={
                isMobile
                  ? "min-h-0 flex-1 overflow-hidden pt-3"
                  : "table-scroll-frame min-h-0 flex-1"
              }
            >
              {isMobile ? (
                <div className="min-h-0 h-full overflow-y-auto overscroll-y-contain rounded-[1.5rem] border border-border/60 bg-background p-3 shadow-sm [touch-action:pan-y]">
                  {loading ? (
                    <div className="rounded-2xl border border-border/60 bg-background px-4 py-6 text-center text-sm text-muted-foreground">
                      Loading full records...
                    </div>
                  ) : viewAllRecords.length === 0 ? (
                    <div className="rounded-2xl border border-border/60 bg-background px-4 py-6 text-center text-sm text-muted-foreground">
                      Tiada rekod dalam julat tarikh yang dipilih.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {viewAllRecords.map((record, index) => (
                        <CollectionRecordCard
                          key={record.id}
                          record={record}
                          number={(page - 1) * pageSize + index + 1}
                          onOpenRecord={onOpenRecord}
                          onViewReceipt={onViewReceipt}
                        />
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <Suspense fallback={<ViewAllRecordsDesktopTableFallback />}>
                  <ViewAllRecordsDesktopTable
                    sort={sort}
                    loading={loading}
                    viewAllRecords={viewAllRecords}
                    page={page}
                    pageSize={pageSize}
                    onOpenRecord={onOpenRecord}
                    onViewReceipt={onViewReceipt}
                  />
                </Suspense>
              )}
            </div>
          </div>
        </div>
        </CollectionRecordBrowser>
      </DialogContent>
    </Dialog>
  );
}
