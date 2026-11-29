import { CollectionRecordsTranslation } from "./collection-records-translation";
import { createContext, useContext, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CollectionRecord } from "@/lib/api";
import type { ViewCollectionReceipt } from "./types";
import { formatIsoDateToDDMMYYYY } from "@/lib/date-format";
import { formatCollectionOptionalAmount, getCollectionCpStatusLabel, getCollectionMatchAccuracyLabel } from "./collection-coverage";
import { getCollectionRecordSourceLabel } from "./collection-source-label";
import { getCollectionCardNumberLabel } from "./utils";
import { CollectionReceiptBreakdownPanel } from "./CollectionReceiptBreakdownPanel";

export const OpenCollectionRecord = createContext<((record: CollectionRecord) => void) | null>(null);

function DetailGroup({ title, fields, children }: {
  title: string;
  fields: [label: string, value: string, treatment?: "wide" | "primary"][];
  children?: ReactNode;
}) {
  const t = useContext(CollectionRecordsTranslation);
  return (
    <section className="min-w-0 border-t border-border pt-3">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
        {fields.map(([label, value, treatment]) => (
          <div key={label} className={cn("min-w-0", treatment === "wide" && "col-span-2 sm:col-span-1")}>
            <dt className="text-xs leading-4 text-muted-foreground">{label}</dt>
            <dd className={cn("mt-0.5 whitespace-normal wrap-anywhere text-sm leading-5 tabular-nums", treatment === "primary" && "font-semibold")}>{value?.trim() || t("common.collection.records.missing")}</dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}

export function CollectionRecordName({ record, number, onOpenRecord, onViewReceipt }: {
  record: CollectionRecord;
  number: number;
  onViewReceipt: ViewCollectionReceipt;
  onOpenRecord?: ((record: CollectionRecord) => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const browse = useContext(OpenCollectionRecord);
  const t = useContext(CollectionRecordsTranslation);
  const name = record.customerName?.trim() || t("common.collection.details.record", { identifier: `#${number}` });
  const button = (
    <button type="button" data-record-trigger={record.id} aria-haspopup="dialog"
      onClick={browse ? () => browse(record) : undefined}
      className="min-h-8 max-w-full cursor-pointer rounded-sm text-left font-medium whitespace-normal wrap-anywhere text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
      {name}
    </button>
  );
  if (browse) return button;
  return (
    <Dialog open={open} onOpenChange={(nextOpen) => {
      setOpen(nextOpen);
      if (nextOpen) onOpenRecord?.(record);
    }}>
      <DialogTrigger asChild>{button}</DialogTrigger>
      {open && <CollectionRecordDetailsContent record={record} number={number} onViewReceipt={onViewReceipt} />}
    </Dialog>
  );
}

export function CollectionRecordDetailsContent({ record, number, onViewReceipt, navigation, onCloseAutoFocus }: {
  record: CollectionRecord;
  number?: number;
  navigation?: ReactNode;
  onCloseAutoFocus?: (event: Event) => void;
  onViewReceipt: ViewCollectionReceipt;
}) {
  const t = useContext(CollectionRecordsTranslation);
  const missing = t("common.collection.records.missing");
  const identifier = number === undefined ? record.id : `#${number}`;
  const name = record.customerName?.trim() || t("common.collection.details.record", { identifier });
  const receiptCount = record.receipts?.length ?? 0;
  return (
        <DialogContent closeButtonLabel={t("common.collection.details.close")} onCloseAutoFocus={onCloseAutoFocus} className="flex max-w-xl flex-col gap-0 overflow-hidden p-0 text-left aria-hidden:opacity-25 sm:p-0 motion-reduce:animate-none [&>button]:grid [&>button]:place-items-center [&>button]:size-8 max-md:[&>button]:size-[44px] max-md:[&>button]:top-1.5 max-md:[&>button]:right-2">
          <div className="min-w-0 shrink-0 px-4 pt-4 pr-16 sm:px-6 sm:pt-5 sm:pr-16">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <DialogTitle aria-live="polite" aria-atomic="true" className="min-w-0 max-h-20 flex-[1_1_10rem] overflow-y-auto wrap-anywhere text-lg leading-6">{name}</DialogTitle>
              {navigation}
            </div>
            <DialogDescription className="sr-only">{t("common.collection.details.description", { identifier })}</DialogDescription>
          </div>
          <div key={record.id} className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-4 pt-3 pb-4 sm:px-6 sm:pb-5">
            <DetailGroup title={t("common.collection.details.payment")} fields={[
              [t("common.collection.records.cardNumber"), getCollectionCardNumberLabel(record.cardNumber, missing), "wide"],
              [t("common.collection.records.accountNumber"), record.accountNumber, "wide"],
              [t("common.collection.details.paid"), formatCollectionOptionalAmount(record.amount, missing), "primary"],
              [t("common.collection.receipts.paymentDate"), formatIsoDateToDDMMYYYY(record.paymentDate, missing)],
            ]}>
              {receiptCount > 0 ? (
                <Button type="button" className="mt-2.5" variant="outline" size="sm" onClick={event => onViewReceipt(record, event.currentTarget)}>
                  {t(receiptCount === 1 ? "common.collection.details.viewOne" : "common.collection.details.viewMany", { count: receiptCount })}
                </Button>
              ) : (
                <p className="mt-2.5 text-sm text-muted-foreground">{t("common.collection.details.noReceipts")}</p>
              )}
            </DetailGroup>
            {receiptCount > 0 && <CollectionReceiptBreakdownPanel key={record.id} record={record} onViewReceipt={onViewReceipt} />}
            <DetailGroup title={t("common.collection.details.other")} fields={[
              [number === undefined ? t("common.collection.details.recordId") : "No.", String(number ?? record.id)],
              [t("common.collection.records.batch"), record.batch],
              [t("common.collection.records.icNumber"), record.icNumber],
              [t("common.collection.records.customerPhone"), record.customerPhone],
              [t("common.collection.breakdown.due"), formatCollectionOptionalAmount(record.totalDue, missing)],
              [t("common.collection.records.billingPrincipal"), formatCollectionOptionalAmount(record.billingPrincipalOsp, missing)],
            ]} />
            <DetailGroup title={t("common.collection.details.matchSource")} fields={[
              [t("common.collection.records.cpStatus"), getCollectionCpStatusLabel(record, t)],
              [t("common.collection.records.aging"), record.agingBucket || missing],
              [t("common.collection.records.match"), getCollectionMatchAccuracyLabel(record.sourceMatchAccuracy, missing)],
              [t("common.collection.records.staffNickname"), record.collectionStaffNickname],
              [t("common.collection.records.sourceFile"), getCollectionRecordSourceLabel(record, t("common.collection.details.noSource")), "wide"],
            ]} />
          </div>
        </DialogContent>
  );
}
