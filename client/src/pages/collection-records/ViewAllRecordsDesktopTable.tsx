import { useContext } from "react";
import { CollectionRecordsTranslation } from "./collection-records-translation";
import { CollectionRecordName } from "./CollectionRecordName";
import { CollectionAmountHeading } from "./CollectionAmountHeading";
import { CollectionSortHeading } from "./CollectionSortHeading";
import { CollectionReceiptCountButton } from "./CollectionReceiptCountButton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatIsoDateToDDMMYYYY } from "@/lib/date-format";
import { buildCollectionRecordRowAriaLabel } from "@/pages/collection-records/collection-record-row-aria";
import { getCollectionRecordSourceLabel } from "@/pages/collection-records/collection-source-label";
import type { ViewAllRecordsDialogProps } from "@/pages/collection-records/ViewAllRecordsDialog";
import {
  formatCollectionOptionalAmount,
  getCollectionCpStatusLabel,
  getCollectionMatchAccuracyLabel,
} from "@/pages/collection-records/collection-coverage";
import { getCollectionCardNumberLabel } from "@/pages/collection-records/utils";
import "./CollectionRecordsDesktopTable.css";

type ViewAllRecordsDesktopTableProps = Pick<
  ViewAllRecordsDialogProps,
  | "loading"
  | "sort"
  | "viewAllRecords"
  | "page"
  | "pageSize"
  | "onOpenRecord"
  | "onViewReceipt"
>;

export function ViewAllRecordsDesktopTable({
  sort,
  loading,
  viewAllRecords,
  page,
  pageSize,
  onOpenRecord,
  onViewReceipt,
}: ViewAllRecordsDesktopTableProps) {
  const t = useContext(CollectionRecordsTranslation);
  const missing = t("common.collection.records.missing");
  return (
    <Table
      className="min-w-[1960px] text-sm"
      containerProps={{
        role: "region",
        "aria-label": "All collection records, scroll to view more columns and rows",
        className: "collection-records-table-scroll collection-records-table-scroll--all",
      }}
    >
      <TableHeader>
        <TableRow>
          <TableHead className="collection-records-table-number sticky top-0 border-b border-border/70 bg-background">No.</TableHead>
          <TableHead className="collection-records-table-identity sticky top-0 border-b border-border/70 bg-background">{t("common.collection.records.customerName")}</TableHead>
          <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.records.cardNumber")}</TableHead>
          <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.records.accountNumber")}</TableHead>
          <CollectionAmountHeading sort={sort} className="collection-records-table-value sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur text-right" />
          <CollectionSortHeading field="paymentDate" sort={sort} className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur" />
          <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.records.receipt")}</TableHead>
          <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.records.icNumber")}</TableHead>
          <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.records.customerPhone")}</TableHead>
          <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.records.batch")}</TableHead>
          <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.breakdown.due")}</TableHead>
          <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.records.billingPrincipal")}</TableHead>
          <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.records.cpStatus")}</TableHead>
          <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.records.aging")}</TableHead>
          <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.records.match")}</TableHead>
          <TableHead className="collection-records-table-value sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.records.staffNickname")}</TableHead>
          <TableHead className="sticky top-0 z-[var(--z-sticky-header)] border-b border-border/70 bg-background/95 sqr-backdrop-blur">{t("common.collection.records.sourceFile")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {loading ? (
          <TableRow>
            <TableCell colSpan={17} className="py-6 text-center text-muted-foreground">
              Loading full records...
            </TableCell>
          </TableRow>
        ) : viewAllRecords.length === 0 ? (
          <TableRow>
            <TableCell colSpan={17} className="py-6 text-center text-muted-foreground">
              Tiada rekod dalam julat tarikh yang dipilih.
            </TableCell>
          </TableRow>
        ) : (
          viewAllRecords.map((record, index) => {
            const number = (page - 1) * pageSize + index + 1;
            const amount = formatCollectionOptionalAmount(record.amount, missing);
            return (
              <TableRow
                key={`view-all-${record.id}`}
                aria-label={buildCollectionRecordRowAriaLabel({
                  formattedAmount: amount,
                  formattedPaymentDate: formatIsoDateToDDMMYYYY(record.paymentDate),
                  record,
                  recordNumber: number,
                })}
              >
                <TableCell className="collection-records-table-number py-2 text-muted-foreground">{number}</TableCell>
                <TableCell className="collection-records-table-identity py-2 font-medium">
                  <CollectionRecordName onViewReceipt={onViewReceipt} onOpenRecord={onOpenRecord} record={record} number={number} />
                  <span className="collection-records-pinned-amount" aria-hidden="true">{amount}</span>
                </TableCell>
                <TableCell className="py-2">{getCollectionCardNumberLabel(record.cardNumber)}</TableCell>
                <TableCell className="py-2">{record.accountNumber || "-"}</TableCell>
                <TableCell className="collection-records-table-value collection-records-table-amount py-2 text-right font-semibold text-emerald-700 dark:text-emerald-300">{amount}</TableCell>
                <TableCell className="py-2">{formatIsoDateToDDMMYYYY(record.paymentDate)}</TableCell>
                <TableCell className="py-2">
                  <CollectionReceiptCountButton record={record} number={number} onViewReceipt={onViewReceipt} />
                </TableCell>
                <TableCell className="py-2">{record.icNumber}</TableCell>
                <TableCell className="py-2">{record.customerPhone}</TableCell>
                <TableCell className="py-2">{record.batch}</TableCell>
                <TableCell className="py-2">{formatCollectionOptionalAmount(record.totalDue, missing)}</TableCell>
                <TableCell className="py-2">{formatCollectionOptionalAmount(record.billingPrincipalOsp, missing)}</TableCell>
                <TableCell className="py-2 font-medium">{getCollectionCpStatusLabel(record, t)}</TableCell>
                <TableCell className="py-2">{record.agingBucket || "-"}</TableCell>
                <TableCell className="py-2">{getCollectionMatchAccuracyLabel(record.sourceMatchAccuracy, missing)}</TableCell>
                <TableCell className="collection-records-table-value py-2">{record.collectionStaffNickname}</TableCell>
                <TableCell className="max-w-[220px] truncate py-2" title={getCollectionRecordSourceLabel(record)}>
                  {getCollectionRecordSourceLabel(record)}
                </TableCell>
              </TableRow>
            );
          })
        )}
      </TableBody>
    </Table>
  );
}
