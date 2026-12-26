import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import config from "./config.mjs";
import { checkRelease, locateNpm } from "./publish.mjs";

// The rules of this repository's config.mjs; publish.test.mjs tests the rules
// that every repository shares.
const { semver } = locateNpm();
const workflow = "publish-npm-package.yml";
const master = {
  id: "200",
  otherRun: false,
  repository: config.repository,
  event: "workflow_dispatch",
  headRepository: config.repository,
  ref: `refs/heads/${config.defaultBranch}`,
  headSha: "a".repeat(40),
  actor: "developer",
  triggeringActor: "developer",
};
const branch = { ...master, id: "100", otherRun: true, headSha: "b".repeat(40), branch: "feat/example" };
const reviewer = [{ state: "approved", environments: [{ name: "npm-publish" }], user: { login: "reviewer" } }];

function release({ version, tag, run = branch, tags = {}, dryRun = true, approvals }) {
  const name = "@onekeyfe/cross-inpage-provider-core";
  const manifest = { name, version, gitHead: run.headSha, repository: `https://github.com/${config.repository}` };
  const tarballs = [{ file: "package.tgz", manifest, name, version, gitHead: run.headSha, integrity: "sha512-test", problems: [] }];
  const checked = (expectDigest) =>
    checkRelease({
      tarballs, tag, workflow, run, packuments: new Map([[name, { "dist-tags": tags, versions: {} }]]),
      ancestry: new Map(), approvals, dryRun, expectDigest, semver,
    });
  return dryRun ? checked() : checked(checked().digest);
}

// Runs in every PR and in the release build: publish.mjs would publish
// packages with different X.Y.Z versions to latest together.
test("the public packages are the non-private packages of lerna.json, all at the version of packages/core", async () => {
  const root = resolve(fileURLToPath(import.meta.url), "../../..");
  const packages = await config.workflows[workflow].packages(root);
  const names = packages.map(({ name }) => name);
  assert.ok(names.includes("@onekeyfe/cross-inpage-provider-core"));
  assert.ok(names.includes("@onekeyfe/onekey-eth-provider"));
  for (const name of ["@onekeyfe/e2e", "@onekeyfe/cross-inpage-provider-example"]) assert.ok(!names.includes(name), name);
  const { version } = JSON.parse(readFileSync(join(root, "packages/core/package.json"), "utf8"));
  const others = packages.filter((item) => item.manifest.version !== version).map((item) => `${item.name}@${item.manifest.version}`);
  assert.deepEqual(others, [], `every public package needs version ${version}, as packages/core; run yarn update-version`);
});

test("package discovery skips node_modules and dot directories, as lerna does", async () => {
  const root = mkdtempSync(join(tmpdir(), "config-test-"));
  try {
    const write = (path, json) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), JSON.stringify(json));
    };
    write("lerna.json", { packages: ["packages/*", "packages/*/*"] });
    write("packages/a/package.json", { name: "@onekeyfe/a", version: "1.0.0" });
    write("packages/group/b/package.json", { name: "@onekeyfe/b", version: "1.0.0" });
    write("packages/private/package.json", { name: "@onekeyfe/private", version: "1.0.0", private: true });
    // next build writes .next/package.json without a name.
    write("packages/a/.next/package.json", { type: "commonjs" });
    write("packages/.hidden/package.json", { name: "@onekeyfe/hidden", version: "1.0.0" });
    write("packages/a/node_modules/package.json", { name: "@onekeyfe/dependency", version: "1.0.0" });
    const names = (await config.workflows[workflow].packages(root)).map(({ name }) => name);
    assert.deepEqual(names, ["@onekeyfe/a", "@onekeyfe/b"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("X.Y.Z publishes to latest from master after another person approves; test versions to next from any branch", () => {
  assert.deepEqual(release({ version: "2.2.81", tag: "latest", run: master }).errors, []);
  assert.deepEqual(release({ version: "2.2.81", tag: "latest", run: master, dryRun: false, approvals: reviewer }).errors, []);
  for (const version of ["2.2.81-alpha.0", "2.2.81-beta.1", "2.2.81-sui-fix"]) {
    assert.deepEqual(release({ version, tag: "next" }).errors, [], version);
  }
  assert.deepEqual(release({ version: "2.2.81-alpha.0", tag: "next", run: master }).errors, []);
});

test("next may move back, with a note; latest may not", () => {
  const back = release({ version: "2.2.81-alpha.0", tag: "next", tags: { next: "2.2.81-alpha.1" } });
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.notes, ["dist-tag next moves back from 2.2.81-alpha.1 to 2.2.81-alpha.0 for 1 package(s); test tags may move back"]);
  const latest = release({ version: "2.2.80", tag: "latest", run: master, tags: { latest: "2.2.81" } });
  assert.match(latest.errors.join("\n"), /rule 7: latest points at 2.2.81, which is higher/);
});

test("refuses other versions and tags, and latest without approval", () => {
  const cases = [
    [{ version: "2.2.81-alpha.0", tag: "latest", run: master }, /rule 2: latest needs a release version/],
    [{ version: "2.2.81", tag: "next" }, /rule 2: next needs a test version/],
    [{ version: "2.2.81-0", tag: "next" }, /rule 2: next needs a test version/],
    [{ version: "2.2.81-alpha.0", tag: "beta" }, /rule 2: dist-tag beta is not allowed; use latest or next/],
    [{ version: "2.2.81", tag: "latest" }, /rule 1: .*latest only takes tarballs built in the same run/],
    [{ version: "2.2.81", tag: "latest", run: master, dryRun: false }, /rule 10: could not read the approvals/],
    [{ version: "2.2.81", tag: "latest", run: master, dryRun: false, approvals: [{ ...reviewer[0], user: { login: "developer" } }] }, /rule 10: latest needs approval in environment npm-publish by someone other than developer/],
  ];
  for (const [input, expected] of cases) assert.match(release(input).errors.join("\n"), expected, `${input.tag} ${input.version}`);
});
