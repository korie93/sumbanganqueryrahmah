import { CollectionReportFreshnessBadge } from "@/components/collection-report/CollectionReportFreshnessBadge";
import {
  OperationalMetric,
  OperationalSectionCard,
  OperationalSummaryStrip,
} from "@/components/layout/OperationalPage";
import type { CollectionDailyOverviewResponse } from "@/lib/api";
import { formatAmountRM } from "@/pages/collection/utils";

type CollectionDailySummaryCardProps = {
  overview: CollectionDailyOverviewResponse;
};

function clampPercent(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

function getProgressStatus(progress: number | null, remainingTarget: number, elapsedDays: number, variance: number) {
  if (progress === null) return "Tiada sasaran bulanan";
  if (remainingTarget <= 0) return "Sasaran bulanan tercapai";

  const collected = progress.toFixed(1) === "100.0" ? "Hampir 100% dikutip" : `${progress.toFixed(1)}% dikutip`;
  if (elapsedDays === 0) return collected;
  if (variance === 0) return `${collected} · Mengikut sasaran setakat tarikh laporan`;
  const difference = formatAmountRM(Math.abs(variance));
  return variance > 0
    ? `${collected} · ${difference} melebihi sasaran setakat tarikh laporan`
    : `${collected} · ${difference} di bawah sasaran setakat tarikh laporan`;
}

export function CollectionDailySummaryCard({ overview }: CollectionDailySummaryCardProps) {
  const collectedToDate = overview.summary.collectedToDate ?? overview.summary.collectedAmount;
  const remainingTarget = overview.summary.remainingTarget ?? overview.summary.balancedAmount;
  const requiredPerRemainingWorkingDay =
    overview.summary.requiredPerRemainingWorkingDay
    ?? (overview.summary.remainingWorkingDays > 0
      ? remainingTarget / overview.summary.remainingWorkingDays
      : 0);
  const monthlyTargetProgress = overview.summary.monthlyTarget > 0
    ? clampPercent((collectedToDate / overview.summary.monthlyTarget) * 100)
    : null;
  const progressStatus = getProgressStatus(
    monthlyTargetProgress, remainingTarget, overview.summary.elapsedWorkingDays, overview.summary.progressVarianceAmount,
  );
  const primaryMetrics = [
    { label: "Monthly Target", value: formatAmountRM(overview.summary.monthlyTarget) },
    { label: "Collected To Date", value: formatAmountRM(collectedToDate), tone: "success" as const },
    {
      label: "Remaining Target",
      value: formatAmountRM(remainingTarget),
      tone: monthlyTargetProgress === null ? undefined : remainingTarget > 0 ? "warning" as const : "success" as const,
    },
    {
      label: "Required Per Remaining Day",
      value: remainingTarget > 0 && overview.summary.remainingWorkingDays === 0
        ? <span className="block whitespace-normal text-sm font-medium leading-snug">Tiada hari bekerja berbaki</span>
        : formatAmountRM(requiredPerRemainingWorkingDay),
    },
  ];
  const supportingMetrics = [
    { label: "Base Daily Target", value: formatAmountRM(overview.summary.dailyTarget) },
    { label: "Expected Progress", value: formatAmountRM(overview.summary.expectedProgressAmount) },
    {
      label: "Progress Variance",
      value: formatAmountRM(overview.summary.progressVarianceAmount),
      tone: monthlyTargetProgress === null ? undefined : overview.summary.progressVarianceAmount >= 0 ? "success" as const : "danger" as const,
    },
    { label: "Working Days", value: overview.summary.workingDays },
    { label: "Elapsed Working Days", value: overview.summary.elapsedWorkingDays },
    { label: "Remaining Working Days", value: overview.summary.remainingWorkingDays },
    { label: "Completed Days", value: overview.summary.completedDays, tone: "success" as const },
    { label: "Incomplete Days", value: overview.summary.incompleteDays, tone: "warning" as const },
    { label: "No Collection Days", value: overview.summary.noCollectionDays, tone: "danger" as const },
  ];

  return (
    <OperationalSectionCard
      title="Daily Performance Summary"
      description={overview.freshness?.status !== "fresh" ? overview.freshness?.message : undefined}
      badge={<CollectionReportFreshnessBadge freshness={overview.freshness} />}
      className="collection-daily-summary-card"
      headerClassName="collection-daily-summary-heading"
      contentClassName="collection-daily-summary-content space-y-2"
    >
      <OperationalSummaryStrip
        className="collection-daily-summary-metrics"
      >
        {primaryMetrics.map((metric) => (
          <OperationalMetric
            key={metric.label}
            label={metric.label}
            value={metric.value}
            tone={metric.tone}
          />
        ))}
      </OperationalSummaryStrip>

      <section className="collection-daily-progress-panel" aria-label="Monthly target progress">
        <p className="collection-daily-progress-status text-xs text-muted-foreground">{progressStatus}</p>
        {monthlyTargetProgress !== null && (
          <progress
            className="collection-daily-progress"
            max={100}
            value={monthlyTargetProgress}
            aria-label="Monthly target progress"
          />
        )}
        <div className="collection-daily-progress-facts md:col-end-[-1]">
          <span>Elapsed {overview.summary.elapsedWorkingDays}/{overview.summary.workingDays} working days</span>
        </div>
      </section>

      <details className="collection-daily-supporting-panel collection-daily-disclosure">
        <summary>Supporting Indicators</summary>
        <div className="space-y-3 pb-3">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Use these figures to judge pacing, progress variance, and working-day balance without crowding the top summary.
          </p>
          <OperationalSummaryStrip className="collection-daily-summary-metrics">
            {supportingMetrics.map((metric) => (
              <OperationalMetric
                key={metric.label}
                label={metric.label}
                value={metric.value}
                tone={metric.tone}
              />
            ))}
          </OperationalSummaryStrip>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Remaining target is capped to monthly target minus collected amount. Daily requirement is recalculated
            from remaining target divided by remaining working days.
          </p>
        </div>
      </details>
    </OperationalSectionCard>
  );
}
