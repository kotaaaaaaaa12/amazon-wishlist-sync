// Build the React dashboard into public/.
//
// The PNG icons are committed only under public/ (they are binary, so they
// are not duplicated under web/public/). Vite's emptyOutDir would delete
// them, so preserve them across the build and restore them afterwards.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const icons = ["apple-touch-icon.png", "icon-512.png"];
const saved = new Map();
for (const name of icons) {
  const path = join(root, "public", name);
  if (existsSync(path)) saved.set(name, readFileSync(path));
}
if (saved.size !== icons.length) {
  console.error("Missing committed icon(s) in public/; aborting build.");
  process.exit(1);
}

for (const [bin, args] of [
  ["tsc", ["-p", "web/tsconfig.json"]],
  ["vite", ["build", "web"]],
]) {
  const result = spawnSync(join(root, "node_modules", ".bin", bin), args, {
    cwd: root,
    stdio: "inherit",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

for (const [name, data] of saved) {
  writeFileSync(join(root, "public", name), data);
}
