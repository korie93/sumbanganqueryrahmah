import { useContext, type Ref } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { TableHead } from "@/components/ui/table";
import { CollectionRecordsTranslation } from "./collection-records-translation";
import type { CollectionRecordFilters } from "./types";

export type CollectionHeadingField = "amount" | "paymentDate";
export type CollectionTableSort = Pick<CollectionRecordFilters, "sortBy" | "sortDirection"> & {
  onChange: (field: CollectionHeadingField, direction: "asc" | "desc") => void;
};

export function CollectionSortHeading({ field, sort, className, cellRef }: {
  field: CollectionHeadingField;
  sort?: CollectionTableSort | undefined;
  className: string;
  cellRef?: Ref<HTMLTableCellElement>;
}) {
  const t = useContext(CollectionRecordsTranslation);
  const label = t(field === "amount" ? "common.collection.records.amount" : "common.collection.receipts.paymentDate");
  const active = sort && (sort.sortBy ?? "paymentDate") === field;
  const ascending = sort?.sortDirection === "asc";
  const Icon = active ? (ascending ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <TableHead ref={cellRef} className={className} aria-sort={active ? (ascending ? "ascending" : "descending") : undefined}>
      {sort ? (
        <button type="button"
          className="collection-records-sort-trigger inline-flex min-h-7 max-w-full cursor-pointer items-center gap-1 rounded-sm text-inherit hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => sort.onChange(field, active && !ascending ? "asc" : "desc")}>
          <span>{label}</span><Icon aria-hidden="true" className="h-3 w-3 shrink-0" />
        </button>
      ) : label}
    </TableHead>
  );
}
