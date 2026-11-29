import { useContext } from "react";
import { CollectionRecordsTranslation } from "./collection-records-translation";
import { CollectionRecordName } from "./CollectionRecordName";
import { CollectionPageCheckbox, CollectionRecordCheckbox } from "./CollectionSelectionCheckbox";
import { CollectionAmountHeading } from "./CollectionAmountHeading";
import { CollectionSortHeading } from "./CollectionSortHeading";
import { CollectionReceiptCountButton } from "./CollectionReceiptCountButton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CollectionRecordsTableProps } from "@/pages/collection-records/CollectionRecordsTable";
import { buildCollectionRecordRowAriaLabel } from "@/pages/collection-records/collection-record-row-aria";
import { getCollectionRecordSourceLabel } from "@/pages/collection-records/collection-source-label";
import { formatIsoDateToDDMMYYYY } from "@/lib/date-format";
import { cn } from "@/lib/utils";
import {
  formatCollectionOptionalAmount,
  getCollectionCpStatusLabel,
  getCollectionMatchAccuracyLabel,
} from "@/pages/collection-records/collection-coverage";
import { getCollectionCardNumberLabel } from "@/pages/collection-records/utils";
import { CollectionRecordActions } from "./CollectionRecordActions";
import "@/components/data/table-scroll-frame.css";
import "./CollectionRecordsDesktopTable.css";

type CollectionRecordsDesktopTableProps = CollectionRecordsTableProps & {
  viewMode?: "compact" | "full";
};

