// Repository-specific settings for publish.mjs, check.mjs and trust.mjs.
// Other repositories copy scripts/npm-publish/ and replace only this file.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const release = "(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)";

// Every public package that lerna.json lists. The root package.json has no
// workspaces: lerna bootstrap installs and links the packages.
async function lernaPackages(root) {
  const { packages: patterns = [] } = JSON.parse(await readFile(join(root, "lerna.json"), "utf8"));
  const found = [];
  for (const pattern of patterns) {
    if (!/^[\w.-]+(\/\*)+$/.test(pattern)) throw new Error(`Unsupported lerna.json pattern: ${pattern}`);
    const [base, ...stars] = pattern.split("/");
    let directories = [base];
    for (let depth = 0; depth < stars.length; depth += 1) {
      const next = [];
      for (const directory of directories) {
        for (const entry of await readdir(join(root, directory), { withFileTypes: true })) {
          // As lerna: no node_modules and no dot directories, such as the
          // .next that next build writes into packages/example.
          if (entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith(".")) {
            next.push(join(directory, entry.name));
          }
        }
      }
      directories = next;
    }
    found.push(...directories);
  }
  const packages = [];
  for (const directory of [...new Set(found)].sort()) {
    const manifestPath = join(directory, "package.json");
    let manifest;
    try {
      manifest = JSON.parse(await readFile(join(root, manifestPath), "utf8"));
    } catch (error) {
      if (error?.code === "ENOENT") continue;
      throw error;
    }
    if (manifest.private !== true) packages.push({ name: manifest.name, manifestPath, manifest });
  }
  return packages;
}

export default {
  repository: "OneKeyHQ/cross-inpage-provider",
  defaultBranch: "master",
  // The only GitHub environment npm trusts.
  environment: "npm",
  // Rule 10: latest waits for someone other than the person who started the
  // run to approve it in this environment.
  approval: { environment: "npm-publish", tags: ["latest"] },
  registry: "https://registry.npmjs.org/",
  // Where check.mjs sends the npm owner to create a new package.
  releaseDoc: "docs/npm-release.md (New packages)",
  // Rule 5: every published package name matches this in full. Names end up in
  // commands that the npm owner copies, so they may hold no shell syntax.
  packageName: /^@onekeyfe\/[a-z0-9][a-z0-9._-]*$/,
  // trust.mjs publishes this version, with latest, to create a package before
  // its first release. Every later release and test version is higher.
  placeholderVersion: "0.0.0",
  // Test versions: X.Y.Z- and a prerelease that starts with a letter, for
  // example 2.2.81-alpha.0. publish.mjs also requires valid SemVer.
  testVersion: new RegExp(`^${release}-[a-zA-Z][0-9A-Za-z-]*(\\.[0-9A-Za-z-]+)*$`),
  // Parallel test lines move test tags back; the run summary says so. latest
  // never moves back.
  testTagsMayMoveBack: true,
  // Each caller workflow is the file npm trusts for its packages. The build job
  // gives every test version next; verify is only for /verify step 3, whose
  // throwaway branch sets it, so that a test of the publishing flow moves
  // neither latest nor next.
  workflows: {
    "publish-npm-package.yml": {
      stableVersion: new RegExp(`^${release}$`),
      testTags: ["next", "verify"],
      packages: lernaPackages,
    },
  },
};
