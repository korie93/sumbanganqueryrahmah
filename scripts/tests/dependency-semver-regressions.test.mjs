import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { isRedisVersionLowerThan } from "bullmq";

const require = createRequire(import.meta.url);
const semver = require("semver");
const affectedRange = ">=6.0.0 <6.3.2 || >=7.0.0 <7.8.6";

test("all locked semver copies include the GHSA-rfgr-cjwv-66j6 fix", () => {
  const lock = JSON.parse(readFileSync(new URL("../../package-lock.json", import.meta.url), "utf8"));
  const affected = Object.entries(lock.packages)
    .filter(([path, pkg]) => path.endsWith("node_modules/semver") && semver.satisfies(pkg.version, affectedRange))
    .map(([path, pkg]) => `${path}@${pkg.version}`);
  assert.deepEqual(affected, []);
});

test("BullMQ compares Redis versions using a patched semver", () => {
  const fromBullMQ = createRequire(require.resolve("bullmq"));
  const installed = fromBullMQ("semver/package.json").version;
  assert.equal(semver.satisfies(installed, affectedRange), false, installed);
  assert.equal(isRedisVersionLowerThan("6.2.9", "6.2.10", "redis"), true);
  assert.equal(isRedisVersionLowerThan("6.2.10", "6.2.10", "redis"), false);
});
