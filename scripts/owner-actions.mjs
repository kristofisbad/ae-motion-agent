import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";

/**
 * Loads pinned owner-action JSX bundles. When the sibling source repo exists,
 * reads the exact pinned commit via `git -C <repo> show <commit>:<path>` so
 * the working tree state does not matter, and verifies it matches the committed
 * ES3-linted snapshot under `apps/ae-panel/jsx/owner-actions/`.
 */
export async function loadOwnerActionBundles(root, bundles, options = {}) {
  const snapshotDir = resolve(root, "apps/ae-panel/jsx/owner-actions");
  const sync = options.sync === true;
  if (sync) await mkdir(snapshotDir, { recursive: true });
  const parts = [];
  for (const bundle of bundles) {
    if (!/^[0-9a-f]{40}$/.test(bundle.commit))
      throw new Error(`Owner action "${bundle.id}" must pin a full 40-char commit hash.`);
    const repoPath = resolve(root, "..", bundle.repo);
    const hasRepo = existsSync(resolve(repoPath, ".git"));
    for (const file of bundle.files) {
      const snapshotPath = resolve(snapshotDir, basename(file));
      let source;
      if (hasRepo) {
        source = execFileSync("git", ["-C", repoPath, "show", `${bundle.commit}:${file}`], {
          encoding: "utf8",
          maxBuffer: 10 * 1024 * 1024
        });
        if (sync) {
          await writeFile(snapshotPath, source, "utf8");
        } else {
          const snapshot = await readFile(snapshotPath, "utf8");
          if (snapshot !== source)
            throw new Error(
              `Owner action snapshot ${basename(file)} does not match ${bundle.repo}@${bundle.commit}:${file}.`
            );
        }
      } else {
        source = await readFile(snapshotPath, "utf8");
      }
      if (/[^\x00-\x7f]/.test(source))
        throw new Error(`Owner action ${bundle.id} (${file}) must be pure ASCII.`);
      parts.push(`// Owner action bundle: ${bundle.id}@${bundle.commit} (${file})\n${source}`);
    }
  }
  return parts.join("\n");
}
