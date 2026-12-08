/* ════════════════════════════════════════════════════════════════════════════
 * runtime/00-core.js — build data, console capture, error reporting, CommonJS
 *
 * All files in this directory are concatenated by build.js inside one IIFE
 * (sloppy-mode `with` lives only in the compiled templates, evaluated separately),
 * then inlined into out/index.html after `window.__WX_BUILD__`.
 * ════════════════════════════════════════════════════════════════════════════ */

const BUILD = window.__WX_BUILD__ || {};
const PAGE_DEFS = BUILD.pages || {};
const COMP_DEFS = BUILD.components || {};
const MODULES = BUILD.modules || {};
const APPJSON = BUILD.appJson || {};
const IMAGES = BUILD.images || [];
const TAB_BAR = APPJSON.tabBar || {};
const TAB_ROUTES = new Set((TAB_BAR.list || []).map((t) => t.pagePath));
const CUSTOM_TAB_BAR = !!(TAB_BAR.custom && BUILD.customTabBar);
const SELECTOR_TAGS = BUILD.selectorTags || {}; // WXML tag name -> DOM tag name (see css.js)

// iPhone 14 geometry (CSS px). The frame is exactly this size.
const FRAME_W = 390;
const FRAME_H = 844;
const STATUS_H = 47;
const SAFE_BOTTOM = 34;
const NATIVE_TAB_H = 50;
const NATIVE_TAB_TOTAL = NATIVE_TAB_H + SAFE_BOTTOM; // native tab bar + home indicator area
const MAX_STACK = 10;
const DEFAULT_SCAN_RESULT = "https://wuxiang.example/c/0003/3303";

/** Built-in components that get a real DOM counterpart (`wx-<name>`); others become placeholder divs. */
const EMULATED = new Set(["view", "text", "image", "button", "scroll-view", "picker", "label", "form", "slot"]);
/** Attributes applied to the DOM element of any tag. */
const GENERIC_ATTR = /^(class|style|id|hidden|aria-.*|role|title|lang|dir|tabindex)$/;
const EMPTY = {};

// DOM roots, filled in by boot() (80-boot.js).
let frame = null;
let pageHost = null;
let overlayHost = null;
let tabBarHost = null;
let decoEl = null;

// ───────────────────────────── small utilities ─────────────────────────────

function clone(v) {
  if (v == null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(clone);
  if (v instanceof Date) return new Date(v.getTime());
  const out = {};
  for (const k of Object.keys(v)) out[k] = clone(v[k]);
  return out;
}

function normPath(p) {
  const out = [];
  for (const seg of String(p).split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") out.pop();
    else out.push(seg);
  }
  return out.join("/");
}

function dirOf(id) {
  const i = id.lastIndexOf("/");
  return i < 0 ? "" : id.slice(0, i);
}

function safeStringify(v) {
  // 只把"祖先里又出现自己"当作循环引用。同一个对象在两处被引用（比如几笔订单共用一个地址对象）是正常数据，
  // 要原样写两份；以前见过的对象一律记下来，会把它错当成循环引用，写成字符串 "[Circular]"，
  // 存进本地存储后读出来就坏了。
  const ancestors = [];
  try {
    return JSON.stringify(v, function (k, x) {
      if (typeof x === "function") return "[Function]";
      if (typeof Element !== "undefined" && x instanceof Element) return "<" + x.tagName.toLowerCase() + ">";
      if (!x || typeof x !== "object") return x;
      // 回到了上一层：把上一层的兄弟节点从祖先里去掉
      while (ancestors.length && ancestors[ancestors.length - 1] !== this) ancestors.pop();
      if (ancestors.includes(x)) return "[Circular]";
      ancestors.push(x);
      return x;
    });
  } catch (e) {
    return String(v);
  }
}

function findStringEnd(text, i) {
  const q = text[i];
  for (let k = i + 1; k < text.length; k++) {
    if (text[k] === "\\") k++;
    else if (text[k] === q) return k + 1;
  }
  return text.length;
}

/** Apply `fn` to everything that is not a string literal or a comment. */
function mapOutsideStrings(text, fn) {
  let out = "";
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? n : end + 2;
      out += text.slice(i, stop);
      i = stop;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const end = findStringEnd(text, i);
      out += text.slice(i, end);
      i = end;
      continue;
    }
    let j = i;
    while (j < n && text[j] !== '"' && text[j] !== "'" && !(text[j] === "/" && text[j + 1] === "*")) j++;
    out += fn(text.slice(i, j));
    i = j;
  }
  return out;
}

function rpxToPx(num) {
  return Math.round((parseFloat(num) * FRAME_W * 1000) / 750) / 1000 + "px";
}

