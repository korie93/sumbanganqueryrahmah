import type { CollectionRecord } from "@/lib/api";
import { translate } from "@/lib/i18n";
import { formatAmountRM } from "@/pages/collection/utils";

export function getCollectionCpStatusLabel(
  record: Pick<CollectionRecord, "cpStatus"> & Partial<Pick<CollectionRecord, "effectiveSettlementSource" | "manualSettlement" | "duplicateReceiptFlag">>,
  t?: typeof translate,
) {
  // Exports without a UI translator use the established English status vocabulary.
  const label = t ?? ((key: Parameters<typeof translate>[0]) => translate(key, undefined, "en"));
  const status = record.cpStatus === "abort_cp" ? "Abort CP" : record.cpStatus === "cp" ? "CP" : label("common.collection.records.unverified");
  const base = record.duplicateReceiptFlag && t ? `${status} · ${t("common.collection.records.reviewDuplicateReceipt")}` : status;
  const manual = record.manualSettlement;
  if (!manual) return base;
  if (manual.status === "REVOKED") return `${base} · ${label("common.collection.records.manualRevoked")}`;
  if (manual.validity === "EFFECTIVE" && record.effectiveSettlementSource === "MANUAL_VERIFIED") {
    return `${base} · ${label("common.collection.records.manualVerified")} · POOL ${formatAmountRM(manual.poolAmount)}`;
  }
  return `${base} · ${label(manual.validity === "SUPERSEDED_BY_AUTOMATIC" ? "common.collection.records.poolSuperseded" : "common.collection.records.poolNeedsReview")}`;
}

export function formatCollectionOptionalAmount(value: string | number | null | undefined, missing = "-") {
  return value === null || value === undefined || String(value).trim() === "" ? missing : formatAmountRM(value);
}

export function formatCollectionMaskedCard(last4: string | null | undefined) {
  const normalized = String(last4 || "").trim().slice(-4);
  return normalized ? `**** ${normalized}` : "-";
}

export function getCollectionMatchAccuracyLabel(
  value: number | null | undefined,
  missing = "-",
) {
  return typeof value === "number" && Number.isFinite(value) ? `${value}%` : missing;
}
