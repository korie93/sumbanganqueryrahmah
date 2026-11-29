import type { ReactNode } from "react";
import { Eye } from "lucide-react";
import { useAuthLocale } from "@/components/auth/useAuthLocale";
import { Button } from "@/components/ui/button";
import { GeneralSearchCollectionStatus } from "@/pages/general-search/GeneralSearchCollectionStatus";
import { buildGeneralSearchRowAriaLabel } from "@/pages/general-search/general-search-row-aria";
import type { SearchResultRow } from "@/pages/general-search/types";
import {
  getGeneralSearchPopulatedHeaders,
} from "@/pages/general-search/general-search-results-utils";
import { getCellDisplayText, getPriorityRank } from "@/pages/general-search/utils";

interface GeneralSearchMobileResultsListProps {
  canSeeSourceFile: boolean;
  headers: string[];
  onRecordSelect: (record: SearchResultRow) => void;
  rangeStart: number;
  renderCellValue: (safeText: string) => ReactNode;
  results: SearchResultRow[];
}

export function GeneralSearchMobileResultsList({
  canSeeSourceFile,
  headers,
  onRecordSelect,
  rangeStart,
  renderCellValue,
  results,
}: GeneralSearchMobileResultsListProps) {
  const { t } = useAuthLocale();
  const latestSourceLabel = t("common.search.latestCollectionSource");
  return (
    <div className="space-y-3">
      {results.map((row, rowIndex) => {
        const resultNumber = rangeStart + rowIndex;
        const latestSource = row._isLatestCollectionSource === true;
        const populatedHeaders = getGeneralSearchPopulatedHeaders(headers, row);
        const headlineHeader = populatedHeaders[0];
        const subheadlineHeader = populatedHeaders[1];
        const visibleDetailHeaders = populatedHeaders.slice(2, 5);
        const overflowHeaders = populatedHeaders.slice(5);
        const headlineValue = headlineHeader ? getCellDisplayText(row?.[headlineHeader]) : "-";
        const subheadlineValue = subheadlineHeader ? getCellDisplayText(row?.[subheadlineHeader]) : "";

        return (
          <article
            key={`mobile-result-${resultNumber}`}
            data-latest-collection-source={latestSource || undefined}
            aria-label={buildGeneralSearchRowAriaLabel({
              headers,
              importLabel: latestSource ? latestSourceLabel : undefined,
              resultNumber,
              row,
            })}
            className="rounded-md border border-border bg-card p-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="flex flex-wrap items-baseline gap-x-2 text-xs font-medium text-muted-foreground">
                  Result {resultNumber}
                  {latestSource && <span className="general-search-source-label">{latestSourceLabel}</span>}
                </p>
                <div className="break-words text-base font-semibold text-foreground">
                  {renderCellValue(headlineValue)}
                </div>
                {subheadlineHeader && subheadlineValue && subheadlineValue !== "-" ? (
                  <p className="break-words text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">{subheadlineHeader}:</span>{" "}
                    {renderCellValue(subheadlineValue)}
                  </p>
                ) : null}
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => onRecordSelect(row)}
                className="h-11 shrink-0 px-3"
                data-testid={`button-view-${rowIndex}`}
              >
                <Eye className="mr-2 h-4 w-4" />
                View
              </Button>
            </div>

            <GeneralSearchCollectionStatus
              canSeeSourceFile={canSeeSourceFile}
              className="mt-3 border-t border-border/60 pt-3"
              row={row}
            />

            {visibleDetailHeaders.length > 0 ? (
              <dl className="mt-3 space-y-2">
                {visibleDetailHeaders.map((header) => {
                  const safeText = getCellDisplayText(row?.[header]);
                  return (
                    <div
                      key={`${resultNumber}-${header}`}
                      className="border-b border-border/60 pb-2 last:border-0 last:pb-0"
                    >
                      <dt className="text-xs font-medium text-muted-foreground">
                        {header}
                      </dt>
                      <dd
                        className={`mt-1 break-words text-sm text-foreground ${
                          getPriorityRank(header) <= 2 ? "font-semibold" : ""
                        }`}
                      >
                        {renderCellValue(safeText)}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            ) : null}

            {overflowHeaders.length > 0 ? (
              <details className="mt-3 rounded-md border border-border bg-background">
                <summary className="flex min-h-11 cursor-pointer list-none items-center px-3 py-2 text-sm font-medium text-primary">
                  Show {overflowHeaders.length} more field{overflowHeaders.length === 1 ? "" : "s"}
                </summary>
                <dl className="space-y-2 border-t border-border/50 px-3 py-3">
                  {overflowHeaders.map((header) => {
                    const safeText = getCellDisplayText(row?.[header]);
                    return (
                      <div
                        key={`${resultNumber}-${header}-extra`}
                        className="border-b border-border/60 pb-2 last:border-0 last:pb-0"
                      >
                        <dt className="text-xs font-medium text-muted-foreground">
                          {header}
                        </dt>
                        <dd className="mt-1 break-words text-sm text-foreground">
                          {renderCellValue(safeText)}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </details>
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
