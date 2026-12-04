import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CollectionDailyRoleGuide } from "@/pages/collection/CollectionDailyRoleGuide";

test("CollectionDailyRoleGuide explains superuser calendar controls including OFF", () => {
  const markup = renderToStaticMarkup(
    createElement(CollectionDailyRoleGuide, {
      role: "superuser",
      selectedUsersLabel: "Ali",
      canManage: true,
      canEditCalendar: true,
    }),
  );

  assert.match(markup, /Superuser workspace/);
  assert.match(markup, /Working, Holiday\/Leave atau OFF/);
  assert.match(markup, /Edit per nickname/);
  assert.match(markup, /<details class=/);
  assert.doesNotMatch(markup, /<details[^>]* open/);
  assert.match(markup, /Role guidance/);
  assert.doesNotMatch(markup.match(/<summary[^>]*>(.*?)<\/summary>/)?.[1] ?? "", /<div/);
  assert.match(markup, /aria-label="Role capabilities"/);
  assert.doesNotMatch(markup, /collection-daily-role-guide-icon/);
});

test("the role disclosure explains a manager's read-only scope without repeating the selected nicknames", () => {
  const markup = renderToStaticMarkup(createElement(CollectionDailyRoleGuide, {
    role: "manager",
    selectedUsersLabel: "3 staff nicknames selected",
    canManage: true,
    canEditCalendar: false,
  }));
  const [summary, guidance] = markup.split("</summary>");

  assert.match(summary, /Role guidance/);
  assert.match(summary, /3 staff nicknames selected/);
  assert.match(guidance, /Manager read-only/);
  assert.match(guidance, /All staff view/);
  assert.match(guidance, /No mutations/);
  assert.doesNotMatch(guidance, /3 staff nicknames selected/);
});

test("CollectionDailyRoleGuide distinguishes admin and user workspaces", () => {
  const adminMarkup = renderToStaticMarkup(
    createElement(CollectionDailyRoleGuide, {
      role: "admin",
      selectedUsersLabel: "3 staff nicknames selected",
      canManage: true,
      canEditCalendar: false,
    }),
  );
  const userMarkup = renderToStaticMarkup(
    createElement(CollectionDailyRoleGuide, {
      role: "user",
      selectedUsersLabel: "siti",
      canManage: false,
      canEditCalendar: false,
    }),
  );

  assert.match(adminMarkup, /Admin workspace/);
  assert.match(adminMarkup, /Status calendar dikawal oleh superuser/);
  assert.match(userMarkup, /User workspace/);
  assert.match(userMarkup, /Lihat prestasi harian sendiri/);
});
