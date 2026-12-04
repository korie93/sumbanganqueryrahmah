import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { CollectionDailyPeriodFieldsProps } from "./collection-daily-filters-card-shared";

const monthFormatter = new Intl.DateTimeFormat("ms-MY", { month: "long", timeZone: "UTC" });
const shortMonthFormatter = new Intl.DateTimeFormat("ms-MY", { month: "short", timeZone: "UTC" });
const monthNames = Array.from({ length: 12 }, (_, index) => monthFormatter.format(Date.UTC(2000, index, 1)));

type PeriodPickerProps = Pick<CollectionDailyPeriodFieldsProps, "period" | "minYear" | "maxYear" | "onPeriodChange"> & {
  disabled: boolean;
  describedBy: string | undefined;
};

export function CollectionDailyPeriodPicker({ period, minYear, maxYear, onPeriodChange, disabled, describedBy }: PeriodPickerProps) {
  const [open, setOpen] = useState(false);
  const label = `${monthNames[period.month - 1]} ${period.year}`;
  const shortLabel = `${shortMonthFormatter.format(Date.UTC(period.year, period.month - 1, 1))} ${period.year}`;

  return (
    <Popover open={open} onOpenChange={(nextOpen) => setOpen(nextOpen && !disabled)}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="collection-daily-period-picker"
          aria-label={`Pilih bulan dan tahun: ${label}`}
          aria-disabled={disabled}
          aria-describedby={describedBy}
          data-testid="collection-daily-period-picker"
        >
          <span className="collection-daily-period-full">{label}</span>
          <span className="collection-daily-period-short">{shortLabel}</span>
          <ChevronDown aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      {open ? (
        <PopoverContent
          aria-label="Pilih bulan dan tahun"
          align="center"
          collisionPadding={12}
          className="w-64 max-w-[calc(100vw-1.5rem)] p-3"
        >
          <form
            className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (disabled) return;
              const fields = new FormData(event.currentTarget);
              setOpen(false);
              onPeriodChange({ year: Number(fields.get("year")), month: Number(fields.get("month")) });
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="collection-daily-pick-month">Bulan</Label>
              <select id="collection-daily-pick-month" name="month" className="collection-daily-period-select" defaultValue={period.month}>
                {monthNames.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="collection-daily-pick-year">Tahun</Label>
              <select id="collection-daily-pick-year" name="year" className="collection-daily-period-select" defaultValue={period.year}>
                {Array.from({ length: maxYear - minYear + 1 }, (_, index) => {
                  const year = minYear + index;
                  return <option key={year} value={year}>{year}</option>;
                })}
              </select>
            </div>
            <Button type="submit" className="col-span-full" disabled={disabled}>Gunakan</Button>
          </form>
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
