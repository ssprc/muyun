#!/usr/bin/env node
"use strict";
/**
 * check.js — static validator for the mini-program sources (no dependencies).
 *
 *   node tools/preview/check.js [--root <miniprogram dir>]
 *
 * Errors (exit code 1):
 *   (1) every .json parses; app.json pages exist with .js/.wxml/.json;
 *       usingComponents targets exist with .js/.wxml/.json; tabBar/custom-tab-bar consistent
 *   (2) every .js parses as a script
 *   (3) every WXML parses and compiles (file:line:column on failure)
 *   (4) every bind / catch event handler of a template is defined in the owning .js;
 *       every {{ }} expression parses as JavaScript
 *   (6) every static src="/..." (and WXSS url(/...)) points to an existing file
 * Warnings (exit code stays 0):
 *   (4) free identifiers in {{ }} that are neither loop variables nor data fields
 *   (5) class names used in WXML without any rule in app.wxss + the page/component WXSS
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { loadProject, reachableWxss, listPages, readText, SKIP_DIRS } = require("./lib/project");
const { parse, compile, WxmlError } = require("./lib/wxml");

const HERE = __dirname;
const errors = [];
const warnings = [];
const err = (msg, file, line, column) => errors.push({ msg, file: file || "", line: line || 1, column: column || 1 });
const warn = (msg, file, line, column) => warnings.push({ msg, file: file || "", line: line || 1, column: column || 1 });
const fmt = (e) => `${e.file ? e.file + ":" + e.line + ":" + e.column + ": " : ""}${e.msg}`;

function walk(dir, rel, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return out;
  }
  for (const ent of entries) {
    if (ent.isDirectory()) {
      if (ent.name.startsWith(".") || SKIP_DIRS.has(ent.name)) continue;
      walk(path.join(dir, ent.name), rel + ent.name + "/", out);
    } else if (ent.isFile()) out.push(rel + ent.name);
  }
  return out;
}

/** Names that count as "defined" in a page/component script: `name(`, `name:` or `async name(`. */
function definedNames(src) {
  const names = new Set();
  const re = /(^|[^\w$.])(?:async\s+)?([A-Za-z_$][\w$]*)\s*(\(|:(?!:))/gm;
  let m;
  while ((m = re.exec(src))) names.add(m[2]);
  return names;
}
const KEYWORDS = new Set(["true", "false", "null", "undefined", "NaN", "Infinity", "typeof", "in", "of", "instanceof", "new", "void", "delete", "this", "Math", "JSON"]);

/** Best effort: top-level data keys, `setData({ "a.b": … })` roots and property names of a script. */
function dataFields(src) {
  const fields = new Set();
  const blockOf = (startIdx) => {
    // index of the "}" closing the object literal that starts at startIdx (strings aware)
    let depth = 0;
    let quote = null;
    for (let i = startIdx; i < src.length; i++) {
      const c = src[i];
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      // 行注释不算内容：对象字面量里常在字段前面写一行说明，注释里的引号、括号不能当真
      else if (c === "/" && src[i + 1] === "/") {
        const nl = src.indexOf("\n", i);
        i = nl < 0 ? src.length : nl;
        continue;
      } else if (c === "{" || c === "[" || c === "(") depth++;
      else if (c === ")" || c === "]") depth--;
      else if (c === "}") {
        depth--;
        if (depth === 0) return i;
      }
    }
    return -1;
  };
  const topLevelKeys = (block) => {
    // keys at brace depth 0 of an object-literal body (the opening brace is not included)
    let depth = 0;
    let quote = null;
    const keys = [];
    let lineStart = 0;
    for (let i = 0; i <= block.length; i++) {
      const c = block[i];
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = null;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "/" && block[i + 1] === "/") {
        // 同上：说明字段的那行注释划掉，不然紧跟在它后面的字段名会认不出来
        const nl = block.indexOf("\n", i);
        i = nl < 0 ? block.length : nl - 1;
        continue;
      } else if (c === "{" || c === "[" || c === "(") depth++;
      else if (c === "}" || c === "]" || c === ")") depth--;
      else if (depth === 0 && (c === "," || c === undefined)) {
        const seg = block.slice(lineStart, i).replace(/\/\/[^\n]*/g, "").trim();
        const km = /^(?:(\[[^\]]*\])|([A-Za-z_$][\w$]*)|"([^"]+)"|'([^']+)')\s*:/.exec(seg);
        if (km) keys.push((km[1] || km[2] || km[3] || km[4]).replace(/^[\[\]"']+|[\]\]"']+$/g, "").split(/[.\[]/)[0]);
        lineStart = i + 1;
      }
    }
    return keys;
  };
  const scan = (re) => {
    let m;
    while ((m = re.exec(src))) {
      const end = blockOf(m.index + m[0].length - 1);
      if (end > 0) for (const k of topLevelKeys(src.slice(m.index + m[0].length, end))) fields.add(k);
    }
  };
  scan(/\bdata\s*:\s*\{/g);
  scan(/\bproperties\s*:\s*\{/g);
  scan(/\bsetData\s*\(\s*\{/g);
  // utils/page.js 的 createPage 给每个页面的 data 都注入这几项（后四个来自 utils/layout.js），页面脚本里搜不到
  for (const k of ["theme", "footPad", "tabHeight", "sellInApp", "statusBarHeight"]) fields.add(k);
  return fields;
}

/**
 * Free identifiers of an expression, best effort (no parser available): identifiers that
 * are not property accesses, not string content, not object-literal keys, not arrow parameters.
 */
function freeIdentifiers(code) {
  const out = new Set();
  let quote = null;
  let prevSignificant = "";
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      quote = c;
      continue;
    }
    if (/[A-Za-z_$]/.test(c) && !/[\w$]/.test(code[i - 1] || "")) {
      let j = i;
      while (j < code.length && /[\w$]/.test(code[j])) j++;
      const name = code.slice(i, j);
      let k = j;
      while (k < code.length && /\s/.test(code[k])) k++;
      const isKey = code[k] === ":" && (prevSignificant === "{" || prevSignificant === "," || prevSignificant === ""); // object literal / template data key
      const isArrowParam = code[k] === "=" && code[k + 1] === ">";
      const isProperty = prevSignificant === ".";
      if (!isKey && !isArrowParam && !isProperty && !KEYWORDS.has(name)) out.add(name);
      prevSignificant = name;
      i = j - 1;
      continue;
    }
    if (!/\s/.test(c)) prevSignificant = c;
  }
  return out;
}

function cssClasses(files) {
  const names = new Set();
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file) || !fs.existsSync(file)) return; // follows @import like the build does
    seen.add(file);
    const css = readText(file).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) names.add(m[1]);
    for (const m of css.matchAll(/@import\s+["']([^"']+)["']/g)) visit(path.resolve(path.dirname(file), m[1]));
  };
  for (const file of files) visit(file);
  return names;
}

