"use strict";
/**
 * Reads a mini-program source tree and produces everything the preview needs.
 * Every call re-reads the files from disk (nothing is cached between builds).
 *
 * Individual problems never throw: they are collected in `project.errors` /
 * `project.warnings` with file positions, and the affected page/component gets a
 * placeholder at runtime. Only a missing/unparseable app.json is fatal for the loader.
 */
const fs = require("fs");
const path = require("path");
const wxml = require("./wxml");
const css = require("./css");
const tags = require("./tags");

const SKIP_DIRS = new Set(["cloudfunctions", "node_modules", ".git"]);
const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".gif", ".svg", ".webp", ".bmp", ".ico"]);
const COMPONENT_EXTS = ["js", "json", "wxml", "wxss"];
/** Matches `"/some/path.ext"` in JS/WXML (absolute path with a file extension). */
const STATIC_REF_RE = /["'`]((?:\/[\w\u4e00-\u9fa5\-.@+]+)+\.[A-Za-z0-9]{2,5})(?=["'`\s?#])/g;

const toPosix = (p) => p.split(path.sep).join("/");

function readText(file) {
  return fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
}

/** WeChat's DevTools tolerates comments and trailing commas in .json files; so do we. */
function stripJsonLax(text) {
  let out = "";
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < n && text[j] !== ch) {
        if (text[j] === "\\") j++;
        j++;
      }
      out += text.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (ch === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i);
      i = end < 0 ? n : end;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? n : end + 2;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < n && /\s/.test(text[j])) j++;
      if (text[j] === "}" || text[j] === "]") {
        i++;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return out;
}

function readJson(file) {
  if (!fs.existsSync(file)) return { ok: false, missing: true, error: "not found" };
  const text = readText(file);
  try {
    return { ok: true, data: JSON.parse(stripJsonLax(text)) };
  } catch (e) {
    const line = (text.slice(0, Math.max(0, /position (\d+)/.exec(e.message) ? +RegExp.$1 : 0)).match(/\n/g) || []).length + 1;
    return { ok: false, missing: false, error: `${e.message} (line ${line})` };
  }
}

function addProblem(list, message, file, line, column) {
  list.push({ message, file: file || "", line: line || 1, column: column || 1 });
}

/** app.json `pages` plus the pages of every sub-package (`subPackages`/`subpackages`). */
function listPages(appJson) {
  const routes = [];
  for (const p of (Array.isArray(appJson.pages) ? appJson.pages : [])) if (typeof p === "string") routes.push(p);
  for (const key of ["subPackages", "subpackages"]) {
    for (const pack of appJson[key] || []) {
      for (const p of pack.pages || []) routes.push(`${String(pack.root).replace(/\/$/, "")}/${p}`);
    }
  }
  return routes;
}

function collectModules(dir, rel, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return;
  }
  for (const ent of entries) {
    if (ent.isDirectory()) {
      if (ent.name.startsWith(".") || SKIP_DIRS.has(ent.name)) continue;
      collectModules(path.join(dir, ent.name), rel + ent.name + "/", out);
    } else if (ent.isFile()) {
      const ext = path.extname(ent.name);
      if ((ext === ".js" && !ent.name.endsWith(".d.ts")) || ext === ".json") {
        out[rel + ent.name] = readText(path.join(dir, ent.name));
      }
    }
  }
}

function listImages(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && IMAGE_EXT.has(path.extname(e.name).toLowerCase()))
    .map((e) => e.name)
    .sort();
}

/**
 * Turn a `usingComponents` reference into a root-relative path without extension.
 * Tries page-relative first (WeChat's rule for relative refs), then root-relative
 * (absolute refs and npm-style `miniprogram_npm/...` refs).
 */
function componentPath(project, ref, fromDir) {
  const r = String(ref == null ? "" : ref).trim();
  if (!r) return null;
  if (/^(plugin|dynamicLib|private):/i.test(r)) return null;
  const strip = (p) => p.replace(/\.(js|json|wxml|wxss)$/, "");
  const candidates = r.startsWith("/")
    ? [path.join(project.rootDir, r)]
    : [path.resolve(fromDir, r), path.join(project.rootDir, r)];
  for (const c of candidates) {
    const base = strip(c);
    if (fs.existsSync(base + ".js") && fs.existsSync(base + ".wxml")) return toPosix(path.relative(project.rootDir, base));
  }
  return null;
}

function loadComponent(project, compPath, globalComps, isTabBar) {
  // Register a truthy placeholder before recursing so circular usingComponents cannot loop.
  if (project.components[compPath]) return project.components[compPath];
  project.components[compPath] = { path: compPath, loading: true };
  const base = path.join(project.rootDir, compPath);
  const unit = loadUnit(project, base, compPath, "component", globalComps);
  unit.isTabBar = !!isTabBar;
  project.components[compPath] = unit;
  return unit;
}

