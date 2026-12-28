// /verify step 2 in one command. Builds and packs HEAD as the
// publish-npm-package build job does, in a temporary worktree, compares every
// public package with npm, and dry-runs the publish script with the npm of CI.
// Reads npm and GitHub; writes only to a temporary directory and the evidence
// directory. Rule 10 (approvals) is rehearsed in hardware-js-sdk, where the
// shared scripts come from, and tested in publish.test.mjs.
//
//   node .claude/skills/verify/scripts/rehearse.mjs [--evidence <dir>]
//
// The build uses the node and npm on PATH; CI builds with Node 24. Prints a
// PASS / FAIL / NOT RUN table and exits 1 unless everything passed.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative, resolve } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";

const NPM_VERSION = "11.19.0";
const CORE = "@onekeyfe/cross-inpage-provider-core";
// Besides the package directory and its local dependencies, these change what
// the build packs.
const BUILD_INPUTS = [
  "yarn.lock", "package.json", "lerna.json", "tsconfig.json", "tsconfig.cjs.json", "LICENSE.md",
  "scripts/build-npm-tarballs.mjs",
];
const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
const WORKFLOW = "publish-npm-package.yml";
const repo = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const { default: config } = await import(join(repo, "scripts/npm-publish/config.mjs"));
const { githubApi, locateNpm, onRegistry, readPackument } = await import(join(repo, "scripts/npm-publish/publish.mjs"));

const started = Date.now();
const { values } = parseArgs({ options: { evidence: { type: "string" } } });
const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
const evidence = resolve(values.evidence ?? join(repo, ".tmp/verify", stamp));
mkdirSync(evidence, { recursive: true });
const results = [];
const record = (step, status, file, note = "") => results.push({ step, status, file, note });

