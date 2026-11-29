import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useToast } from "@/hooks/use-toast";
import {
  getCollectionRecords,
  type CollectionRecord,
} from "@/lib/api";
import type { CollectionRecordFilters } from "@/pages/collection-records/types";
import { getCollectionRecordCriteria } from "./collection-record-filters";
import type { CollectionTableSort } from "./CollectionSortHeading";
import {
  COLLECTION_DATA_CHANGED_EVENT,
  parseApiError,
} from "@/pages/collection/utils";
import { parseCollectionAmountMyrNumber } from "@shared/collection-amount-types";
import {
  buildCollectionRecordsCacheKey,
  createCollectionRecordsCache,
} from "@/pages/collection-records/records-query-cache";

function isAbortError(error: unknown) {
  return error instanceof DOMException
    ? error.name === "AbortError"
    : error instanceof Error && error.name === "AbortError";
}

function getCachedRecordTotalAmount(records: CollectionRecord[]) {
  return records.reduce((total, record) => {
    return total + parseCollectionAmountMyrNumber(record.amount);
  }, 0);
}

type UseCollectionViewAllRecordsArgs = {
  buildCurrentFilters: (
    searchValue?: string,
    limit?: number,
    offset?: number,
  ) => CollectionRecordFilters;
  searchInput: string;
};

export function buildCollectionViewAllRequestFilters(
  snapshot: CollectionRecordFilters,
  page: number,
  pageSize: number,
): CollectionRecordFilters {
  return {
    ...getCollectionRecordCriteria(snapshot),
    page,
    pageSize,
  };
}

