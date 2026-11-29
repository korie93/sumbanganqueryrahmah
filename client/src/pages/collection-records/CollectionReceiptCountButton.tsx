import { useContext } from "react";
import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CollectionRecord } from "@/lib/api";
import { CollectionRecordsTranslation } from "./collection-records-translation";
import type { ViewCollectionReceipt } from "./types";

export function CollectionReceiptCountButton({ record, number, onViewReceipt }: {
  record: CollectionRecord;
  number: number;
  onViewReceipt: ViewCollectionReceipt;
}) {
  const t = useContext(CollectionRecordsTranslation);
  const count = record.receipts?.length ?? 0;
  if (!count) return <span className="text-muted-foreground">-</span>;
  const receipts = t(count === 1 ? "common.collection.records.oneReceipt" : "common.collection.records.manyReceipts", { count });
  const customer = record.customerName?.trim() || t("common.collection.records.row", { number });
  return (
    <Button type="button" variant="outline" size="sm" className="h-9 gap-1 whitespace-nowrap rounded-md px-2 text-foreground"
      aria-label={t("common.collection.records.viewCustomerReceipts", { receipts, customer })}
      onClick={(event) => onViewReceipt(record, event.currentTarget)}>
      <Eye aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      {receipts}
    </Button>
  );
}
