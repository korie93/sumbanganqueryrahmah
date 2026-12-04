import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import type { CollectionDailyUser } from "@/lib/api";

export type CollectionDailyUserFilterControlProps = {
  triggerId: string;
  triggerLabelId?: string;
  userPopoverOpen: boolean;
  onUserPopoverOpenChange: (open: boolean) => void;
  loadingUsers: boolean;
  disabled?: boolean;
  selectedUsersLabel: string;
  users: CollectionDailyUser[];
  selectedUserSet: Set<string>;
  allUsersSelected: boolean;
  partiallySelected: boolean;
  selectedUsernamesCount: number;
  onToggleSelectedUser: (username: string, checked: boolean) => void;
  onSelectAllUsers: () => void;
  onClearSelectedUsers: () => void;
};

export function CollectionDailyUserFilterControl({
  triggerId,
  triggerLabelId,
  userPopoverOpen,
  onUserPopoverOpenChange,
  loadingUsers,
  disabled = false,
  selectedUsersLabel,
  users,
  selectedUserSet,
  allUsersSelected,
  partiallySelected,
  selectedUsernamesCount,
  onToggleSelectedUser,
  onSelectAllUsers,
  onClearSelectedUsers,
}: CollectionDailyUserFilterControlProps) {
  const isMobile = useIsMobile();
  const effectiveOpen = userPopoverOpen && !disabled;
  const [searchValue, setSearchValue] = useState("");
  const triggerValueId = `${triggerId}-value`;
  const triggerLabelledBy = triggerLabelId ? `${triggerLabelId} ${triggerValueId}` : undefined;
  const triggerLabelledByProps = triggerLabelledBy ? { "aria-labelledby": triggerLabelledBy } : {};

  useEffect(() => {
    if (!userPopoverOpen) {
      setSearchValue("");
    }
  }, [userPopoverOpen]);

  const filteredUsers = useMemo(() => {
    const normalizedSearch = searchValue.trim().toLowerCase();
    if (!normalizedSearch) {
      return users;
    }

    return users.filter((userItem) => userItem.username.toLowerCase().includes(normalizedSearch));
  }, [searchValue, users]);

  const triggerContent = (
    <>
      <span id={triggerValueId} className="min-w-0 whitespace-normal text-left [overflow-wrap:anywhere] md:truncate">{selectedUsersLabel}</span>
      {loadingUsers ? (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
      )}
    </>
  );
  const triggerClassName = "min-h-11 w-full justify-between rounded-md bg-background px-4 text-left shadow-sm sm:min-h-11 md:h-11";

  return (
    <Popover open={effectiveOpen} onOpenChange={(open) => { if (!disabled) onUserPopoverOpenChange(open); }}>
      <PopoverTrigger asChild>
        {effectiveOpen ? (
          <Button
            id={triggerId}
            type="button"
            variant="outline"
            className={triggerClassName}
            disabled={loadingUsers || disabled}
            aria-expanded="true"
            aria-haspopup="dialog"
            {...triggerLabelledByProps}
            data-testid="collection-daily-user-trigger"
          >
            {triggerContent}
          </Button>
        ) : (
          <Button
            id={triggerId}
            type="button"
            variant="outline"
            className={triggerClassName}
            disabled={loadingUsers || disabled}
            aria-expanded="false"
            aria-haspopup="dialog"
            {...triggerLabelledByProps}
            data-testid="collection-daily-user-trigger"
          >
            {triggerContent}
          </Button>
        )}
      </PopoverTrigger>
      {effectiveOpen ? (
        <PopoverContent
          align="start"
          className={cn(
            "w-[min(360px,calc(100vw-1.5rem))] border border-border/70 bg-popover p-2 text-popover-foreground shadow-xl",
            isMobile ? "rounded-2xl" : "rounded-xl",
          )}
          data-testid="collection-daily-user-popover"
        >
          {loadingUsers ? (
            <div className="flex items-center justify-center gap-2 px-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Loading staff nicknames...
            </div>
          ) : users.length === 0 ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">No staff nicknames available.</p>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  value={searchValue}
                  onChange={(event) => setSearchValue(event.target.value)}
                  placeholder="Cari staff..."
                  className="h-10 rounded-xl bg-background pl-9"
                  aria-label="Cari staff nickname"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>

              <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                <div className="flex items-center gap-2">
                  <Checkbox
                    checked={allUsersSelected ? true : partiallySelected ? "indeterminate" : false}
                    onCheckedChange={(checked) => {
                      if (checked === true) onSelectAllUsers();
                      else onClearSelectedUsers();
                    }}
                    disabled={loadingUsers}
                  />
                  <span className="text-xs font-medium">Select all staff nicknames</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-full px-3"
                  onClick={onClearSelectedUsers}
                  disabled={selectedUsernamesCount === 0 || loadingUsers}
                >
                  Clear
                </Button>
              </div>

              {filteredUsers.length === 0 ? (
                <p className="px-2 py-3 text-sm text-muted-foreground">
                  Tiada staff sepadan dengan carian ini.
                </p>
              ) : (
                <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
                  {filteredUsers.map((userItem) => {
                    const normalized = userItem.username.toLowerCase();
                    const checked = selectedUserSet.has(normalized);
                    return (
                      <label
                        key={userItem.id}
                        className="flex cursor-pointer items-center gap-2 rounded-xl px-2 py-2 hover:bg-accent/40"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(state) =>
                            onToggleSelectedUser(userItem.username, state === true)
                          }
                          disabled={loadingUsers}
                        />
                        <span className="text-sm">{userItem.username}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
