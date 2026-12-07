#!/usr/bin/env node
"use strict";
/**
 * build.js — compile a WeChat mini-program into one self-contained browser preview.
 *
 *   node tools/preview/build.js                      # miniprogram/ -> tools/preview/out/
 *   node tools/preview/build.js --root <dir> --out <dir>
 *
 * Reads every source fresh from disk on each run. Output:
 *   out/index.html   runtime + compiled templates + page scripts + CSS, all inlined
 *   out/images/…     copy of miniprogram/images (so `/images/x.jpg` resolves)
 *   out/<path>       any other local file referenced by absolute path in the sources
 *
 * Exit code: 0 = built (warnings allowed), 1 = problems (missing files, WXML compile
 * errors — the preview is still written, broken pages show an error box), 2 = fatal.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { loadProject, buildBundle, buildCss, staticRefs, toPosix } = require("./lib/project");
const { selectorTagMap } = require("./lib/tags");

const HERE = __dirname;
const PROJECT_ROOT = path.resolve(HERE, "..", "..");

function parseArgs(argv) {
  const args = { root: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--root" || a === "--out") {
      if (!argv[i + 1]) throw new Error(`${a} needs a value`);
      args[a.slice(2)] = path.resolve(argv[i + 1]);
      i++;
    } else if (a === "-h" || a === "--help") {
      console.log("usage: node tools/preview/build.js [--root <miniprogram dir>] [--out <output dir>]");
      process.exit(0);
    } else throw new Error(`unknown option ${a}`);
  }
  return args;
}

/** lib/runtime/NN-name.js files, concatenated in order into one IIFE. */
function readRuntime() {
  const dir = path.join(HERE, "lib", "runtime");
  const files = fs.readdirSync(dir).filter((f) => /^\d\d-[\w-]+\.js$/.test(f)).sort();
  if (!files.length) throw new Error("lib/runtime is empty");
  const parts = files.map((f) => `// ───────────────────────── ${f} ─────────────────────────\n${fs.readFileSync(path.join(dir, f), "utf8")}`);
  return `(function () {\n"use strict";\n${parts.join("\n")}\n})();\n`;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** JSON that is safe inside a <script> element. */
function jsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** Recursive directory copy. (fs.cpSync crashes Node on some Windows/MSYS setups.) */
function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else if (ent.isFile()) fs.copyFileSync(s, d);
  }
}

const fmt = (e) => `${e.file ? e.file + ":" : ""}${e.line ? e.line + ":" + e.column + ": " : ""}${e.message}`;

function main() {
  const args = parseArgs(process.argv.slice(2));
  const rootDir = args.root || path.join(PROJECT_ROOT, "miniprogram");
  const outDir = args.out || path.join(HERE, "out");
  const started = Date.now();

  if (!fs.existsSync(path.join(rootDir, "app.json"))) {
    console.error(`build: ${rootDir} has no app.json (not a mini-program root)`);
    process.exit(2);
  }

  const project = loadProject(rootDir);
  const bundle = buildBundle(project);
  bundle.selectorTags = selectorTagMap(new Set(bundle.aliases));
  bundle.rootName = path.basename(rootDir);
  const appCss = buildCss(project);
  const runtime = readRuntime();
  new vm.Script(runtime, { filename: "runtime.js" }); // syntax check of the harness itself

  const shell = fs.readFileSync(path.join(HERE, "lib", "shell.html"), "utf8");
  if (/<\/style/i.test(appCss)) throw new Error("compiled WXSS contains '</style' and cannot be inlined");
  if (/<\/script/i.test(runtime)) throw new Error("runtime contains '</script' and cannot be inlined");
  const html = shell
    .replaceAll("__TITLE__", () => escapeHtml(`${bundle.rootName} · WeChat mini-program preview`))
    .replaceAll("__APP_CSS__", () => appCss)
    .replaceAll("__BUNDLE__", () => jsonForScript(bundle))
    .replaceAll("__RUNTIME__", () => runtime);

  // Write a clean output directory.
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "index.html"), html, "utf8");

  // Static files: the whole images/ directory, then anything else referenced by absolute path.
  const copied = [];
  const imagesDir = path.join(rootDir, "images");
  if (fs.existsSync(imagesDir)) {
    copyDir(imagesDir, path.join(outDir, "images"));
    copied.push(`images/ (${project.images.length} files)`);
  }
  for (const ref of staticRefs(project)) {
    const dest = path.join(outDir, ref.ref);
    if (fs.existsSync(dest)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(ref.abs, dest);
    copied.push(`${ref.ref}  (from ${ref.from})`);
  }

  // ── summary ──
  const tab = (r) => (project.tabRoutes && project.tabRoutes.has(r) ? " [tab]" : "");
  console.log(`WeChat mini-program preview — build (${Date.now() - started} ms)`);
  console.log(`  root : ${rootDir}`);
  console.log(`  out  : ${path.join(outDir, "index.html")} (${(html.length / 1024).toFixed(0)} KB, ${Object.keys(bundle.modules).length} modules, ${(appCss.length / 1024).toFixed(0)} KB WXSS)`);
  console.log(`  pages (${project.pages.length}):`);
  for (const p of project.pages) console.log(`    - ${p.path}${tab(p.path)}${p.tpl ? "" : "  (no compiled template)"}`);
  const comps = Object.entries(project.components).filter(([, c]) => c && !c.loading && c.tpl);
  console.log(`  components (${comps.length}): ${comps.map(([p]) => p).join(", ") || "none"}`);
  console.log(`  tab bar: ${project.appJson.tabBar && project.appJson.tabBar.custom ? "custom (overlay, full page height)" : project.appJson.tabBar && project.appJson.tabBar.list ? "native-style" : "none"}`);
  console.log(`  static files copied: ${copied.length ? copied.join("; ") : "none"}`);
  console.log(`  errors: ${project.errors.length}, warnings: ${project.warnings.length}`);
  for (const e of project.errors) console.log(`  ERROR   ${fmt(e)}`);
  for (const p of [...project.pages, ...Object.values(project.components)]) {
    for (const w of p && p.warnings ? p.warnings : []) console.log(`  warning ${fmt(w)}`);
  }
  for (const w of project.warnings) console.log(`  warning ${fmt(w)}`);
  console.log(`  serve: python -I -m http.server 8771 --bind 127.0.0.1 --directory "${toPosix(outDir)}"`);
  process.exit(project.errors.length ? 1 : 0);
}

try {
  main();
} catch (e) {
  console.error(`build failed: ${e && e.stack ? e.stack : e}`);
  process.exit(2);
}