export function useCollectionViewAllRecords({
  buildCurrentFilters,
  searchInput,
}: UseCollectionViewAllRecordsArgs) {
  const { toast } = useToast();
  const isMountedRef = useRef(true);
  const viewAllRequestIdRef = useRef(0);
  const viewAllAbortControllerRef = useRef<AbortController | null>(null);
  const viewAllCacheRef = useRef(createCollectionRecordsCache(12));
  const displayedPage = useRef<{ page: number; pageSize: number } | null>(null);

  const [viewAllOpen, setViewAllOpen] = useState(false);
  const [viewAllLoading, setViewAllLoading] = useState(false);
  const [pageFailed, setPageFailed] = useState(false);
  const [viewAllRecords, setViewAllRecords] = useState<CollectionRecord[]>([]);
  const [viewAllFiltersSnapshot, setViewAllFiltersSnapshot] =
    useState<CollectionRecordFilters | null>(null);
  const [viewAllPage, setViewAllPage] = useState(1);
  const [viewAllPageSize, setViewAllPageSize] = useState(10);
  const [viewAllTotalRecords, setViewAllTotalRecords] = useState(0);
  const [viewAllTotalAmount, setViewAllTotalAmount] = useState(0);
  const [viewAllRefreshToken, setViewAllRefreshToken] = useState(0);

  const viewAllTotalPages = useMemo(
    () => Math.max(1, Math.ceil(viewAllTotalRecords / viewAllPageSize)),
    [viewAllPageSize, viewAllTotalRecords],
  );

  const abortViewAllRequest = useCallback(() => {
    if (viewAllAbortControllerRef.current) {
      viewAllAbortControllerRef.current.abort();
      viewAllAbortControllerRef.current = null;
    }
  }, []);

  const closeViewAll = useCallback(() => {
    viewAllRequestIdRef.current += 1;
    abortViewAllRequest();
    displayedPage.current = null;
    setPageFailed(false);
    setViewAllOpen(false);
    setViewAllLoading(false);
    setViewAllRecords([]);
    setViewAllFiltersSnapshot(null);
    setViewAllPage(1);
    setViewAllPageSize(10);
    setViewAllTotalRecords(0);
    setViewAllTotalAmount(0);
  }, [abortViewAllRequest]);

  const handleOpenViewAll = useCallback(() => {
    if (viewAllLoading) return;
    setViewAllPage(1);
    setViewAllFiltersSnapshot(buildCurrentFilters(searchInput.trim()));
    setViewAllOpen(true);
  }, [buildCurrentFilters, searchInput, viewAllLoading]);

  useEffect(() => {
    isMountedRef.current = true;
    const viewAllCache = viewAllCacheRef.current;

    return () => {
      isMountedRef.current = false;
      viewAllRequestIdRef.current += 1;
      abortViewAllRequest();
      viewAllCache.clear();
    };
  }, [abortViewAllRequest]);

  useEffect(() => {
    if (!viewAllOpen || !viewAllFiltersSnapshot) return;

    const requestId = ++viewAllRequestIdRef.current;
    const requestFilters = buildCollectionViewAllRequestFilters(
      viewAllFiltersSnapshot,
      viewAllPage,
      viewAllPageSize,
    );
    const cacheKey = buildCollectionRecordsCacheKey(requestFilters);
    const cachedEntry = viewAllCacheRef.current.get(cacheKey);
    setPageFailed(false);

    if (cachedEntry) {
      abortViewAllRequest();
      displayedPage.current = { page: viewAllPage, pageSize: viewAllPageSize };
      setViewAllRecords(cachedEntry.records);
      setViewAllTotalRecords(
        typeof cachedEntry.totalRecords === "number"
          ? cachedEntry.totalRecords
          : cachedEntry.records.length,
      );
      setViewAllTotalAmount(
        typeof cachedEntry.totalAmount === "number"
          ? cachedEntry.totalAmount
          : getCachedRecordTotalAmount(cachedEntry.records),
      );
      setViewAllLoading(false);
      return;
    }

    setViewAllLoading(true);
    abortViewAllRequest();
    const controller = new AbortController();
    viewAllAbortControllerRef.current = controller;

    const loadViewAllPage = async () => {
      try {
        const response = await getCollectionRecords(requestFilters, { signal: controller.signal });
        if (
          controller.signal.aborted ||
          !isMountedRef.current ||
          requestId !== viewAllRequestIdRef.current
        ) return;
        const nextRecords = Array.isArray(response?.records) ? response.records : [];
        const nextTotalRecords = Number((response?.pagination?.total ?? response?.total) || 0);
        const nextTotalAmount = parseCollectionAmountMyrNumber(response?.totalAmount);
        viewAllCacheRef.current.set(cacheKey, {
          records: nextRecords,
          totalRecords: nextTotalRecords,
          totalAmount: nextTotalAmount,
        });
        displayedPage.current = { page: viewAllPage, pageSize: viewAllPageSize };
        setViewAllRecords(nextRecords);
        setViewAllTotalRecords(nextTotalRecords);
        setViewAllTotalAmount(nextTotalAmount);
      } catch (error: unknown) {
        if (
          controller.signal.aborted ||
          isAbortError(error) ||
          !isMountedRef.current ||
          requestId !== viewAllRequestIdRef.current
        ) return;
        setPageFailed(true);
        const previous = displayedPage.current;
        if (previous && previous.pageSize === viewAllPageSize && previous.page !== viewAllPage) {
          setViewAllPage(previous.page);
        } else {
          displayedPage.current = null;
          setViewAllRecords([]);
          setViewAllTotalRecords(0);
          setViewAllTotalAmount(0);
        }
        toast({
          title: "Failed to Load Full Records",
          description: parseApiError(error),
          variant: "destructive",
        });
      } finally {
        if (viewAllAbortControllerRef.current === controller) {
          viewAllAbortControllerRef.current = null;
        }
        if (
          !controller.signal.aborted &&
          isMountedRef.current &&
          requestId === viewAllRequestIdRef.current
        ) {
          setViewAllLoading(false);
        }
      }
    };

    void loadViewAllPage();
  }, [
    abortViewAllRequest,
    toast,
    viewAllFiltersSnapshot,
    viewAllOpen,
    viewAllPage,
    viewAllPageSize,
    viewAllRefreshToken,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;

    const handleCollectionDataChanged = () => {
      viewAllCacheRef.current.clear();
      displayedPage.current = null;
      if (!viewAllOpen || !viewAllFiltersSnapshot) return;
      setViewAllRefreshToken((previous) => previous + 1);
    };

    window.addEventListener(COLLECTION_DATA_CHANGED_EVENT, handleCollectionDataChanged);
    return () => {
      window.removeEventListener(COLLECTION_DATA_CHANGED_EVENT, handleCollectionDataChanged);
    };
  }, [viewAllFiltersSnapshot, viewAllOpen]);

  const sort: CollectionTableSort = {
    sortBy: viewAllFiltersSnapshot?.sortBy,
    sortDirection: viewAllFiltersSnapshot?.sortDirection,
    onChange(sortBy, sortDirection) {
      displayedPage.current = null;
      setViewAllPage(1);
      setViewAllFiltersSnapshot(current => current && { ...current, sortBy, sortDirection });
    },
  };
  return {
    handleOpenViewAll,
    viewAllLoading,
    viewAll: {
      sort,
      open: viewAllOpen,
      loading: viewAllLoading,
      pageFailed,
      fromDate: viewAllFiltersSnapshot?.from || "",
      toDate: viewAllFiltersSnapshot?.to || "",
      records: viewAllRecords,
      summary: {
        totalRecords: viewAllTotalRecords,
        totalAmount: viewAllTotalAmount,
      },
      page: viewAllPage,
      pageSize: viewAllPageSize,
      totalPages: viewAllTotalPages,
      onOpenChange: (open: boolean) => {
        if (!open) {
          closeViewAll();
        } else {
          setViewAllOpen(true);
        }
      },
      onPageChange: setViewAllPage,
      onPageSizeChange: (nextPageSize: number) => {
        setViewAllPageSize(nextPageSize);
        setViewAllPage(1);
      },
    },
  };
}