function loadUnit(project, base, relPath, kind, globalComps) {
  const unit = {
    kind,
    path: relPath,
    dir: path.posix.dirname(relPath),
    files: {},
    json: null,
    compMap: {},
    tpl: null,
    info: null,
    wxssFile: null,
    wxmlFile: null,
    warnings: [],
  };
  for (const ext of COMPONENT_EXTS) unit.files[ext] = fs.existsSync(base + "." + ext);
  const missing = ["js", "json", "wxml"].filter((e) => !unit.files[e]);
  if (missing.length) {
    addProblem(project.errors, `${kind} "${relPath}" is missing ${missing.map((e) => "." + e).join(", ")}`, relPath);
  }
  if (unit.files.json) {
    const r = readJson(base + ".json");
    if (r.ok) unit.json = r.data;
    else addProblem(project.errors, `${relPath}.json does not parse: ${r.error}`, relPath + ".json");
  }

  // Component aliases visible to this template: global usingComponents, overridden by the unit's own.
  const using = Object.assign({}, globalComps, (unit.json && unit.json.usingComponents) || {});
  for (const [alias, ref] of Object.entries(using)) {
    const compPath = componentPath(project, ref, path.dirname(base));
    if (!compPath) {
      addProblem(project.warnings, `${kind} "${relPath}": usingComponents "${alias}" -> "${ref}" does not resolve to a component (plugin:// is not supported)`, relPath);
      continue;
    }
    const comp = loadComponent(project, compPath, globalComps, false);
    if (comp) unit.compMap[alias] = compPath;
  }

  if (unit.files.wxml) {
    const file = base + ".wxml";
    unit.wxmlFile = file;
    try {
      const ast = wxml.parse(readText(file), relPath + ".wxml");
      const res = wxml.compile(ast.root, { file: relPath + ".wxml", components: new Set(Object.keys(using)) });
      unit.tpl = res.code;
      unit.info = res.info;
      unit.warnings = ast.warnings.concat(res.warnings);
    } catch (e) {
      if (!(e instanceof wxml.WxmlError)) throw e;
      addProblem(project.errors, e.message, e.file, e.line, e.column);
    }
  }
  if (unit.files.wxss) unit.wxssFile = base + ".wxss";
  return unit;
}

function loadProject(rootDir) {
  const project = {
    rootDir,
    appJson: null,
    pages: [],
    pageByRoute: {},
    components: {},
    customTabBar: null,
    modules: {},
    images: [],
    warnings: [],
    errors: [],
  };
  project.rel = (abs) => toPosix(path.relative(rootDir, abs));

  collectModules(rootDir, "", project.modules);
  project.images = listImages(path.join(rootDir, "images"));

  const app = readJson(path.join(rootDir, "app.json"));
  if (!app.ok) {
    addProblem(project.errors, app.missing ? "app.json not found" : `app.json does not parse: ${app.error}`, "app.json");
    return project;
  }
  project.appJson = app.data;
  if (!Array.isArray(project.appJson.pages) || !project.appJson.pages.length) {
    addProblem(project.errors, 'app.json has no "pages" array', "app.json");
  }

  const globalComps = project.appJson.usingComponents || {};
  const tabBar = project.appJson.tabBar || {};
  const tabRoutes = new Set((tabBar.list || []).map((t) => t.pagePath));
  project.tabRoutes = tabRoutes;

  const seen = new Set();
  for (const route of listPages(project.appJson)) {
    if (seen.has(route)) {
      addProblem(project.warnings, `page "${route}" is listed more than once in app.json`, "app.json");
      continue;
    }
    seen.add(route);
    const page = loadUnit(project, path.join(rootDir, route), route, "page", globalComps);
    page.isTab = tabRoutes.has(route);
    page.title = (page.json && page.json.navigationBarTitleText) || "";
    project.pages.push(page);
    project.pageByRoute[route] = page;
  }
  for (const t of tabBar.list || []) {
    if (!project.pageByRoute[t.pagePath]) addProblem(project.errors, `tabBar.list entry "${t.pagePath}" is not in app.json pages`, "app.json");
  }
  if (tabBar.custom) {
    const custom = path.join(rootDir, "custom-tab-bar", "index");
    if (!fs.existsSync(custom + ".js") || !fs.existsSync(custom + ".wxml")) {
      addProblem(project.errors, 'tabBar.custom is true but custom-tab-bar/index.(js|wxml) is missing', "custom-tab-bar/index");
    } else {
      project.customTabBar = loadComponent(project, "custom-tab-bar/index", globalComps, true);
    }
  }
  return project;
}