export function CollectionRecordsDesktopTable({
  sort,
  loadingRecords,
  visibleRecords,
  paginatedRecords,
  pageOffset,
  canEdit,
  lastViewedRecordId = null,
  onOpenRecord,
  onViewReceipt,
  onEdit,
  onDelete,
  canDeleteRow,
  viewMode = "compact",
}: CollectionRecordsDesktopTableProps) {
  const t = useContext(CollectionRecordsTranslation);
  const missing = t("common.collection.records.missing");
  if ((loadingRecords && !sort) || visibleRecords.length === 0) {
    return (
      <div role="status" className="rounded-lg border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
        {loadingRecords ? "Loading records..." : "No collection records found."}
      </div>
    );
  }

  const hasRowActions = canEdit || paginatedRecords.some(canDeleteRow);
  const isCompact = viewMode === "compact";
  const showActionsColumn = !isCompact || hasRowActions;

  return (
    <div className="table-scroll-frame @container">
      <Table
        aria-label="Collection records"
        className={cn("text-sm", isCompact ? "collection-records-table--compact min-w-[64rem]" : "min-w-[2140px]")}
        containerProps={{
          role: "region",
          "aria-label": "Collection records, scroll to view more columns and rows",
          className: cn("collection-records-table-scroll", isCompact && "collection-records-table-scroll--compact", hasRowActions && "collection-records-table-scroll--actions"),
        }}
      >
        <TableHeader>
          <TableRow>
            <TableHead className="collection-records-table-number sticky top-0 border-b border-border/70 bg-muted">No.</TableHead>
            <TableHead className="collection-records-table-identity sticky top-0 border-b border-border/70 bg-muted">
              <div className="flex min-w-0 items-center gap-1"><CollectionPageCheckbox records={loadingRecords ? [] : paginatedRecords} />{t("common.collection.records.customerName")}</div>
            </TableHead>
            {isCompact ? (
              <TableHead className="sticky top-0 z-[var(--z-sticky-header)] min-w-52 border-b border-border/70 bg-muted">{t("common.collection.records.cardAccount")}</TableHead>
            ) : (
              <>
                <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted">{t("common.collection.records.cardNumber")}</TableHead>
                <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted">{t("common.collection.records.accountNumber")}</TableHead>
              </>
            )}
            <CollectionAmountHeading sort={sort} key={viewMode} hasPinnedActions={hasRowActions} className="collection-records-table-value sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted text-right" />
            <CollectionSortHeading field="paymentDate" sort={sort} className={cn("sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted", isCompact && "w-28")} />
            <TableHead className={cn("sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted", isCompact && "w-28")}>{t("common.collection.records.receipt")}</TableHead>
            {!isCompact && (
              <>
                <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted">{t("common.collection.records.icNumber")}</TableHead>
                <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted">{t("common.collection.records.customerPhone")}</TableHead>
                <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted">{t("common.collection.records.batch")}</TableHead>
                <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted text-right">{t("common.collection.breakdown.due")}</TableHead>
                <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted text-right">{t("common.collection.records.billingPrincipal")}</TableHead>
                <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted">{t("common.collection.records.cpStatus")}</TableHead>
                <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted">{t("common.collection.records.aging")}</TableHead>
                <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted">{t("common.collection.records.match")}</TableHead>
              </>
            )}
            <TableHead className="collection-records-table-value sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted">{t("common.collection.records.staffNickname")}</TableHead>
            {!isCompact && <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted">{t("common.collection.records.sourceFile")}</TableHead>}
            {showActionsColumn && <TableHead className={cn("sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-muted text-right", hasRowActions && "collection-records-table-actions")}>{t("common.collection.records.actions")}</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loadingRecords ? (
            <TableRow><TableCell colSpan={isCompact ? (showActionsColumn ? 8 : 7) : 18} className="py-6 text-center text-muted-foreground">
              <span role="status">{t("common.collection.records.loading")}</span>
            </TableCell></TableRow>
          ) : paginatedRecords.map((record, index) => {
            const amount = formatCollectionOptionalAmount(record.amount, missing);
            return (
              <TableRow
                key={record.id}
                data-last-viewed={record.id === lastViewedRecordId ? "true" : undefined}
                aria-label={buildCollectionRecordRowAriaLabel({
                  formattedAmount: amount,
                  formattedPaymentDate: formatIsoDateToDDMMYYYY(record.paymentDate),
                  record,
                  recordNumber: pageOffset + index + 1,
                })}
              >
                <TableCell className="collection-records-table-number py-2 text-muted-foreground">
                  {pageOffset + index + 1}
                </TableCell>
                <TableCell className="collection-records-table-identity py-2 font-medium">
                  <div className="flex min-w-0 items-center gap-1">
                    <CollectionRecordCheckbox record={record} />
                    <span className="block min-w-0 whitespace-normal wrap-anywhere"><CollectionRecordName onViewReceipt={onViewReceipt} onOpenRecord={onOpenRecord} record={record} number={pageOffset + index + 1} /></span>
                  </div>
                  <span className="collection-records-pinned-amount" aria-hidden="true">{amount}</span>
                  {record.id === lastViewedRecordId ? <span className="sr-only">Last opened record</span> : null}
                </TableCell>
                {isCompact ? (
                  <TableCell className="py-2">
                    <dl className="collection-records-identifiers">
                      <dt className="text-xs text-muted-foreground">{t("common.collection.records.shortCard")}</dt>
                      <dd>{getCollectionCardNumberLabel(record.cardNumber)}</dd>
                      <dt className="text-xs text-muted-foreground">{t("common.collection.records.shortAccount")}</dt>
                      <dd>{record.accountNumber || "-"}</dd>
                    </dl>
                  </TableCell>
                ) : (
                  <>
                    <TableCell className="py-2 whitespace-nowrap">{getCollectionCardNumberLabel(record.cardNumber)}</TableCell>
                    <TableCell className="py-2 whitespace-nowrap">{record.accountNumber || "-"}</TableCell>
                  </>
                )}
                <TableCell className="collection-records-table-value collection-records-table-amount py-2 font-medium tabular-nums text-right text-foreground">
                  {amount}
                </TableCell>
                <TableCell className="py-2 whitespace-nowrap">{formatIsoDateToDDMMYYYY(record.paymentDate)}</TableCell>
                <TableCell className="py-2 whitespace-nowrap">
                  <CollectionReceiptCountButton record={record} number={pageOffset + index + 1} onViewReceipt={onViewReceipt} />
                </TableCell>
                {!isCompact && (
                  <>
                    <TableCell className="py-2 whitespace-nowrap">{record.icNumber}</TableCell>
                    <TableCell className="py-2 whitespace-nowrap">{record.customerPhone}</TableCell>
                    <TableCell className="py-2 whitespace-nowrap">{record.batch}</TableCell>
                    <TableCell className="py-2 whitespace-nowrap text-right tabular-nums">{formatCollectionOptionalAmount(record.totalDue, missing)}</TableCell>
                    <TableCell className="py-2 whitespace-nowrap text-right tabular-nums">{formatCollectionOptionalAmount(record.billingPrincipalOsp, missing)}</TableCell>
                    <TableCell className="py-2 font-medium">{getCollectionCpStatusLabel(record, t)}</TableCell>
                    <TableCell className="py-2 whitespace-nowrap">{record.agingBucket || "-"}</TableCell>
                    <TableCell className="py-2 whitespace-nowrap">{getCollectionMatchAccuracyLabel(record.sourceMatchAccuracy, missing)}</TableCell>
                  </>
                )}
                <TableCell className="collection-records-table-value py-2">{record.collectionStaffNickname}</TableCell>
                {!isCompact && <TableCell className="max-w-[240px] truncate py-2" title={getCollectionRecordSourceLabel(record)}>
                  {getCollectionRecordSourceLabel(record)}
                </TableCell>}
                {showActionsColumn && <TableCell className={cn("py-2 text-right whitespace-nowrap", hasRowActions && "collection-records-table-actions")}>
                  {canEdit || canDeleteRow(record) ? (
                    <CollectionRecordActions
                      record={record}
                      recordNumber={pageOffset + index + 1}
                      canEdit={canEdit}
                      canDelete={canDeleteRow(record)}
                      onEdit={onEdit}
                      onDelete={onDelete}
                    />
                  ) : null}
                </TableCell>}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