// The rehearsal builds HEAD; uncommitted work would be left out silently.
const dirty = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: repo, encoding: "utf8" })
  .split("\n")
  .filter((line) => line && (!line.startsWith("??") || /^(packages|scripts|\.github|\.claude)\//.test(line.slice(3))));
if (dirty.length) {
  console.error(`Commit these changes first; the rehearsal builds HEAD:\n${dirty.join("\n")}`);
  process.exit(2);
}
const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();

// The public packages; the private ones (example, e2e) are nobody's dependency.
const packages = await config.workflows[WORKFLOW].packages(repo);
const directories = new Map(packages.map(({ name, manifestPath }) => [name, dirname(manifestPath)]));

// Runs a command and saves its output as <evidence>/<name>.txt.
function run(name, command, args, options = {}) {
  return new Promise((done) => {
    const child = spawn(command, args, { cwd: repo, ...options });
    let output = `$ ${command} ${args.join(" ")}\n`;
    child.stdout.on("data", (data) => (output += data));
    child.stderr.on("data", (data) => (output += data));
    child.on("error", (error) => (output += `${error.message}\n`));
    child.on("close", (code) => {
      writeFileSync(join(evidence, `${name}.txt`), `${output}\n[exit ${code}]\n`);
      done({ code, output });
    });
  });
}

const temp = mkdtempSync(join(tmpdir(), "verify-"));
const dir = (...parts) => {
  const path = join(temp, ...parts);
  mkdirSync(path, { recursive: true });
  return path;
};
// The build keeps the node and npm on PATH, as CI builds with the npm of its
// Node; the dry runs use the npm of the publish job.
const buildEnv = { ...process.env };
const env = { ...process.env, PATH: `${join(temp, "npm/node_modules/.bin")}${delimiter}${process.env.PATH}` };
// Without GITHUB_TOKEN a dry run skips the older-code check of rule 7.
for (const target of [buildEnv, env]) {
  for (const key of ["GITHUB_STEP_SUMMARY", "GITHUB_TOKEN", "ACTIONS_ID_TOKEN_REQUEST_URL", "ACTIONS_ID_TOKEN_REQUEST_TOKEN", "NODE_ENV"]) {
    delete target[key];
  }
}
let npm;
let tar;

async function setup() {
  const installed = await run("setup-npm", "npm", ["install", "--prefix", join(temp, "npm"), "--no-audit", "--no-fund", `npm@${NPM_VERSION}`]);
  if (installed.code !== 0) throw new Error("npm install failed");
  npm = locateNpm(env);
  if (npm.version !== NPM_VERSION) throw new Error(`PATH resolves npm ${npm.version}, not ${NPM_VERSION}`);
  tar = createRequire(join(npm.root, "package.json"))("tar");
  execFileSync("git", ["worktree", "add", "--detach", join(temp, "build"), "HEAD"], { cwd: repo, stdio: "ignore" });
  return `node ${process.version}, npm ${locateNpm(buildEnv).version} for the build`;
}

// Downloads name@version and checks npm's integrity. A package that is not on
// npm, or whose latest is still the placeholder, is new.
async function download(name, wanted, into) {
  const document = await readPackument(name);
  const latest = document?.["dist-tags"]?.latest;
  if (!latest || latest === config.placeholderVersion) return { isNew: true };
  const version = document.versions[wanted] ? wanted : latest;
  const meta = document.versions[version];
  if (!onRegistry(meta.dist.tarball)) throw new Error(`${name}@${version}: npm lists the tarball outside ${config.registry}`);
  const response = await fetch(meta.dist.tarball, { redirect: "error", signal: AbortSignal.timeout(60_000) });
  const bytes = Buffer.from(await response.arrayBuffer());
  if (`sha512-${createHash("sha512").update(bytes).digest("base64")}` !== meta.dist.integrity) {
    throw new Error(`${name}@${version}: download does not match npm's integrity`);
  }
  const file = join(into, `${name.replace(/^@/, "").replace("/", "-")}-${version}.tgz`);
  writeFileSync(file, bytes);
  return { version, gitHead: meta.gitHead, file };
}

// The publish-npm-package build job.
function build() {
  const script = [
    "set -euo pipefail",
    "node --version",
    "npm --version",
    "yarn install --frozen-lockfile",
    "node_modules/.bin/lerna bootstrap -- --frozen-lockfile",
    "node_modules/.bin/lerna bootstrap -- --frozen-lockfile",
    "node --test scripts/npm-publish/*.test.mjs",
    'node scripts/build-npm-tarballs.mjs "$OUT/current"',
  ].join("\n");
  return run("build", "bash", ["-c", script], { cwd: join(temp, "build"), env: { ...buildEnv, OUT: temp } });
}

function extract(file, into) {
  mkdirSync(into, { recursive: true });
  tar.x({ file, cwd: into, sync: true });
  return join(into, "package");
}

const listFiles = (root) => readdirSync(root, { recursive: true }).filter((path) => statSync(join(root, path)).isFile()).sort();

// The published package.json with this build's version, gitHead and versions
// of local dependencies, as the build sets them.
function asBuilt(published, built) {
  const updated = { ...published, version: built.version, gitHead: built.gitHead };
  for (const field of DEPENDENCY_FIELDS) {
    if (!published[field]) continue;
    updated[field] = Object.fromEntries(
      Object.entries(published[field]).map(([name, range]) => [
        name,
        directories.has(name) && range === published.version ? built.version : range,
      ])
    );
  }
  return updated;
}

// Source maps and the injected bundles name files by absolute path (webpack
// writes import.meta.url of @polkadot/extension-inject as a file: URL); CI
// checks out to the last path. The webpack-bundle-analyzer reports of
// packages/injected also carry the build date and the bundle sizes, which
// change with that path.
const repositoryName = config.repository.split("/")[1];
const checkouts = () => [realpathSync(join(temp, "build")), join(temp, "build"), `/home/runner/work/${repositoryName}/${repositoryName}`];
function normalized(path, buffer) {
  let text = checkouts().reduce((result, checkout) => result.replaceAll(checkout, "<checkout>"), buffer.toString("utf8"));
  if (path.endsWith(".bundle-report.html")) {
    text = text.replace(/\[\d+ \w+ \d+ at \d\d:\d\d\]<\/title>/, "[date]</title>").replace(/"(parsed|gzip)Size":\d+/g, '"$1Size":0');
  }
  return text;
}

// The files that differ, and the ones that match only once normalized.
function differences(ours, theirs) {
  const [a, b] = [listFiles(ours), listFiles(theirs)];
  const found = [];
  const normalizedFiles = [];
  for (const path of [...new Set([...a, ...b])].sort()) {
    if (!a.includes(path) || !b.includes(path)) {
      found.push(`${path} (only in ${a.includes(path) ? "the build" : "npm"})`);
      continue;
    }
    const [x, y] = [readFileSync(join(ours, path)), readFileSync(join(theirs, path))];
    if (x.equals(y)) continue;
    if (path === "package.json") {
      const built = JSON.parse(x);
      if (!isDeepStrictEqual(built, asBuilt(JSON.parse(y), built))) found.push(path);
    } else if (/\.(c?js|mjs|map|html|ts)$/.test(path) && normalized(path, x) === normalized(path, y)) {
      normalizedFiles.push(path);
    } else {
      found.push(path);
    }
  }
  return { found, normalizedFiles };
}

// The directories of the local packages a package depends on, and of theirs:
// bundles contain dependencies of dependencies.
function localDependencies(manifest, seen = new Set()) {
  for (const field of DEPENDENCY_FIELDS) {
    for (const dependency of Object.keys(manifest[field] ?? {})) {
      if (!directories.has(dependency) || seen.has(dependency)) continue;
      seen.add(dependency);
      localDependencies(JSON.parse(readFileSync(join(repo, directories.get(dependency), "package.json"), "utf8")), seen);
    }
  }
  return [...seen].map((dependency) => directories.get(dependency));
}

// SAME: every file matches npm. CHANGED: files differ and the package, a local
// dependency or a build input changed since npm's gitHead. NEW: not on npm yet.
// Anything else fails.
function compareOne({ name, manifestPath, manifest }, ours, theirs) {
  if (!ours) return `FAIL    ${name}: not built`;
  if (theirs instanceof Error) return `FAIL    ${name}: download failed: ${theirs.message}`;
  if (theirs.isNew) return `NEW     ${name}: ${listFiles(ours).length} files, not on npm yet`;
  const { found, normalizedFiles } = differences(ours, extract(theirs.file, join(temp, "compare/npm", name)));
  const since = `${theirs.version} (${theirs.gitHead?.slice(0, 9) ?? "no gitHead"})`;
  const besides = normalizedFiles.length ? `; without the checkout path and the report dates and sizes: ${normalizedFiles.join(", ")}` : "";
  if (!found.length) return `SAME    ${name}: ${listFiles(ours).length} files identical to ${theirs.version}${besides}`;
  if (!/^[0-9a-f]{40}$/.test(theirs.gitHead ?? "")) return `FAIL    ${name}: differs from ${since}: ${found.join(", ")}`;
  const inputs = [...new Set([dirname(manifestPath), ...localDependencies(manifest), ...BUILD_INPUTS])];
  const diff = spawnSync("git", ["diff", "--name-only", "-z", theirs.gitHead, head, "--", ...inputs], { cwd: repo, encoding: "utf8" });
  if (diff.status !== 0) return `FAIL    ${name}: commit ${theirs.gitHead} is not in this clone; run git fetch origin`;
  const files = diff.stdout.split("\0").filter(Boolean);
  const changed = inputs.filter((input) => files.some((file) => file === input || file.startsWith(input.replace(/\/?$/, "/"))));
  if (!changed.length) return `FAIL    ${name}: nothing it is built from changed since ${since}, but differs: ${found.join(", ")}`;
  return `CHANGED ${name} since ${since}: ${changed.join(", ")} changed; differs: ${found.join(", ")}`;
}

function compare(published) {
  const built = new Map();
  for (const file of readdirSync(join(temp, "current")).filter((item) => item.endsWith(".tgz"))) {
    const root = extract(join(temp, "current", file), join(temp, "compare/current", file));
    built.set(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).name, root);
  }
  const lines = [
    `${packages.length} public packages in config.mjs, ${built.size} tarballs built; files compared without the checkout path`,
  ];
  lines.push(...[...built.keys()].filter((name) => !directories.has(name)).map((name) => `FAIL    ${name}: built but not a public package`));
  for (const item of packages) lines.push(compareOne(item, built.get(item.name), published.get(item.name)));
  if (!lines.some((line) => /^(SAME|CHANGED)/.test(line))) lines.push("FAIL    nothing was compared");
  writeFileSync(join(evidence, "compare.txt"), `${lines.join("\n")}\n`);
  return !lines.some((line) => line.startsWith("FAIL"));
}

// Tarballs as another build would have made them: a new version and gitHead,
// with local dependencies on the new version.
function retag(name, { version, gitHead }) {
  const out = dir("sets", name);
  for (const file of readdirSync(join(temp, "current")).filter((item) => item.endsWith(".tgz"))) {
    const work = dir("retag", name, file);
    const root = extract(join(temp, "current", file), work);
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const updated = { ...manifest, version, gitHead };
    for (const field of DEPENDENCY_FIELDS) {
      if (!manifest[field]) continue;
      updated[field] = Object.fromEntries(
        Object.entries(manifest[field]).map(([dependency, range]) => [dependency, directories.has(dependency) && range === manifest.version ? version : range])
      );
    }
    writeFileSync(join(root, "package.json"), `${JSON.stringify(updated, null, 2)}\n`);
    tar.c({ gzip: true, file: join(out, file), cwd: work, portable: true, sync: true }, ["package"]);
  }
  return out;
}

// A recent manual run on a development branch, whose tarballs a relayed test
// release would name.
async function developmentRun() {
  const runs = await githubApi(
    `repos/${config.repository}/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&status=success&per_page=100`
  );
  return (runs?.workflow_runs ?? []).find(({ head_branch: branch }) => branch !== config.defaultBranch);
}

// Versions that npm does not have: the first patch above latest, and the next
// alpha of it.
function rehearsalVersions(core) {
  const published = Object.keys(core?.versions ?? {});
  let stable = core?.["dist-tags"]?.latest ?? "0.0.0";
  do stable = npm.semver.inc(stable, "patch");
  while (published.includes(stable));
  let n = 0;
  while (published.includes(`${stable}-alpha.${n}`)) n += 1;
  return { stable, alpha: `${stable}-alpha.${n}` };
}

async function dryRuns({ stable, alpha }) {
  const script = join(repo, "scripts/npm-publish/publish.mjs");
  const base = {
    ...env, GITHUB_REPOSITORY: config.repository, GITHUB_RUN_ID: "1", GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_REF: `refs/heads/${config.defaultBranch}`, GITHUB_SHA: head,
    GITHUB_ACTOR: "rehearsal", GITHUB_TRIGGERING_ACTOR: "rehearsal",
  };
  const dryRun = ["--workflow", WORKFLOW, "--dry-run"];
  // A real (not dry) run without credentials or OIDC: rule 8 must stop it first.
  const empty = join(dir("no-credentials"), "npmrc");
  writeFileSync(empty, "");
  const real = { ...base, HOME: dirname(empty), NPM_CONFIG_USERCONFIG: empty, NPM_CONFIG_GLOBALCONFIG: empty,
    GITHUB_WORKFLOW_REF: `${config.repository}/.github/workflows/${WORKFLOW}@refs/heads/${config.defaultBranch}` };
  // The release and a test version as the build job of this commit packs them.
  retag("latest", { version: stable, gitHead: head });
  retag("alpha", { version: alpha, gitHead: head });

  const cases = [
    [`latest ${stable}`, "latest", ["--tag", "latest", ...dryRun], base],
    [`next ${alpha} built on ${config.defaultBranch}`, "alpha", ["--tag", "next", ...dryRun], base],
    ["refused-test-version-on-latest", "alpha", ["--tag", "latest", ...dryRun], base, /rule 2: latest needs a release version/],
    ["refused-real-publish-without-oidc", "alpha", ["--tag", "next"], real, /rule 8: no GitHub OIDC token/],
  ];
  const source = await developmentRun().catch((error) => error);
  if (source && !(source instanceof Error)) {
    const relayed = ["--source-run", String(source.id)];
    // publish.mjs reads the source run from GitHub as developmentRun() did:
    // with the rehearsal's GITHUB_TOKEN when there is one, otherwise with gh.
    // Only these cases get it; the others show a dry run without it.
    const relayEnv = process.env.GITHUB_TOKEN ? { ...base, GITHUB_TOKEN: process.env.GITHUB_TOKEN } : base;
    retag("relayed", { version: alpha, gitHead: source.head_sha });
    cases.push(
      [`relayed next ${alpha} from ${source.head_branch} run ${source.id}`, "relayed", ["--tag", "next", ...relayed, ...dryRun], relayEnv],
      ["refused-latest-from-another-run", "latest", ["--tag", "latest", ...relayed, ...dryRun], relayEnv, /rule 1: .*latest only takes tarballs built in the same run/],
    );
  } else {
    record("relayed dry runs", "NOT RUN", "", `no development run read from GitHub${source instanceof Error ? `: ${source.message}` : ""}`);
  }
  const fileName = (name) => `dry-run-${name.replace(/[^\w.-]+/g, "-")}`;
  const tests = readdirSync(join(repo, "scripts/npm-publish")).filter((file) => file.endsWith(".test.mjs"));
  const unitRun = run("unit-tests", "node", ["--test", ...tests.map((file) => join(repo, "scripts/npm-publish", file))], { env });
  // Four at a time: each run reads every package from npm, and more parallel
  // runs make npm answer "fetch failed" from some networks.
  const outcomes = [];
  for (let start = 0; start < cases.length; start += 4) {
    const batch = cases.slice(start, start + 4);
    outcomes.push(...(await Promise.all(batch.map(([name, set, args, caseEnv]) => run(fileName(name), "node", [script, join(temp, "sets", set), ...args], { env: caseEnv })))));
  }
  const unit = await unitRun;
  cases.forEach(([name, , , , refusal], index) => {
    const { code, output } = outcomes[index];
    let ok = !refusal && code === 0 && /Dry run passed/.test(output);
    let status = code === 0 ? "passes" : "refused";
    if (refusal) {
      ok = code !== 0 && refusal.test(output) && /Nothing was published/.test(output);
      status = ok ? "refused as expected" : code === 0 ? "passed, expected a refusal" : "refused for another reason";
    }
    if (/Older-code check \(rule 7\) not run/.test(output)) status += "; rule 7 older-code check not run";
    record(`dry run ${name}`, ok ? "PASS" : "FAIL", `${fileName(name)}.txt`, status);
  });
  record("unit tests, one bad example per refusal rule", unit.code === 0 ? "PASS" : "FAIL", "unit-tests.txt");
}

try {
  try {
    record(`setup: npm ${NPM_VERSION}, worktree of HEAD ${head.slice(0, 9)}`, "PASS", "setup-npm.txt", await setup());
  } catch (error) {
    record("setup", "FAIL", "setup-npm.txt", error.message);
    throw error;
  }
  const version = JSON.parse(readFileSync(join(repo, "packages/core/package.json"), "utf8")).version;
  const versions = rehearsalVersions(await readPackument(CORE));
  const publishedPromise = Promise.all(packages.map(({ name }) => download(name, version, dir("published")).catch((error) => error)));
  const [built, published] = await Promise.all([build(), publishedPromise]);
  const buildStep = `build: install, bootstrap, build, tests, lint and pack ${version}`;
  if (built.code !== 0) {
    record(buildStep, "FAIL", "build.txt");
    throw new Error("build failed");
  }
  record(buildStep, "PASS", "build.txt");
  const byName = new Map(published.map((item, index) => [packages[index].name, item]));
  record(`compare ${packages.length} public packages with npm ${version} (or latest)`, compare(byName) ? "PASS" : "FAIL", "compare.txt");
  await dryRuns(versions);
} catch (error) {
  // A step that throws after earlier rows passed must still fail the rehearsal.
  record("rehearsal stopped", "FAIL", "", error.message);
  console.error(error.message);
} finally {
  spawnSync("git", ["worktree", "remove", "--force", join(temp, "build")], { cwd: repo });
  rmSync(temp, { recursive: true, force: true });
}

if (!results.some(({ step }) => step.startsWith("dry run"))) record("dry runs", "NOT RUN", "", "an earlier step failed");
const width = Math.max(...results.map(({ step }) => step.length));
const table = [
  `/verify step 2 for ${head} in ${((Date.now() - started) / 60_000).toFixed(1)} min; evidence ${relative(repo, evidence)}`,
  ...results.map(({ step, status, file, note }) => `${status.padEnd(8)} ${step.padEnd(width)}  ${note.padEnd(26)} ${file}`),
].join("\n");
writeFileSync(join(evidence, "summary.txt"), `${table}\n`);
console.log(table);
process.exitCode = results.some(({ status }) => status !== "PASS") ? 1 : 0;
