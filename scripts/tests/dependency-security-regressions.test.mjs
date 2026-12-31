import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import nodemailer from "nodemailer";

const require = createRequire(import.meta.url);
// Exercise the CommonJS parser used by ESLint and the legacy message API used by mail plugins.
const yaml = require("js-yaml");
const MailMessage = require("nodemailer/lib/mailer/mail-message.js");

test("patched Nodemailer serializes ordinary text and HTML mail without SMTP", async () => {
  const transporter = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  try {
    const result = await transporter.sendMail({
      from: "SQR Test <sender@example.test>",
      to: "recipient@example.test",
      subject: "SQR dependency compatibility",
      text: "Ordinary transactional email.",
      html: "<p>Ordinary transactional email.</p>",
    });

    assert.deepEqual(result.envelope, {
      from: "sender@example.test",
      to: ["recipient@example.test"],
    });
    assert.equal(Buffer.isBuffer(result.message), true);
    assert.equal(typeof result.messageId, "string");
    assert.ok(result.messageId.length > 0);
    const message = result.message.toString("utf8");
    assert.match(message, /Subject: SQR dependency compatibility/);
    assert.match(message, /Content-Type: multipart\/alternative;/);
    assert.match(message, /Content-Type: text\/plain; charset=utf-8/);
    assert.match(message, /Content-Type: text\/html; charset=utf-8/);
    assert.match(message, /<p>Ordinary transactional email\.<\/p>/);
  } finally {
    transporter.close();
  }
});

for (const scenario of [
  {
    name: "file",
    content: { path: path.resolve("__nonexistent_sqr_dependency_security_fixture__", "not-a-real-attachment.txt") },
    code: "EFILEACCESS",
    message: /^File access rejected for /,
  },
  {
    name: "URL",
    content: { href: "https://invalid.example/not-a-real-attachment.txt" },
    code: "EURLACCESS",
    message: /^Url access rejected for /,
  },
]) {
  test(`Nodemailer legacy resolveContent enforces transporter ${scenario.name} access restrictions before I/O`, async (t) => {
    // Fail closed even if a future dependency regresses: neither files nor URLs may be accessed by this test.
    const fileRead = t.mock.method(fs, "createReadStream", () => {
      throw new Error("Unexpected file access in dependency regression test");
    });
    const httpRequest = t.mock.method(http, "request", () => {
      throw new Error("Unexpected HTTP request in dependency regression test");
    });
    const httpsRequest = t.mock.method(https, "request", () => {
      throw new Error("Unexpected HTTPS request in dependency regression test");
    });
    const transporter = nodemailer.createTransport({
      streamTransport: true,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    try {
      const mail = new MailMessage(transporter, {
        // Message-level flags must not reopen access disabled by the transporter.
        disableFileAccess: false,
        disableUrlAccess: false,
      });
      await assert.rejects(
        new Promise((resolve, reject) => {
          mail.resolveContent({ attachment: scenario.content }, "attachment", (error, content) => {
            if (error) reject(error);
            else resolve(content);
          });
        }),
        (error) => {
          assert.equal(error.code, scenario.code);
          assert.match(error.message, scenario.message);
          return true;
        },
      );
      assert.equal(fileRead.mock.callCount(), 0);
      assert.equal(httpRequest.mock.callCount(), 0);
      assert.equal(httpsRequest.mock.callCount(), 0);
    } finally {
      transporter.close();
    }
  });
}

test("js-yaml counts empty source mappings toward the merge-work limit", () => {
  // Three empty sources exercise the advisory boundary without a large or CPU-intensive payload.
  const input = "base: &empty {}\nmerged:\n  <<: [*empty, *empty, *empty]\n";
  assert.deepEqual(yaml.load(input, { maxTotalMergeKeys: 3 }), {
    base: {},
    merged: {},
  });
  assert.throws(
    () => yaml.load(input, { maxTotalMergeKeys: 2 }),
    /merge keys exceeded maxTotalMergeKeys \(2\)/,
  );
});

// Check nested copies too. A patched top-level package alone does not protect
// consumers that resolve a separate version under their own node_modules.
for (const [name, minimum] of Object.entries({
  ws: "8.23.2",
  "@grpc/grpc-js": "1.14.6",
  "js-yaml": "4.3.3",
  minimatch: "11.0.25",
  glob: "15.0.5",
})) {
  test(`release audit locks patched copies of ${name}`, () => {
    const semver = require("semver");
    const { packages } = JSON.parse(fs.readFileSync(new URL("../../package-lock.json", import.meta.url), "utf8"));
    const key = `node_modules/${name}`;
    for (const [location, pkg] of Object.entries(packages)) {
      if (location === key || location.endsWith(`/${key}`)) {
        assert.ok(semver.satisfies(pkg.version, `>=${minimum}`), `${location}@${pkg.version} requires >=${minimum}`);
      }
    }
    assert.equal(require(`${name}/package.json`).version, packages[key].version, `Installed ${name} differs from lockfile`);
  });
}

test("BullMQ resolves the patched cron-parser for GHSA-r9w7-75q6-r884", () => {
  const semver = require("semver");
  const { packages } = JSON.parse(fs.readFileSync(new URL("../../package-lock.json", import.meta.url), "utf8"));
  const fromBullMQ = createRequire(require.resolve("bullmq"));
  for (const [name, pkg] of Object.entries(packages)) {
    if (name.endsWith("node_modules/cron-parser")) {
      assert.ok(semver.satisfies(pkg.version, ">=5.10.1"), `${name}@${pkg.version}`);
    }
  }
  assert.equal(fromBullMQ("cron-parser/package.json").version, packages["node_modules/cron-parser"].version);
  assert.equal(fromBullMQ.resolve("cron-parser"), require.resolve("cron-parser"));
});

test("Vite and Rolldown lock patched versions for GHSA-p4f5-76q4-ffq7", () => {
  const semver = require("semver");
  const lockfile = new URL("../../package-lock.json", import.meta.url);
  const { packages } = JSON.parse(fs.readFileSync(lockfile, "utf8"));
  const vite = packages["node_modules/vite"];
  const rolldown = packages["node_modules/rolldown"];
  const fromVite = createRequire(require.resolve("vite/package.json"));

  assert.equal(vite.version, packages[""].devDependencies.vite);
  assert.ok(semver.satisfies(vite.version, ">=8.1.7 <8.2.0 || >=8.2.5 <8.3.0 || >=8.3.7"), vite.version);
  assert.equal(require("vite/package.json").version, vite.version, "Installed Vite differs from the lockfile");
  // The Vite 8 fix ships in the platform-specific Rolldown binaries.
  assert.ok(semver.satisfies(rolldown.version, vite.dependencies.rolldown), rolldown.version);
  assert.ok(semver.satisfies(rolldown.version, ">=1.1.7 <1.2.0 || >=1.2.17"), rolldown.version);
  assert.equal(fromVite("rolldown/package.json").version, rolldown.version, "Vite resolves a different Rolldown version");
  for (const [name, version] of Object.entries(rolldown.optionalDependencies)) {
    if (!name.startsWith("@rolldown/binding-")) continue;
    assert.equal(version, rolldown.version, name);
    assert.equal(packages[`node_modules/${name}`].version, version, name);
  }
});
