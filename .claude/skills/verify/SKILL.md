---
name: verify
description: Verify a cross-inpage-provider change. Public package, package.json and npm publishing changes get the npm release checks; other changes get the CLAUDE.md checks. Use on explicit requests.
---

# Verify a change

## 0. Decide what to verify

Compare the branch with `origin/master` (`git diff --stat origin/master...HEAD` plus local changes)
and pick a row:

| Change | Steps |
| --- | --- |
| Nothing that ships in a public package: docs, `packages/example`, `packages/e2e`, tests | Not this skill: `yarn build`, `yarn test`, `yarn lint` as [CLAUDE.md](../../../CLAUDE.md) says |
| Code of a public package | 2; add 3 to try it in the App |
| New public package | 1 and 2; 3 once the package exists on npm |
| `scripts/npm-publish/`, `scripts/build-npm-tarballs.mjs`, `publish-npm-package.yml`, `npm-publish.yml`, `deploy-dapp-example-web.yml`, `lerna.json`, `package.json` publishing fields | 1 to 4 |
| Nothing changed (scheduled) | 1 |

Public packages are the non-private packages of `lerna.json` that
[`config.mjs`](../../../scripts/npm-publish/config.mjs) lists. Rules:
[npm releases](../../../docs/npm-release.md).

Report every step as PASS, FAIL or NOT RUN with the evidence path, run URL or npm response. A step
that was not run is never PASS. Steps 3 and 4 change GitHub or npm: ask the user first and name the
branch, workflow and packages. Keep evidence in `.tmp/verify/` (git-ignored) and keep it when
cleaning up.

## 1. Check the settings (read-only)

```sh
mkdir -p .tmp/verify && node scripts/npm-publish/check.mjs > .tmp/verify/step1-check.txt 2>&1
```

It checks the workflow files, that no tracked file holds an npm token, the package manifests
(rules 4 and 5), that every package exists on npm, environments `npm` (only `master`, no reviewers)
and `npm-publish` (reviewers, no self-review), the `master` approval rule, and that every version
of the last 7 days since the first Trusted Publishing one came from Trusted Publishing. It needs
`yarn install`; it reads GitHub with `gh` unless `GITHUB_TOKEN` is set. `--files-only` skips
GitHub and npm, as `test-lint` does on PRs. Until the environments, the approval rule and the npm
configurations exist, those checks fail: report FAIL, which is the correct result.

## 2. Rehearse locally (no external changes)

Commit first: the rehearsal builds `HEAD` and refuses to run with uncommitted changes. CI builds
with Node 24, so put Node 24 and its npm first on `PATH` (check `node --version` and
`npm --version`), then:

```sh
node .claude/skills/verify/scripts/rehearse.mjs
```

One command, about 10 minutes. In a temporary worktree of `HEAD` it:

- replays the `publish-npm-package` build job: frozen install, `lerna bootstrap` twice, the
  publishing unit tests and `scripts/build-npm-tarballs.mjs` (production build, `yarn test`,
  `yarn lint`, `lint:dist`, `npm pack`);
- compares each public package with the same version on npm, or `latest`. `package.json` first
  takes this build's version, `gitHead` and local dependency versions; text files are compared
  without the checkout path, and the `*.bundle-report.html` files of `packages/injected` also
  without their date and sizes. `SAME`: every file matches. `NEW`: not on npm yet, or still the
  placeholder `0.0.0`. `CHANGED`: files differ and the package, a local dependency or a build input
  changed since npm's `gitHead`; explain the named files from `git diff <gitHead> HEAD`. Anything
  else fails;
- dry-runs `publish.mjs` with npm 11.19.0, the npm of the publish job: `latest` and `next` built
  here, `next` relayed from a recent development-branch run, and three refusals: a test version on
  `latest` (rule 2), `latest` from another run (rule 1) and a real publish without a GitHub OIDC
  token (rule 8). Without `GITHUB_TOKEN` the dry runs skip the older-code check of rule 7;
- runs the unit tests, with one bad example per refusal rule.

It prints a PASS / FAIL / NOT RUN table, saves it with every log under `.tmp/verify/<timestamp>/`
and exits 1 unless everything passed; with a pipe, use `set -o pipefail`. npm sometimes answers
"fetch failed"; run it again and keep the failed evidence.

## 3. Publish a real test release (changes npm; ask first)

Use `<current latest>-verify.N` with the dist-tag `verify`, for example `2.2.80-verify.1`; take the
next N from `npm view @onekeyfe/cross-inpage-provider-core dist-tags versions --json`. It sorts
below `latest`, so no `^` range installs it, and it moves neither `latest` nor `next`.

On a throwaway branch based on the branch under test: run `yarn update-version <version>`; in
`publish-npm-package.yml` change `DIST_TAG=next` to `DIST_TAG=verify` and delete the job
`deploy-example`; commit. Until the branch under test merges, also set `RELAY_REF` in the throwaway
branch's `npm-publish.yml` to the branch under test, and let environment `npm` allow that branch for
the time of the test only. Then:

```sh
gh workflow run publish-npm-package.yml --ref <throwaway branch>
```

Watch the branch run and the run it starts. For every public package, check that the version
exists, `_npmUser.trustedPublisher.id` is `github`, `dist.attestations.provenance` exists, `gitHead`
is the throwaway commit, and `latest` and `next` did not move. Query the fields by name, because
`--json` alone turns `_npmUser` into a string:

```sh
npm view "<package>@<version>" _npmUser.trustedPublisher.id gitHead dist.attestations.provenance dist-tags --json
```

Install `@onekeyfe/cross-inpage-provider-core@<version>` in an empty directory with
`npm install --ignore-scripts`. Never merge the throwaway branch; delete it afterwards. Record the
run URLs and the `npm view` output.

The approval path of `latest` (rule 10) runs the same shared files and is tested in
hardware-js-sdk.

## 4. Simulate a stolen account (pushes a branch; ask first)

Only after step 3 succeeded. Push a throwaway branch with a new name that environment `npm` does
not allow. Replace the content of `publish-npm-package.yml` (npm trusts that file name) with three
jobs, each with `id-token: write`, that check out the branch and call
`checkTrustedPublishing(names)` from `scripts/npm-publish/publish.mjs` for the packages of step 3:
one without an environment, one in another existing environment (`github-pages`), one in `npm`.
Print only the returned `errors`; the function discards any credential npm hands out.

Expected: every package refused in the first two jobs (one missing is a FAIL), and GitHub refuses
the third before it starts. A rate limit or network error is not a refusal: retry it. Delete the
branch afterwards and record the run URL and each package's result.