/** All custom component aliases used anywhere (for `nav { … }` type selectors in app.wxss). */
function allAliases(project) {
  const set = new Set();
  for (const unit of [...project.pages, ...Object.values(project.components)]) {
    if (unit) for (const alias of Object.keys(unit.compMap)) set.add(alias);
  }
  return set;
}

/** Component WXSS files reachable from a unit (the unit's own plus nested components). */
function reachableWxss(unit, project) {
  const out = [];
  const seen = new Set();
  (function walk(u) {
    if (!u || seen.has(u.path)) return;
    seen.add(u.path);
    if (u.wxssFile) out.push(u.wxssFile);
    for (const p of Object.values(u.compMap)) walk(project.components[p]);
  })(unit);
  return out;
}

function buildCss(project) {
  const everyAlias = allAliases(project);
  const chunks = [];
  const emit = (file, relFile, aliases, host) => {
    if (!fs.existsSync(file)) return;
    const text = css.processWxss(readText(file), {
      file,
      relFile,
      rootDir: project.rootDir,
      aliases: aliases || new Set(),
      host: host || null,
      warnings: project.warnings,
    });
    if (text.trim()) chunks.push(`/* ===== ${relFile} ===== */\n${text}`);
  };

  // Host nodes of custom components behave like <view> (WeChat's default `display: block`).
  const hostTags = [...everyAlias].map((a) => "wx-" + a);
  chunks.push(`/* ===== harness: component host nodes ===== */\n${hostTags.length ? hostTags.join(", ") + " { display: block; }" : ""}`);

  emit(path.join(project.rootDir, "app.wxss"), "app.wxss", everyAlias, null);
  for (const page of project.pages) emit(page.wxssFile, page.path + ".wxss", new Set(Object.keys(page.compMap)), null);
  for (const comp of Object.values(project.components)) {
    if (!comp) continue;
    emit(comp.wxssFile, comp.path + ".wxss", new Set(Object.keys(comp.compMap)), `[is="${comp.path}"]`);
  }
  return chunks.join("\n\n");
}

/** Absolute local paths referenced statically in JS / WXML (to be copied into out/). */
function staticRefs(project) {
  const refs = new Map();
  for (const [id, src] of Object.entries(project.modules)) {
    if (!id.endsWith(".js")) continue;
    for (const m of src.matchAll(STATIC_REF_RE)) refs.set(m[1], id);
  }
  for (const unit of [...project.pages, ...Object.values(project.components)]) {
    if (!unit || !unit.wxmlFile) continue;
    for (const m of readText(unit.wxmlFile).matchAll(STATIC_REF_RE)) refs.set(m[1], unit.path + ".wxml");
  }
  const found = [];
  for (const [ref, from] of refs) {
    const abs = path.resolve(project.rootDir, "." + ref);
    if (!abs.startsWith(project.rootDir + path.sep) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    found.push({ ref, abs, from });
  }
  return found;
}

// 预览器不实现云开发，永远跑本地演示。仓库切到云端模式（USE_MOCK = false）之后，这里把配置按演示模式打包
const CONFIG_MODULE = "utils/config.js";

function buildBundle(project) {
  const modules = { ...project.modules };
  if (modules[CONFIG_MODULE]) {
    modules[CONFIG_MODULE] += "\nmodule.exports.USE_MOCK = true; // 预览器没有云开发，固定用本地演示\n";
  }
  const bundle = {
    generatedAt: new Date().toISOString(),
    appJson: project.appJson,
    pages: {},
    components: {},
    customTabBar: null,
    modules,
    images: project.images,
    aliases: [...allAliases(project)],
    buildErrors: project.errors.map((e) => `${e.file}:${e.line}:${e.column}: ${e.message}`),
    buildWarnings: project.warnings.map((e) => (e.file ? `${e.file}:${e.line}:${e.column}: ` : "") + e.message),
  };
  for (const page of project.pages) {
    bundle.pages[page.path] = { tpl: page.tpl, json: page.json, compMap: page.compMap, isTab: !!page.isTab, title: page.title || "", dir: page.dir };
  }
  for (const [p, comp] of Object.entries(project.components)) {
    if (!comp) continue;
    bundle.components[p] = { tpl: comp.tpl, json: comp.json, compMap: comp.compMap, dir: comp.dir };
  }
  if (project.customTabBar) {
    const t = project.customTabBar;
    bundle.customTabBar = { path: t.path, tpl: t.tpl, json: t.json, compMap: t.compMap };
  }
  return bundle;
}

module.exports = {
  loadProject,
  buildBundle,
  buildCss,
  staticRefs,
  allAliases,
  reachableWxss,
  listPages,
  readText,
  readJson,
  stripJsonLax,
  toPosix,
  SKIP_DIRS,
  IMAGE_EXT,
  STATIC_REF_RE,
};
