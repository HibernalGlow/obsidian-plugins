#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pluginsDir = path.join(rootDir, "plugins");
const distRoot = path.join(rootDir, "dist");

const targets = process.argv.slice(2).filter((arg) => arg !== "--");
const pluginDirs = fs
  .readdirSync(pluginsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => targets.length === 0 || targets.includes(name))
  .sort();

if (pluginDirs.length === 0) {
  console.error("No matching plugins to package.");
  process.exit(1);
}

for (const pluginId of pluginDirs) {
  const srcDir = path.join(pluginsDir, pluginId);
  const pkg = JSON.parse(fs.readFileSync(path.join(srcDir, "package.json"), "utf8"));
  const assets = pkg.obsidianPlugin?.assets ?? ["manifest.json", "main.js"];
  const outDir = path.join(distRoot, pluginId);

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const releaseFiles = [...new Set([...assets, "versions.json"])];
  for (const file of releaseFiles) {
    const srcFile = path.join(srcDir, file);
    if (fs.existsSync(srcFile)) {
      fs.copyFileSync(srcFile, path.join(outDir, file));
    }
  }
  console.log(`[PACKAGED] ${pluginId}@${pkg.version} -> ${outDir} (${releaseFiles.join(", ")})`);
}
