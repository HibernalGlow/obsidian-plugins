#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pluginsDir = path.join(rootDir, "plugins");
const defaultVault = process.env.OBSIDIAN_VAULT_PATH || "/Users/glow/Base/Notes/Obsidian";

const args = process.argv.slice(2).filter((arg) => arg !== "--");
let vaultPath = defaultVault;
const targets = [];

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--vault" && args[i + 1]) {
    vaultPath = path.resolve(args[++i]);
  } else {
    targets.push(args[i]);
  }
}

const vaultPluginsDir = path.join(vaultPath, ".obsidian", "plugins");
if (!fs.existsSync(vaultPluginsDir)) {
  console.error(`Vault plugins directory not found: ${vaultPluginsDir}`);
  process.exit(1);
}

const pluginDirs = fs
  .readdirSync(pluginsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => targets.length === 0 || targets.includes(name))
  .sort();

if (pluginDirs.length === 0) {
  console.error("No matching plugins to deploy.");
  process.exit(1);
}

for (const pluginId of pluginDirs) {
  const srcDir = path.join(pluginsDir, pluginId);
  const pkg = JSON.parse(fs.readFileSync(path.join(srcDir, "package.json"), "utf8"));
  const assets = pkg.obsidianPlugin?.assets ?? ["manifest.json", "main.js"];
  const destDir = path.join(vaultPluginsDir, pluginId);

  fs.mkdirSync(destDir, { recursive: true });
  for (const asset of assets) {
    if (asset === "data.json") continue;
    const srcFile = path.join(srcDir, asset);
    const destFile = path.join(destDir, asset);
    fs.copyFileSync(srcFile, destFile);
  }
  console.log(`[DEPLOYED] ${pluginId}@${pkg.version} -> ${destDir} (${assets.join(", ")})`);
}
