import type { CollectionRecord } from "@/lib/api";

export function getCollectionRecordSourceLabel(record: CollectionRecord, missing = "Source not recorded"): string {
  return String(record.sourceImportName || record.sourceFilename || "").trim()
    || missing;
}
