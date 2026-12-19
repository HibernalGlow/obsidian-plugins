#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pluginsDir = path.join(rootDir, "plugins");

const targets = process.argv.slice(2).filter((arg) => arg !== "--");
const pluginDirs = fs
  .readdirSync(pluginsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .filter((name) => targets.length === 0 || targets.includes(name))
  .sort();

if (pluginDirs.length === 0) {
  console.error("No matching plugin directories found.");
  process.exit(1);
}

let hasError = false;
const fail = (plugin, msg) => {
  console.error(`[FAIL] ${plugin}: ${msg}`);
  hasError = true;
};

for (const dirName of pluginDirs) {
  const dir = path.join(pluginsDir, dirName);
  const manifestPath = path.join(dir, "manifest.json");
  const pkgPath = path.join(dir, "package.json");
  const versionsPath = path.join(dir, "versions.json");
  const mainPath = path.join(dir, "main.js");

  for (const required of [manifestPath, pkgPath, versionsPath, mainPath]) {
    if (!fs.existsSync(required)) {
      fail(dirName, `missing required file ${path.basename(required)}`);
    }
  }
  if (hasError) continue;

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const versions = JSON.parse(fs.readFileSync(versionsPath, "utf8"));

  if (manifest.id !== dirName) {
    fail(dirName, `manifest.id (${manifest.id}) must match directory name (${dirName})`);
  }
  if (pkg.version !== manifest.version) {
    fail(dirName, `package.json version (${pkg.version}) !== manifest.json version (${manifest.version})`);
  }
  if (versions[manifest.version] !== manifest.minAppVersion) {
    fail(
      dirName,
      `versions.json["${manifest.version}"] (${versions[manifest.version]}) !== manifest.minAppVersion (${manifest.minAppVersion})`
    );
  }

  const assets = pkg.obsidianPlugin?.assets ?? ["manifest.json", "main.js"];
  for (const asset of assets) {
    if (!fs.existsSync(path.join(dir, asset))) {
      fail(dirName, `declared asset missing: ${asset}`);
    }
  }

  const marketPath = path.join(dir, "market.json");
  if (fs.existsSync(marketPath)) {
    try {
      const market = JSON.parse(fs.readFileSync(marketPath, "utf8"));
      if (!/^[\w.-]+\/[\w.-]+$/.test(market.repo || "")) {
        fail(dirName, "market.json repo must be owner/name");
      }
      if (!/^[\w.-]+$/.test(market.branch || "")) {
        fail(dirName, "market.json branch is invalid");
      }
      for (const file of ["README.md", "LICENSE"]) {
        if (!fs.existsSync(path.join(dir, file))) fail(dirName, `market plugin missing ${file}`);
      }
      if (!manifest.author || manifest.author === "Local") {
        fail(dirName, "market plugin needs a real manifest.author");
      }
      if (!manifest.description || manifest.description.length > 250) {
        fail(dirName, "market plugin description must be 1-250 characters");
      }
    } catch (err) {
      fail(dirName, `invalid market.json: ${err.message}`);
    }
  }

  try {
    execFileSync(process.execPath, ["--check", mainPath], { stdio: "pipe" });
  } catch (err) {
    fail(dirName, `syntax check failed for main.js:\n${err.stderr?.toString() || err.message}`);
  }

  if (!hasError) {
    console.log(`[OK] ${dirName}@${manifest.version} (minAppVersion ${manifest.minAppVersion})`);
  }
}

if (hasError) {
  process.exit(1);
}
console.log(`Validated ${pluginDirs.length} plugin(s) successfully.`);
