import { Suspense, lazy, useEffect, useRef } from "react";
import { ChevronDown, Download, FileText } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { CollectionRecordsPagination, type RecordsPaginationProps } from "./CollectionRecordsPagination";
import { formatAmountRM } from "@/pages/collection/utils";
import type { CollectionAmountMyrNumber } from "@shared/collection-amount-types";

const CollectionRecordsPurgeSummaryCard = lazy(() =>
  import("@/pages/collection-records/CollectionRecordsPurgeSummaryCard").then((module) => ({
    default: module.CollectionRecordsPurgeSummaryCard,
  })),
);

export interface CollectionRecordsToolbarProps extends RecordsPaginationProps {
  summary: { totalRecords: number; totalAmount: CollectionAmountMyrNumber };
  viewAllLoading: boolean;
  exportingExcel: boolean;
  exportingPdf: boolean;
  canPurgeOldRecords: boolean;
  purgeSummaryLoading: boolean;
  purgingOldRecords: boolean;
  purgeSummary: {
    cutoffDate: string;
    eligibleRecords: number;
    totalAmount: CollectionAmountMyrNumber;
  } | null;
  onOpenViewAll: () => void;
  onOpenPurgeDialog: () => void;
  onExportExcel: () => void;
  onExportPdf: () => void;
}

function CollectionRecordsPurgeSummaryCardFallback() {
  return <div className="h-11 animate-pulse rounded-md border border-border bg-muted/20" />;
}

export function CollectionRecordsToolbar({
  summary,
  loadingRecords,
  viewAllLoading,
  exportingExcel,
  exportingPdf,
  canPurgeOldRecords,
  purgeSummaryLoading,
  purgingOldRecords,
  purgeSummary,
  onOpenViewAll,
  onOpenPurgeDialog,
  onExportExcel,
  onExportPdf,
  ...pagination
}: CollectionRecordsToolbarProps) {
  const exportBusy = exportingExcel || exportingPdf;
  const exportDisabledReason = exportBusy
    ? "Your export is being prepared. Please wait before starting another."
    : loadingRecords
      ? "Wait for records to finish loading before exporting."
      : null;
  const exportTriggerRef = useRef<HTMLButtonElement>(null);
  const restoreExportFocus = useRef(false);
  useEffect(() => {
    if (loadingRecords || exportBusy || !restoreExportFocus.current) return;
    restoreExportFocus.current = false;
    const trigger = exportTriggerRef.current;
    // A download may disable its launcher before Radix closes the menu. Restore
    // it once ready, but never steal focus from another control the user chose.
    if (trigger?.isConnected && (document.activeElement === document.body || document.activeElement === trigger)) {
      trigger.focus({ preventScroll: true });
    }
  }, [exportBusy, loadingRecords]);

  return (
    <>
      <div className="space-y-2" data-testid="collection-records-summary-actions">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <dl
            className="flex min-w-0 flex-wrap items-baseline gap-x-6 gap-y-2"
            aria-busy={loadingRecords}
            aria-label="Collection summary"
          >
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
              <dt className="text-sm text-muted-foreground">Total Records</dt>
              <dd className="min-w-0 text-base font-semibold tabular-nums [overflow-wrap:anywhere]">
                {loadingRecords ? "—" : summary.totalRecords}
              </dd>
            </div>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
              <dt className="text-sm text-muted-foreground">Total Collection Amount</dt>
              <dd className="min-w-0 text-base font-semibold tabular-nums [overflow-wrap:anywhere]">
                {loadingRecords ? "—" : formatAmountRM(summary.totalAmount)}
              </dd>
            </div>
          </dl>

          <div role="group" aria-label="Record Actions" data-floating-ai-avoid="true" className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <Button
              type="button"
              variant="secondary"
              className="rounded-md"
              onClick={onOpenViewAll}
              disabled={loadingRecords || viewAllLoading}
            >
              {viewAllLoading ? "Loading..." : "View All"}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  ref={exportTriggerRef}
                  type="button"
                  variant="outline"
                  disabled={loadingRecords || exportBusy}
                  aria-describedby={`collection-records-export-scope${exportDisabledReason ? " collection-records-export-disabled-reason" : ""}`}
                >
                  <Download className="mr-2 h-4 w-4" aria-hidden="true" />
                  {exportBusy ? "Exporting..." : "Export"}
                  <ChevronDown className="ml-2 h-4 w-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                onCloseAutoFocus={(event) => {
                  if (exportTriggerRef.current?.disabled) {
                    event.preventDefault();
                    restoreExportFocus.current = true;
                  }
                }}
              >
                <DropdownMenuItem className="min-h-11 sm:min-h-9" disabled={loadingRecords || exportBusy} onSelect={onExportExcel}>
                  <Download className="mr-2 h-4 w-4" aria-hidden="true" />Export Excel
                </DropdownMenuItem>
                <DropdownMenuItem className="min-h-11 sm:min-h-9" disabled={loadingRecords || exportBusy} onSelect={onExportPdf}>
                  <FileText className="mr-2 h-4 w-4" aria-hidden="true" />Export PDF
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <p
          id="collection-records-export-scope"
          data-testid="collection-records-export-scope"
          className="text-sm leading-relaxed text-muted-foreground"
        >
          Excel and PDF include records across all pages using the filters last applied to the table.
        </p>
        {exportDisabledReason ? (
          <p
            id="collection-records-export-disabled-reason"
            data-testid="collection-records-export-disabled-reason"
            role="status"
            className="text-sm leading-relaxed text-muted-foreground"
          >
            {exportDisabledReason}
          </p>
        ) : null}
      </div>

      {canPurgeOldRecords ? (
        <Suspense fallback={<CollectionRecordsPurgeSummaryCardFallback />}>
          <CollectionRecordsPurgeSummaryCard
            loadingRecords={loadingRecords}
            purgeSummaryLoading={purgeSummaryLoading}
            purgingOldRecords={purgingOldRecords}
            purgeSummary={purgeSummary}
            onOpenPurgeDialog={onOpenPurgeDialog}
          />
        </Suspense>
      ) : null}

      <CollectionRecordsPagination
        {...pagination} selectId="collection-records-page-size" sizes={[50, 100, 200]} loadingRecords={loadingRecords}
      />
    </>
  );
}
