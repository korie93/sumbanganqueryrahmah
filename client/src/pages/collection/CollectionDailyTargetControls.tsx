import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { targetEditorActions, targetEditorGrid } from "@/pages/collection/collection-daily-filters-card-shared";
import type { EditableCalendarDay } from "@/pages/collection/CollectionDailyShared";

const actionClass = "min-w-0 max-w-full gap-1.5 whitespace-normal px-2.5 py-1.5 text-center sm:min-h-11 md:min-h-9";

export type CollectionDailyTargetControlsProps = {
  monthlyTargetInput: string;
  onMonthlyTargetInputChange: (value: string) => void;
  canEditTarget: boolean;
  canEditCalendar: boolean;
  savingTarget: boolean;
  onSaveTarget: () => void;
  savingCalendar: boolean;
  onSaveCalendar: () => void;
  calendarDays: EditableCalendarDay[];
  dirtyCalendarDaysCount: number;
  loadingOverview?: boolean;
};

export function CollectionDailyTargetControls({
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
  loadingOverview = false,
}: CollectionDailyTargetControlsProps) {
  const busy = savingTarget || savingCalendar || loadingOverview;
  const canSaveCalendarChanges =
    canEditCalendar && calendarDays.length > 0 && dirtyCalendarDaysCount > 0;
  const calendarSaveHelpText = !canEditCalendar
    ? "Superuser mesti pilih tepat satu staff nickname untuk simpan status Working, Holiday/Leave atau OFF."
    : dirtyCalendarDaysCount > 0
      ? `${dirtyCalendarDaysCount} changed day${dirtyCalendarDaysCount === 1 ? "" : "s"} ready to save. Hanya tarikh yang diubah untuk nickname dipilih akan disimpan.`
      : "Klik Edit status pada tarikh pilihan. Butang save akan aktif selepas ada perubahan.";

  return (
    <div className={targetEditorGrid}>
      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor="collection-daily-monthly-target">Monthly Target (RM)</Label>
        <Input
          id="collection-daily-monthly-target"
          name="collectionDailyMonthlyTarget"
          type="text"
          inputMode="decimal"
          placeholder="0.00"
          autoComplete="off"
          value={monthlyTargetInput}
          onChange={(event) => onMonthlyTargetInputChange(event.target.value)}
          disabled={!canEditTarget || busy}
          aria-describedby={!canEditTarget ? "collection-daily-target-scope-help" : undefined}
          className="h-11 tabular-nums sm:h-11 sm:min-h-11 md:h-9 md:min-h-9"
        />
      </div>
      <div className={targetEditorActions} data-floating-ai-avoid="true">
        <Button
          type="button"
          className={actionClass}
          onClick={onSaveTarget}
          disabled={busy || !canEditTarget || dirtyCalendarDaysCount > 0}
          aria-describedby={dirtyCalendarDaysCount > 0 ? "collection-daily-calendar-save-help" : undefined}
        >
          {savingTarget ? (
            <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          ) : (
            <Save aria-hidden="true" />
          )}
          Save Target
        </Button>
        <Button
          type="button"
          variant="outline"
          className={actionClass}
          onClick={onSaveCalendar}
          disabled={busy || !canSaveCalendarChanges}
        >
          {savingCalendar ? (
            <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          ) : (
            <Save aria-hidden="true" />
          )}
          Save Changed Days
        </Button>
      </div>
      {!canEditTarget ? (
        <p id="collection-daily-target-scope-help" className="text-xs text-muted-foreground md:col-span-2">
          Select exactly one staff nickname to edit monthly target.
        </p>
      ) : null}
      <p
        id="collection-daily-calendar-save-help"
        className="text-xs text-muted-foreground md:col-span-2"
        aria-live="polite"
        aria-atomic="true"
      >
        {calendarSaveHelpText}
        {canEditTarget && dirtyCalendarDaysCount > 0
          ? " Save Changed Days dahulu, atau klik Refresh dan sahkan pembatalan perubahan sebelum Save Target."
          : null}
      </p>
    </div>
  );
}
