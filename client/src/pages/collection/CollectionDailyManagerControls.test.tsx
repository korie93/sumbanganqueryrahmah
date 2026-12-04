import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CollectionDailyTargetControls, CollectionDailyUserFilterControl } from "@/pages/collection/CollectionDailyManagerControls";

const userFilterSource = readFileSync(
  path.resolve(process.cwd(), "client/src/pages/collection/CollectionDailyUserFilterControl.tsx"),
  "utf8",
);

test("CollectionDailyUserFilterControl renders a searchable solid picker", () => {
  const markup = renderToStaticMarkup(
    createElement(CollectionDailyUserFilterControl, {
      triggerId: "collection-daily-user-trigger",
      triggerLabelId: "collection-daily-user-label",
      userPopoverOpen: true,
      onUserPopoverOpenChange: () => undefined,
      loadingUsers: false,
      selectedUsersLabel: "ALPHA +1",
      users: [
        { id: "1", username: "ALPHA", role: "user" },
        { id: "2", username: "BETA", role: "user" },
      ],
      selectedUserSet: new Set(["alpha"]),
      allUsersSelected: false,
      partiallySelected: true,
      selectedUsernamesCount: 1,
      onToggleSelectedUser: () => undefined,
      onSelectAllUsers: () => undefined,
      onClearSelectedUsers: () => undefined,
    }),
  );

  assert.match(markup, /aria-haspopup="dialog"/);
  assert.match(markup, /aria-expanded="true"/);
  assert.match(markup, /aria-labelledby="collection-daily-user-label collection-daily-user-trigger-value"/);
  assert.match(markup, /id="collection-daily-user-trigger-value"/);
  assert.match(markup, /ALPHA \+1/);
  const trigger = markup.match(/<button\b[^>]*>/)?.[0] ?? "";
  const classes = new Set(trigger.match(/class="([^"]*)"/)?.[1].split(/\s+/));
  for (const token of ["bg-background", "text-left", "md:h-11", "min-h-11", "sm:min-h-11"]) {
    assert.ok(classes.has(token), token);
  }
  assert.ok(!classes.has("h-11"), "The mobile nickname field grows when its value wraps");
});

test("CollectionDailyUserFilterControl spreads labelledby only when available", () => {
  assert.match(userFilterSource, /const triggerLabelledBy = triggerLabelId \? `\$\{triggerLabelId\} \$\{triggerValueId\}` : undefined;/);
  assert.match(userFilterSource, /const triggerLabelledByProps = triggerLabelledBy \? \{ "aria-labelledby": triggerLabelledBy \} : \{\};/);
  assert.match(userFilterSource, /\{\.\.\.triggerLabelledByProps\}/);
  assert.doesNotMatch(userFilterSource, /aria-labelledby=\{/);
});

test("CollectionDailyTargetControls keeps target actions compact and explicit", () => {
  const markup = renderToStaticMarkup(
    createElement(CollectionDailyTargetControls, {
      monthlyTargetInput: "25000.00",
      onMonthlyTargetInputChange: () => undefined,
      canEditTarget: true,
      canEditCalendar: true,
      savingTarget: false,
      onSaveTarget: () => undefined,
      savingCalendar: false,
      onSaveCalendar: () => undefined,
      calendarDays: [
        {
          day: 1,
          status: "WORKING",
          leaveType: null,
          note: "",
          isWorkingDay: true,
          isHoliday: false,
          holidayName: "",
        },
      ],
      dirtyCalendarDaysCount: 1,
    }),
  );

  assert.match(markup, /Monthly Target \(RM\)/);
  assert.match(markup, /Save Target/);
  assert.match(markup, /Save Changed Days/);
  assert.match(markup, /1 changed day ready to save/);
  assert.match(markup, /for="collection-daily-monthly-target"/);
  assert.match(markup, /aria-live="polite" aria-atomic="true"/);
  const controls = markup.match(/<(?:input|button)\b[^>]*>/g) ?? [];
  assert.equal(controls.length, 3);
  for (const control of controls) {
    const classes = new Set(control.match(/class="([^"]*)"/)?.[1].split(/\s+/));
    assert.ok(classes.has("min-h-11") && classes.has("sm:min-h-11"), "44px controls on narrow screens");
    assert.ok(classes.has("md:min-h-9"), "input and actions share a desktop control height");
  }
  assert.match(controls[1], /disabled=""/);
  assert.match(controls[1], /aria-describedby="collection-daily-calendar-save-help"/);
  assert.doesNotMatch(controls[2], /disabled=/);
});
