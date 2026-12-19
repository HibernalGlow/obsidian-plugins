#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pluginsDir = path.join(rootDir, "plugins");
const distRoot = path.join(rootDir, "dist", "market");

const argv = process.argv.slice(2).filter((arg) => arg !== "--");
const flags = new Set();
let pluginId;
let remote;
let outRoot = distRoot;

for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === "--push") {
    flags.add("push");
  } else if (arg === "--remote" && argv[i + 1]) {
    remote = argv[++i];
  } else if (arg === "--out" && argv[i + 1]) {
    outRoot = path.resolve(argv[++i]);
  } else if (arg.startsWith("--")) {
    console.error(`Unknown option: ${arg}`);
    process.exit(1);
  } else if (!pluginId) {
    pluginId = arg;
  } else {
    console.error(`Unexpected argument: ${arg}`);
    process.exit(1);
  }
}

if (!pluginId) {
  console.error("Usage: node scripts/publish-market-plugin.mjs <plugin-id> [--push] [--remote <url>] [--out <dir>]");
  process.exit(1);
}

const srcDir = path.join(pluginsDir, pluginId);
const fail = (message) => {
  console.error(`[MARKET FAIL] ${pluginId}: ${message}`);
  process.exit(1);
};

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

if (!fs.existsSync(srcDir)) fail(`plugin directory not found: ${srcDir}`);
const marketPath = path.join(srcDir, "market.json");
if (!fs.existsSync(marketPath)) fail("market.json is required (repo, branch, license, author)");
for (const required of ["manifest.json", "package.json", "versions.json", "main.js", "README.md", "LICENSE"]) {
  if (!fs.existsSync(path.join(srcDir, required))) fail(`missing required file: ${required}`);
}

const market = readJson(marketPath);
const manifest = readJson(path.join(srcDir, "manifest.json"));
const pkg = readJson(path.join(srcDir, "package.json"));
const versions = readJson(path.join(srcDir, "versions.json"));

if (!/^[\w.-]+\/[\w.-]+$/.test(market.repo || "")) fail("market.json repo must be owner/name");
if (!/^[\w.-]+$/.test(market.branch || "")) fail("market.json branch is invalid");
if (manifest.id !== pluginId) fail(`manifest.id (${manifest.id}) must match plugin directory`);
if (manifest.version !== pkg.version) fail("manifest.version must match package.json version");
if (versions[manifest.version] !== manifest.minAppVersion) fail("versions.json must map manifest.version to minAppVersion");
if (!manifest.author || manifest.author === "Local") fail("manifest.author must be a real author before publishing");
if (!manifest.description || manifest.description.length > 250) fail("manifest.description is required and must be at most 250 characters");
if (manifest.authorUrl && !/^https?:\/\//.test(manifest.authorUrl)) fail("manifest.authorUrl must be an http(s) URL");

const assets = [...new Set(pkg.obsidianPlugin?.assets ?? ["manifest.json", "main.js"])];
for (const required of ["manifest.json", "main.js"]) {
  if (!assets.includes(required)) fail(`package.json obsidianPlugin.assets must include ${required}`);
}
for (const asset of assets) {
  if (asset === "data.json") fail("data.json must never be published");
  if (!fs.existsSync(path.join(srcDir, asset))) fail(`declared asset missing: ${asset}`);
}

const outDir = path.join(outRoot, pluginId);
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const files = [...new Set([...assets, "versions.json", "README.md", "LICENSE"])];
for (const file of files) {
  fs.copyFileSync(path.join(srcDir, file), path.join(outDir, file));
}
fs.writeFileSync(
  path.join(outDir, ".gitignore"),
  ["node_modules/", ".DS_Store", "*.log", ".env", ".env.*", "data.json", ""].join("\n")
);

const git = (args, options = {}) =>
  execFileSync("git", args, { cwd: outDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options });

const sourceRef = (() => {
  try {
    const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: rootDir, encoding: "utf8" }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain", "--", `plugins/${pluginId}`], { cwd: rootDir, encoding: "utf8" }).trim();
    return `${sha}${dirty ? " (working tree uncommitted)" : ""}`;
  } catch {
    return "unknown";
  }
})();

const authorName = process.env.MARKET_GIT_NAME || market.author;
const authorEmail = process.env.MARKET_GIT_EMAIL || `${market.author}@users.noreply.github.com`;
const branch = market.branch || "main";

try {
  git(["init", "-b", branch]);
  git(["add", "-A"]);
  git(
    [
      "-c", `user.name=${authorName}`,
      "-c", `user.email=${authorEmail}`,
      "commit", "-m", `release: ${pluginId} v${manifest.version}\n\nMirrored from monorepo ${sourceRef} at plugins/${pluginId}.`,
    ]
  );
  git(["-c", `user.name=${authorName}`, "-c", `user.email=${authorEmail}`, "tag", "-a", manifest.version, "-m", `${pluginId} v${manifest.version}`]);
} catch (err) {
  fail(`git snapshot failed: ${(err.stderr || err.message).toString().trim()}`);
}

const token = process.env.MARKET_SYNC_TOKEN;
let pushRemote = remote;
if (!pushRemote && flags.has("push") && token) {
  pushRemote = `https://x-access-token:${token}@github.com/${market.repo}.git`;
}

if (flags.has("push")) {
  if (!pushRemote) fail("--push requires --remote, MARKET_SYNC_TOKEN, or both");
  const redact = (text) => (token ? text.replaceAll(token, "***") : text);
  try {
    git(["push", "--force", pushRemote, `HEAD:refs/heads/${branch}`]);
    git(["push", "--force", pushRemote, `refs/tags/${manifest.version}`]);
  } catch (err) {
    fail(`git push failed: ${redact((err.stderr || err.message).toString().trim())}`);
  }
  console.log(`[MARKET PUSHED] ${pluginId}@${manifest.version} -> ${market.repo} (${branch}, tag ${manifest.version})`);
} else {
  console.log(`[MARKET READY] ${pluginId}@${manifest.version} -> ${outDir}`);
}

console.log(`  repo: ${market.repo}`);
console.log(`  branch: ${branch}`);
console.log(`  tag: ${manifest.version}`);
console.log(`  files: ${files.join(", ")}`);
console.log(`  source: ${sourceRef}`);
