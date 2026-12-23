import { getNextMillis, type Queue, type RepeatOptions } from "bullmq";
import { CronExpressionParser, type CronExpressionOptions } from "cron-parser";
import type { BackgroundQueueConfig } from "./config";

// BullMQ 5 imports this type from cron-parser 4. Keep its date and timezone
// options typed until existing repeatable jobs can be migrated to BullMQ 6.
declare module "cron-parser" {
  export type ParserOptions = Pick<CronExpressionOptions, "currentDate" | "startDate" | "endDate" | "tz"> & {
    utc?: boolean;
  };
}

export function getNextQueueRun(millis: number, options: RepeatOptions): number | undefined {
  // Fixed intervals (including cleanup) never call BullMQ 5's legacy cron API.
  if (options.every) return getNextMillis(millis, options);
  if (!options.pattern) throw new Error("A repeat interval or cron pattern is required");

  const interval = CronExpressionParser.parse(options.pattern, {
    ...options,
    currentDate: millis,
    ...(options.utc ? { tz: "UTC" } : {}),
  });
  if (options.immediately) return Date.now();
  return interval.hasNext() ? interval.next().getTime() : undefined;
}

export const ORPHANED_UPLOAD_CLEANUP_JOB_NAME = "orphaned-uploads";

type CleanupQueueLike = Pick<Queue, "add">;

export async function registerCleanupRepeatableJob(
  cleanupQueue: CleanupQueueLike,
  config: Pick<
    BackgroundQueueConfig,
    "cleanupRepeatMs" | "removeOnComplete" | "removeOnFail"
  >,
): Promise<void> {
  await cleanupQueue.add(
    ORPHANED_UPLOAD_CLEANUP_JOB_NAME,
    {},
    {
      jobId: ORPHANED_UPLOAD_CLEANUP_JOB_NAME,
      removeOnComplete: config.removeOnComplete,
      removeOnFail: config.removeOnFail,
      repeat: {
        every: config.cleanupRepeatMs,
      },
    },
  );
}

