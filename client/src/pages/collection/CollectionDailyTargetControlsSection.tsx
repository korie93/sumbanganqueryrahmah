import { Suspense, lazy } from "react";
import {
  targetEditorActions,
  targetEditorGrid,
  type CollectionDailyTargetControlsSectionProps,
} from "@/pages/collection/collection-daily-filters-card-shared";

const CollectionDailyTargetControls = lazy(() =>
  import("@/pages/collection/CollectionDailyTargetControls").then((module) => ({
    default: module.CollectionDailyTargetControls,
  })),
);

export function CollectionDailyTargetControlsSection({
  monthlyTargetInput,
  onMonthlyTargetInputChange,
  canEditTarget,
  canEditCalendar,
  savingTarget,
  onSaveTarget,
  savingCalendar,
  onSaveCalendar,
  calendarDays,
  dirtyCalendarDaysCount,
  loadingOverview,
}: CollectionDailyTargetControlsSectionProps) {
  const fallback = (
    <div
      role="status"
      aria-label="Loading target controls"
      className={targetEditorGrid}
    >
      <div className="grid min-w-0 gap-1.5">
        <div className="h-4 w-32 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="h-11 animate-pulse rounded-md bg-muted motion-reduce:animate-none md:h-9" />
      </div>
      <div className={targetEditorActions} aria-hidden="true">
        <div className="collection-daily-target-placeholder h-11 animate-pulse rounded-md bg-muted motion-reduce:animate-none md:h-9" />
        <div className="collection-daily-calendar-placeholder h-11 animate-pulse rounded-md bg-muted motion-reduce:animate-none md:h-9" />
      </div>
      <div aria-hidden="true" className="h-4 w-full max-w-96 animate-pulse rounded bg-muted motion-reduce:animate-none md:col-span-2" />
    </div>
  );

  return (
    <details className="collection-daily-disclosure">
      <summary>
        Target and calendar management
        {dirtyCalendarDaysCount > 0 ? ` · ${dirtyCalendarDaysCount} unsaved day(s)` : ""}
      </summary>
      <Suspense fallback={fallback}>
        <CollectionDailyTargetControls
          monthlyTargetInput={monthlyTargetInput}
          onMonthlyTargetInputChange={onMonthlyTargetInputChange}
          canEditTarget={canEditTarget}
          canEditCalendar={canEditCalendar}
          savingTarget={savingTarget}
          onSaveTarget={onSaveTarget}
          savingCalendar={savingCalendar}
          onSaveCalendar={onSaveCalendar}
          calendarDays={calendarDays}
          dirtyCalendarDaysCount={dirtyCalendarDaysCount}
          loadingOverview={loadingOverview}
        />
      </Suspense>
    </details>
  );
}
