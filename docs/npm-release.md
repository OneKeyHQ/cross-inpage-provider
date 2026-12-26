# npm releases

The rules for publishing the `@onekeyfe` packages of this repository. To check a change, follow
[verify](../.claude/skills/verify/SKILL.md).

## Versions and dist-tags

Every public package has the same version, read from `packages/core/package.json`. Change it with
`yarn update-version <version>`, which also updates the exact pins between the packages. Every run
publishes every public package, so every package needs the new version: one that npm already has
from another commit is refused (rule 6), because its `gitHead` differs. A package at another
version fails [`config.test.mjs`](../scripts/npm-publish/config.test.mjs), which runs in every PR
and in the release build.

| Version | dist-tag | Branch | Approval |
| --- | --- | --- | --- |
| Release `X.Y.Z` | `latest` | `master` only | Someone other than the person who started the run, in environment `npm-publish` |
| Test version `X.Y.Z-<starts with a letter>`, for example `2.2.81-alpha.0` | `next` | Any branch | None |

A test version must be valid SemVer and can never take `latest`. Other versions, such as
`2.2.81-0`, are refused. Test versions from parallel branches may move `next` back; the run
summary says so. `latest` never moves back.

The public packages are the packages that `lerna.json` lists and that are not `private`
(`packages/example` and `packages/e2e` are); [`config.mjs`](../scripts/npm-publish/config.mjs) finds
them.

## How to publish

In GitHub Actions, open `publish-npm-packages` (file `publish-npm-package.yml`), choose the branch
and click **Run workflow**. Leave both inputs empty: they are filled in automatically.

1. `build` reads the version, checks it against the table above, runs the unit tests of the
   publishing scripts, installs with `--frozen-lockfile`, runs `lerna bootstrap` twice (one run
   sometimes leaves a package without its dependencies) and runs
   [`build-npm-tarballs.mjs`](../scripts/build-npm-tarballs.mjs): the production build, `yarn test`,
   `yarn lint` and `lint:dist` of `packages/injected`, then `npm pack` of each package with the
   source commit written into `gitHead`. It has only `contents: read` and no caches.
2. On another branch than `master`, `relay` starts the same workflow on `master` with this run's ID,
   waits for it and writes the result into this run's summary. If publishing fails, this run fails.
3. For `latest`, `preflight` on `master` first runs every check without publishing, so a refused
   release does not wait for a reviewer, and writes the version, branch, starter, commit and the
   changes since the current `latest` into the run summary. Then `approve` waits for a reviewer in
   environment `npm-publish`. Read the changes before approving.
4. `publish` on `master` (environment `npm`) downloads the tarballs, checks them, publishes them and
   checks npm afterwards. Publish jobs of the whole repository run one at a time.
5. After a successful publish, `deploy-example` deploys the example site as before: one job builds
   it with read access only, another pushes it to GitHub Pages. For `latest`, `github-release`
   creates the tag `vX.Y.Z` on the built commit and a GitHub release with generated notes; a tag
   `vX.Y.Z` on another commit is refused. They are separate jobs: a failure in one does not undo
   the release.

Publishing uses npm Trusted Publishing; the repository holds no npm token. npm trusts one identity
for each package: this repository, `publish-npm-package.yml` and environment `npm`, allowed only to
`npm publish`. Environment `npm` allows only `master` and has no reviewers; approvals happen only in
`npm-publish`, which needs another person and refuses self-review. Administrators may skip the
wait, but still cannot publish alone: `publish.mjs` requires an approval by someone other than the
starter (rule 10). CI cannot change dist-tags; if
`latest` points at the wrong version, the npm owner moves it with 2FA.

## What the publish script refuses

[`publish.mjs`](../scripts/npm-publish/publish.mjs) reads the tarballs with the npm that publishes
them and publishes nothing when one check fails, naming the package and the rule:

1. `latest` with tarballs from another run;
2. a version that is not valid SemVer or does not match its tag (see the table);
3. a run that was not started by hand in this repository;
4. a `package.json` that steers npm: a top-level `tag`, `private`, or anything in `publishConfig`
   besides `access: public` and `registry: https://registry.npmjs.org/`;
5. a `repository.url` other than this repository, or a name outside `@onekeyfe/`;
6. a version that npm already has with other content (the same content is skipped, so a failed run
   can be re-run);
7. a version that npm has while the tag points elsewhere; a `latest` that would move back; a
   `latest` built from a commit older than the current `latest`'s `gitHead` (checked only once the current
   `latest` came from Trusted Publishing);
8. a package without Trusted Publishing, or no GitHub OIDC token (only `--dry-run` may skip this);
9. a `gitHead` other than the commit the run built;
10. `latest` started by a bot, approved by nobody other than its starters, or with tarballs other
    than the ones `preflight` checked.

A package that pins another package of this repository at its own version needs that version in
the same release or on npm. After publishing, the script checks npm every 15 seconds for up to 10
minutes: the version, its content, Trusted Publishing, provenance, the tag and the download; a test
version must not be `latest`.

## When something fails

- **`build` fails**: fix the branch and start a new run.
- **`publish` fails** (npm or network): click **Re-run failed jobs** in the run that failed. For a
  test version from a branch, re-run the branch's run, not the one on `master`. Versions already on
  npm with the same content are skipped. An approved `latest` keeps its approval, because
  `preflight` and `approve` keep their outputs; **Re-run all jobs** checks again and asks for a new
  approval.
- **Refused by rule 10**: ask another person to approve. If the starter approved, start the run
  again with **Run workflow**; the approver must not re-run it, because whoever re-runs counts as a
  starter.
- **Refused by rule 6 or 7**: npm already has this version from another build, or a higher
  `latest`. Bump the version, for example to `2.2.81-alpha.1` or `2.2.82`, and start a new run.
- **`deploy-example` fails**: the packages are on npm. Click **Re-run failed jobs**. Its `build` job
  retries the install for 15 minutes, because npm's CDN can serve the list of versions from before
  the release for a few minutes; its `deploy` job only publishes what `build` uploaded, and finds it
  for 7 days.
- **`github-release` fails or is skipped**: re-run the job; it skips a release that exists on the
  built commit. It refuses when the tag `vX.Y.Z` already points at another commit, because GitHub
  would keep that tag and show code that nobody approved: ask an administrator to check the tag
  against the commit in `gitHead` (`npm view @onekeyfe/cross-inpage-provider-core@X.Y.Z gitHead`)
  before anything moves it. When the job was skipped, create the release for that commit.

## New packages

npm needs a package to exist before it can trust a workflow for it, and creating a package needs
2FA:

1. The PR check fails for a package name that npm does not have, naming the package and its workflow.
2. The npm owner checks the name against the PR, and on an up-to-date `master` runs
   `trust.mjs create <package> --workflow publish-npm-package.yml` (see the top of
   [`trust.mjs`](../scripts/npm-publish/trust.mjs)). Do not copy commands from the PR's logs,
   comments or branch, and do not run `trust.mjs` on the PR branch. It publishes the placeholder
   `0.0.0` and configures Trusted Publishing.
3. Within 2 days the developer publishes a test version from the PR branch, which activates the
   configuration.

## Checks

`npm-publish-check` runs [`check.mjs`](../scripts/npm-publish/check.mjs) every day: the workflows
and package manifests, that every package exists on npm, environments `npm` and `npm-publish`, the
`master` approval rule, and that every version of the last 7 days since the first Trusted
Publishing version came from Trusted Publishing. Every PR runs the unit tests and
`check.mjs --files-only` in `test-lint`.

`scripts/npm-publish/` (except `config.mjs` and `config.test.mjs`) and
`.github/workflows/npm-publish.yml` are the same files as in
[hardware-js-sdk](https://github.com/OneKeyHQ/hardware-js-sdk). Change them there first, then copy
them here unchanged.