function checkJsonFile(rootDir, rel) {
  const text = readText(path.join(rootDir, rel));
  const { stripJsonLax } = require("./lib/project"); // DevTools tolerates comments/trailing commas
  try {
    JSON.parse(stripJsonLax(text));
  } catch (e) {
    // JSON Lines (one document per line) is a common seed-data format: accept it.
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const all = lines.length > 1 && lines.every((l) => {
      try {
        JSON.parse(stripJsonLax(l));
        return true;
      } catch (e2) {
        return false;
      }
    });
    if (!all) err(`does not parse: ${e.message}`, rel);
  }
}

function main() {
  const rootDir = process.argv.includes("--root") ? path.resolve(process.argv[process.argv.indexOf("--root") + 1]) : path.resolve(HERE, "..", "..", "miniprogram");
  if (!fs.existsSync(path.join(rootDir, "app.json"))) {
    console.error(`check: ${rootDir} has no app.json`);
    process.exit(2);
  }
  const project = loadProject(rootDir);
  for (const e of project.errors) err(e.message, e.file, e.line, e.column);
  for (const w of project.warnings) warn(w.message, w.file, w.line, w.column);

  // (1) every .json parses
  const allFiles = walk(rootDir, "", []);
  for (const rel of allFiles.filter((f) => f.endsWith(".json"))) checkJsonFile(rootDir, rel);
  if (!project.appJson) return report(rootDir);

  const appPages = listPages(project.appJson);
  for (const route of appPages) {
    const base = path.join(rootDir, route);
    for (const ext of [".js", ".wxml", ".json"]) if (!fs.existsSync(base + ext)) err(`page "${route}" is missing ${ext}`, route);
  }
  const customTab = project.appJson.tabBar && project.appJson.tabBar.custom;
  if (customTab) for (const ext of [".js", ".wxml", ".json"]) if (!fs.existsSync(path.join(rootDir, "custom-tab-bar", "index" + ext))) err(`tabBar.custom is true but custom-tab-bar/index${ext} is missing`, "custom-tab-bar/index");

  // (2) every .js parses as a script
  for (const rel of allFiles.filter((f) => f.endsWith(".js") && !f.endsWith(".d.ts"))) {
    try {
      new vm.Script(readText(path.join(rootDir, rel)), { filename: rel });
    } catch (e) {
      const line = /:(\d+)$/.exec(String(e.stack || "")) ? +RegExp.$1 : 1;
      err(`syntax error: ${e.message}`, rel, line);
    }
  }

  // (3) every WXML parses/compiles (the loader already did; parse errors are in project.errors)
  for (const wxmlFile of allFiles.filter((f) => f.endsWith(".wxml"))) {
    if (appPages.some((r) => r + ".wxml" === wxmlFile) || /^components\/|^custom-tab-bar\//.test(wxmlFile)) continue;
    try {
      parse(readText(path.join(rootDir, wxmlFile)), wxmlFile);
    } catch (e) {
      if (e instanceof WxmlError) err(e.reason, e.file, e.line, e.column);
      else throw e;
    }
  }

  const units = [...project.pages, ...Object.values(project.components)].filter((u) => u && u.tpl !== undefined);
  const byPath = new Map(units.map((u) => [u.path, u]));
  const appWxss = path.join(rootDir, "app.wxss");

  for (const unit of units) {
    const rel = unit.path;
    for (const w of unit.warnings || []) warn(w.message, w.file, w.line, w.column);
    if (!unit.info) continue;
    const jsFile = path.join(rootDir, rel + ".js");
    const src = fs.existsSync(jsFile) ? readText(jsFile) : "";
    if (!src) err(`${rel}.js is missing`, rel);
    const defined = definedNames(src);
    const fields = dataFields(src);
    const GLOBALS = new Set(["undefined", "NaN", "Infinity", "Math", "JSON", "true", "false", "null"]);

    // (4) handlers
    for (const h of unit.info.handlers) {
      if (!defined.has(h.name)) err(`handler "${h.name}" (bind${h.event}) is not defined in ${rel}.js`, `${rel}.wxml`, h.line, h.column);
    }
    // (4) expressions parse (compile already validated them); free identifiers → warnings
    for (const ex of unit.info.expressions) {
      const loop = new Set(ex.loop);
      if (ex.inTpl) continue; // <template> bodies have their own data scope: cannot know statically
      const free = freeIdentifiers(ex.code);
      const unknown = [...free].filter((n) => !loop.has(n) && !fields.has(n) && !GLOBALS.has(n));
      if (unknown.length) warn(`unknown identifier${unknown.length > 1 ? "s" : ""} in {{${ex.code}}}: ${unknown.join(", ")} (not a data field or loop variable)`, `${rel}.wxml`, ex.line, ex.column);
    }
    // (5) classes
    const css = cssClasses([appWxss, ...reachableWxss(unit, project)]);
    const missing = [...new Set(unit.info.classes)].filter((c) => !css.has(c));
    if (missing.length) warn(`class${missing.length > 1 ? "es" : ""} without a WXSS rule: ${missing.join(" ")}`, `${rel}.wxml`);
    // (6) static src="/..."
    for (const s of unit.info.srcs) {
      if (!fs.existsSync(path.join(rootDir, s.path))) err(`src="${s.path}" does not exist`, `${rel}.wxml`, s.line, s.column);
    }
  }

  // (6) static paths in JS and WXSS
  const STATIC = /["'`]((?:\/[\w\u4e00-\u9fa5\-.@+]+)+\.[A-Za-z0-9]{2,5})(?=["'`\s?#])/g;
  for (const rel of allFiles.filter((f) => f.endsWith(".js") && !f.endsWith(".d.ts"))) {
    const text = readText(path.join(rootDir, rel));
    for (const m of text.matchAll(STATIC)) if (!fs.existsSync(path.join(rootDir, m[1]))) err(`static path "${m[1]}" does not exist`, rel, text.slice(0, m.index).split("\n").length);
  }
  for (const rel of allFiles.filter((f) => f.endsWith(".wxss"))) {
    const text = readText(path.join(rootDir, rel));
    for (const m of text.matchAll(/url\(\s*['"]?(\/[\w\u4e00-\u9fa5\-.@/]+)['"]?\s*\)/g)) {
      if (!fs.existsSync(path.join(rootDir, m[1]))) err(`url(${m[1]}) does not exist`, rel, text.slice(0, m.index).split("\n").length);
    }
  }
  report(rootDir);
}

function report(rootDir) {
  console.log(`mini-program static check — ${rootDir}`);
  for (const e of errors) console.log(`ERROR   ${fmt(e)}`);
  for (const w of warnings) console.log(`warning ${fmt(w)}`);
  console.log(`\n${errors.length} error${errors.length === 1 ? "" : "s"}, ${warnings.length} warning${warnings.length === 1 ? "" : "s"}`);
  process.exit(errors.length ? 1 : 0);
}

main();
