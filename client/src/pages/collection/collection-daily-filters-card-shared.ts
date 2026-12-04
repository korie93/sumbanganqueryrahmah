import type { CollectionDailyUser } from "@/lib/api";
import type { EditableCalendarDay } from "@/pages/collection/CollectionDailyShared";
import type { CollectionDailyPeriod } from "@/pages/collection/useCollectionDailyPeriod";

export type CollectionDailyFiltersCardProps = {
  canManage: boolean;
  currentUsername: string;
  period: CollectionDailyPeriod;
  onPeriodChange: (period: CollectionDailyPeriod) => void;
  yearInput: string;
  monthInput: string;
  minYear: number;
  maxYear: number;
  onYearInputChange: (value: string) => void;
  onMonthInputChange: (value: string) => void;
  onYearCommit: () => number;
  onMonthCommit: () => number;
  onPreviousMonth: () => void;
  onNextMonth: () => void;
  onCurrentMonth: () => void;
  canPreviousMonth?: boolean;
  canNextMonth?: boolean;
  isCurrentMonth?: boolean;
  periodNavigationDisabled?: boolean;
  periodNavigationDisabledReason?: string | undefined;
  userPopoverOpen: boolean;
  onUserPopoverOpenChange: (open: boolean) => void;
  loadingUsers: boolean;
  staffSelectionDisabled?: boolean;
  selectedUsersLabel: string;
  users: CollectionDailyUser[];
  selectedUserSet: Set<string>;
  allUsersSelected: boolean;
  partiallySelected: boolean;
  selectedUsernamesCount: number;
  onToggleSelectedUser: (username: string, checked: boolean) => void;
  onSelectAllUsers: () => void;
  onClearSelectedUsers: () => void;
  loadingOverview: boolean;
  onRefresh: () => void;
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
};

export type CollectionDailyPeriodFieldsProps = Pick<
  CollectionDailyFiltersCardProps,
  | "period"
  | "onPeriodChange"
  | "yearInput"
  | "monthInput"
  | "minYear"
  | "maxYear"
  | "onYearInputChange"
  | "onMonthInputChange"
  | "onYearCommit"
  | "onMonthCommit"
  | "onPreviousMonth"
  | "onNextMonth"
  | "onCurrentMonth"
  | "canPreviousMonth"
  | "canNextMonth"
  | "isCurrentMonth"
  | "periodNavigationDisabled"
  | "periodNavigationDisabledReason"
> & {
  isMobile: boolean;
  containerClassName?: string;
};

export type CollectionDailyStaffScopeFieldProps = Pick<
  CollectionDailyFiltersCardProps,
  | "canManage"
  | "currentUsername"
  | "userPopoverOpen"
  | "onUserPopoverOpenChange"
  | "loadingUsers"
  | "staffSelectionDisabled"
  | "selectedUsersLabel"
  | "users"
  | "selectedUserSet"
  | "allUsersSelected"
  | "partiallySelected"
  | "selectedUsernamesCount"
  | "onToggleSelectedUser"
  | "onSelectAllUsers"
  | "onClearSelectedUsers"
> & {
  isMobile: boolean;
};

export type CollectionDailyTargetControlsSectionProps = Pick<
  CollectionDailyFiltersCardProps,
  | "loadingOverview"
  | "monthlyTargetInput"
  | "onMonthlyTargetInputChange"
  | "canEditTarget"
  | "canEditCalendar"
  | "savingTarget"
  | "onSaveTarget"
  | "savingCalendar"
  | "onSaveCalendar"
  | "calendarDays"
  | "dirtyCalendarDaysCount"
>;

export const targetEditorGrid =
  "grid min-w-0 gap-x-3 gap-y-2 pt-1 md:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] md:items-end";
export const targetEditorActions =
  "grid min-w-0 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 md:flex md:flex-wrap";