/**
 * Inline `style="..."` values use WeChat units too (rpx, vh, env()). Convert them the
 * same way the build converts WXSS; results are memoised because most style strings repeat.
 */
const styleCache = new Map();
function cssText(v) {
  if (v == null) return "";
  const s = typeof v === "string" ? v : String(v);
  if (!/rpx|v[hw]|env\(|constant\(/.test(s)) return s;
  let out = styleCache.get(s);
  if (out === undefined) {
    out = mapOutsideStrings(s, (part) =>
      part
        .replace(/(-?\d*\.?\d+)rpx\b/gi, (_m, n) => rpxToPx(n))
        .replace(/(-?\d*\.?\d+)(vmin|vmax|vh|vw)\b/gi, (_m, n, u) => `calc(${n} * var(--wx-${u.toLowerCase()}))`)
        .replace(/\b(?:env|constant)\(\s*safe-area-inset-(top|bottom|left|right)\s*\)/gi, (_m, side) =>
          side.toLowerCase() === "top" ? "var(--wx-safe-t)" : side.toLowerCase() === "bottom" ? "var(--wx-safe-b)" : "0px",
        ),
    );
    styleCache.set(s, out);
  }
  return out;
}

function notShimmed(name) {
  return function notShimmed() {
    throw new Error(`${name} is not shimmed in the preview`);
  };
}

// ───────────────────────────── console capture / error reporting ─────────────────────────────

/** Error strings captured from page code, harness and window (exposed as __preview.errors()). */
const errors = [];
/** Stack of "who is executing" tags used to label console output. */
const ctxStack = [];
const logBuffer = [];
let consoleEl = null;

/**
 * Tag for a log line. While harness-invoked code runs (module evaluation, lifecycle,
 * event handler) the tag is that owner. Code running on its own timers/promises has no
 * tag on the stack, so fall back to the `wx://` sourceURL V8 records for the script
 * (see requireModule), which still points at the right file after an `await`.
 */
function currentTag() {
  if (ctxStack.length) return ctxStack[ctxStack.length - 1];
  try {
    const m = /wx:\/\/([^\s():]+)(?::(\d+):(\d+))?/.exec(new Error().stack || "");
    if (m) return m[2] ? `${m[1]}:${m[2]}` : m[1];
  } catch (e) {
    /* ignore */
  }
  return "async";
}

function fmtArg(v) {
  if (typeof v === "string") return v;
  if (v instanceof Error) return `${v.name || "Error"}: ${v.message}${v.stack ? "\n    " + String(v.stack).split("\n").slice(1, 4).join("\n    ") : ""}`;
  if (v === undefined) return "undefined";
  let s = safeStringify(v);
  if (s === undefined) s = String(v);
  return s.length > 4000 ? s.slice(0, 4000) + " …" : s;
}

function pushLog(level, tag, text) {
  const entry = { level, tag, text };
  if (consoleEl) appendLog(entry);
  else logBuffer.push(entry);
}

function appendLog(entry) {
  const row = document.createElement("div");
  row.className = "log log--" + entry.level;
  const tag = document.createElement("span");
  tag.className = "log-tag";
  tag.textContent = `[${entry.tag}]`;
  const msg = document.createElement("span");
  msg.className = "log-msg";
  msg.textContent = entry.text;
  row.appendChild(tag);
  row.appendChild(msg);
  const stick = consoleEl.scrollHeight - consoleEl.scrollTop - consoleEl.clientHeight < 24;
  consoleEl.appendChild(row);
  if (stick || entry.level === "error") consoleEl.scrollTop = consoleEl.scrollHeight;
}

for (const level of ["log", "info", "warn", "error", "debug"]) {
  const native = console[level].bind(console);
  console[level] = function wxPreviewConsole() {
    const args = Array.prototype.slice.call(arguments);
    pushLog(level, currentTag(), args.map(fmtArg).join(" "));
    native.apply(null, args);
  };
}

/** Harness messages (distinct from app code logs). */
function hlog(text) {
  pushLog("log", "harness", text);
}
function hwarn(text) {
  pushLog("warn", "harness", text);
}
function herr(text) {
  pushLog("error", "harness", text);
  errors.push("harness: " + text);
}

function withCtx(tag, fn) {
  ctxStack.push(tag || "app");
  try {
    return fn();
  } finally {
    ctxStack.pop();
  }
}

/** Report an exception thrown by app code (red in the panel, App.onError, __preview.errors()). */
function reportError(tag, err, what) {
  const msg = (what ? `[${what}] ` : "") + (err && err.stack ? String(err.stack) : String(err));
  pushLog("error", tag, msg);
  errors.push(`${tag}: ${msg}`);
  const app = appInstance;
  if (app && typeof app.onError === "function") {
    try {
      app.onError(String((err && err.message) || err));
    } catch (e) {
      /* onError itself failed: nothing sensible to do */
    }
  }
}

/** Run a function of app code, labelling logs and containing errors. */
function callSafe(tag, fn, thisArg, args, what) {
  try {
    return withCtx(tag, () => fn.apply(thisArg, args || []));
  } catch (e) {
    reportError(tag, e, what);
    return undefined;
  }
}

/** Call `obj[name]` as a lifecycle hook if it exists (safe for pages that failed to load). */
function callLifecycle(inst, obj, name, args) {
  if (!inst || !obj || typeof obj[name] !== "function") return undefined;
  return callSafe(inst.__id, obj[name], inst, args || [], name);
}

// ───────────────────────────── CommonJS ─────────────────────────────

const moduleCache = Object.create(null);
/** Module whose top-level evaluation is allowed to call Page() / Component(). */
let pageOwner = null;
let compOwner = null;

function resolveId(fromId, req) {
  const r = String(req);
  let base;
  if (r.startsWith(".")) base = dirOf(fromId) + "/" + r;
  else if (r.startsWith("/")) base = r.slice(1);
  else base = r; // bare specifier: try root-relative (miniprogram_npm style)
  base = normPath(base);
  for (const cand of [base, base + ".js", base + ".json", base + "/index.js"]) {
    if (Object.prototype.hasOwnProperty.call(MODULES, cand)) return cand;
  }
  return null;
}

function makeRequire(fromId) {
  return function require(req) {
    const id = resolveId(fromId, req);
    if (id === null) {
      throw new Error(`require(${JSON.stringify(req)}) from ${fromId}: not bundled in the preview (dynamic requires cannot be resolved statically)`);
    }
    return requireModule(id).exports;
  };
}

function requireModule(id) {
  if (moduleCache[id]) return moduleCache[id];
  const src = MODULES[id];
  if (src === undefined) throw new Error(`module ${id} is not bundled in the preview`);
  const module = { id, exports: {} };
  moduleCache[id] = module;
  if (id.endsWith(".json")) {
    module.exports = JSON.parse(src.replace(/^\uFEFF/, ""));
    return module;
  }
  // `//# sourceURL` makes stack traces (and the console tag) point at the mini-program file.
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", `${src}\n//# sourceURL=wx://${id}`);
  withCtx(id, () => fn(module.exports, makeRequire(id), module, id, dirOf(id)));
  return module;
}

function resetModules() {
  for (const k of Object.keys(moduleCache)) delete moduleCache[k];
}

/** Registered by App() / Page() / Component() while modules are evaluated. */
let appConfig = null;
let appInstance = null;
const pageConfigs = Object.create(null); // route -> { config } | { error }
const compConfigs = Object.create(null); // component path -> config
const behaviorList = [];

function App(config) {
  if (appConfig) throw new Error("App() must be called exactly once in app.js");
  if (!config || typeof config !== "object") throw new Error("App() expects a config object");
  appConfig = config;
}

function getApp() {
  if (!appInstance) hwarn("getApp() called before App() — returning undefined");
  return appInstance;
}

function Page(config) {
  if (!pageOwner) throw new Error("Page() must be called while a page script is being evaluated");
  if (!config || typeof config !== "object") throw new Error("Page() expects a config object");
  const route = pageOwner.replace(/\.js$/, "");
  if (pageConfigs[route]) throw new Error(`Page() called more than once in ${pageOwner}`);
  pageConfigs[route] = { config };
}

function Component(config) {
  if (!compOwner) throw new Error("Component() must be called while a component script is being evaluated");
  if (!config || typeof config !== "object") throw new Error("Component() expects a config object");
  compConfigs[compOwner.replace(/\.js$/, "")] = config;
}

/** Minimal Behavior(): the definition is merged into components that list it (flat merge, later wins). */
function Behavior(def) {
  const b = def || {};
  behaviorList.push(b);
  return b;
}

function mergeBehaviors(cfg) {
  const out = { properties: {}, data: {}, methods: {}, lifetimes: {}, pageLifetimes: {}, observers: {} };
  const parts = [];
  const walk = (b) => {
    if (!b) return;
    for (const sub of b.behaviors || []) walk(sub);
    parts.push(b);
  };
  for (const b of cfg.behaviors || []) walk(b);
  for (const part of parts) {
    for (const key of Object.keys(out)) Object.assign(out[key], part[key] || {});
  }
  return out;
}

function getCurrentPages() {
  return stack.map((e) => e.inst).filter(Boolean);
}
