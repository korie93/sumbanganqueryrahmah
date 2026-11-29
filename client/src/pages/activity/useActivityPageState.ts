import { useCallback, useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { isMobileViewportWidth } from "@/lib/responsive";
import { useActivityActionState } from "@/pages/activity/useActivityActionState";
import { useActivityDataState } from "@/pages/activity/useActivityDataState";
import { useActivitySelectionState } from "@/pages/activity/useActivitySelectionState";
import { getCurrentActivityRole } from "@/pages/activity/utils";
import type { ActivityRecord } from "@/pages/activity/types";

export function useActivityPageState() {
  const isMobile = useIsMobile();
  const shouldDeferSecondaryMobileSections =
    isMobile || (typeof window !== "undefined" && isMobileViewportWidth(window.innerWidth));
  const currentRole = getCurrentActivityRole();
  const canModerateActivity = currentRole === "admin" || currentRole === "superuser";
  const [investigatedActivity, setInvestigatedActivity] = useState<ActivityRecord | null>(null);

  const dataState = useActivityDataState({ canModerateActivity });
  const selectionState = useActivitySelectionState({ activities: dataState.activities });
  const actionState = useActivityActionState({
    refreshCurrentView: dataState.refreshCurrentView,
    selectedActivityIds: selectionState.selectedActivityIds,
    setSelectedActivityIds: selectionState.setSelectedActivityIds,
  });
  const setInvestigationOpen = useCallback((open: boolean) => {
    if (!open) {
      setInvestigatedActivity(null);
    }
  }, []);

  return {
    isMobile,
    shouldDeferSecondaryMobileSections,
    canModerateActivity,
    investigatedActivity,
    setInvestigatedActivity,
    setInvestigationOpen,
    activities: dataState.activities,
    bannedUsers: dataState.bannedUsers,
    errorMessage: dataState.errorMessage,
    loading: dataState.loading,
    updatesPaused: dataState.updatesPaused,
    lastUpdatedAt: dataState.lastUpdatedAt,
    manualRefreshPending: dataState.manualRefreshPending,
    toggleAutomaticUpdates: dataState.toggleAutomaticUpdates,
    actionLoading: actionState.actionLoading,
    kickDialogOpen: actionState.kickDialogOpen,
    setKickDialogOpen: actionState.setKickDialogOpen,
    banDialogOpen: actionState.banDialogOpen,
    setBanDialogOpen: actionState.setBanDialogOpen,
    unbanDialogOpen: actionState.unbanDialogOpen,
    setUnbanDialogOpen: actionState.setUnbanDialogOpen,
    deleteDialogOpen: actionState.deleteDialogOpen,
    setDeleteDialogOpen: actionState.setDeleteDialogOpen,
    bulkDeleteDialogOpen: actionState.bulkDeleteDialogOpen,
    setBulkDeleteDialogOpen: actionState.setBulkDeleteDialogOpen,
    selectedActivity: actionState.selectedActivity,
    setSelectedActivity: actionState.setSelectedActivity,
    selectedBannedUser: actionState.selectedBannedUser,
    setSelectedBannedUser: actionState.setSelectedBannedUser,
    selectedActivityIds: selectionState.selectedActivityIds,
    setSelectedActivityIds: selectionState.setSelectedActivityIds,
    showFilters: dataState.showFilters,
    setShowFilters: dataState.setShowFilters,
    filters: dataState.filters,
    setFilters: dataState.setFilters,
    dateFromOpen: dataState.dateFromOpen,
    setDateFromOpen: dataState.setDateFromOpen,
    dateToOpen: dataState.dateToOpen,
    setDateToOpen: dataState.setDateToOpen,
    logsOpen: dataState.logsOpen,
    setLogsOpen: dataState.setLogsOpen,
    refreshCurrentView: dataState.refreshCurrentView,
    page: dataState.page,
    pageSize: dataState.pageSize,
    totalItems: dataState.totalItems,
    totalPages: dataState.totalPages,
    sortBy: dataState.sortBy,
    sortOrder: dataState.sortOrder,
    handlePageChange: dataState.handlePageChange,
    handlePageSizeChange: dataState.handlePageSizeChange,
    handleSortChange: dataState.handleSortChange,
    handleApplyFilters: dataState.handleApplyFilters,
    handleClearFilters: dataState.handleClearFilters,
    toggleStatusFilter: dataState.toggleStatusFilter,
    handleKickConfirm: actionState.handleKickConfirm,
    handleBanConfirm: actionState.handleBanConfirm,
    handleDeleteConfirm: actionState.handleDeleteConfirm,
    handleBulkDeleteConfirm: actionState.handleBulkDeleteConfirm,
    handleUnbanConfirm: actionState.handleUnbanConfirm,
    selectedVisibleCount: selectionState.selectedVisibleCount,
    summaryCounts: dataState.summaryCounts,
    allVisibleSelected: selectionState.allVisibleSelected,
    partiallySelected: selectionState.partiallySelected,
    hasOpenActionDialog: actionState.hasOpenActionDialog,
  };
}
