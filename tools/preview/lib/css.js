"use strict";
/**
 * WXSS -> browser CSS for the preview frame (no dependencies).
 *
 * WeChat's compiler does several things the browser cannot do natively; this module
 * reproduces the ones that matter for layout fidelity:
 *   - `rpx`  -> px at 390px screen width (750rpx = 390px)
 *   - `vh`/`vw`/`vmin`/`vmax` -> calc() on frame-size custom properties, because the
 *     browser viewport is the whole dev window while the "window" of a mini-program is
 *     the 390x844 frame (760px high on tab pages with a native tab bar)
 *   - `env(safe-area-inset-*)` -> the iPhone 14 insets (47px top, 34px bottom)
 *   - `page` type selector -> the page root element (`.wx-page`)
 *   - type selectors for built-in components (`view` -> `wx-view`) and custom
 *     component aliases (`nav` -> `wx-nav`), unknown components -> `div[data-unknown-tag]`
 *   - `:host` in a component's WXSS -> that component's host node
 *   - `@import "x.wxss"` -> inlined (WeChat does this at compile time)
 *   - relative `url()` -> root-absolute path under the preview's web root
 */
const fs = require("fs");
const path = require("path");
const { selectorTagMap } = require("./tags");

const FRAME = { width: 390, height: 844, statusBar: 47, safeBottom: 34, nativeTabBar: 84 };

function trimNum(v) {
  return String(Math.round(v * 1000) / 1000);
}

function rpxToPx(num) {
  return trimNum((parseFloat(num) * FRAME.width) / 750) + "px";
}

function readText(file) {
  return fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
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

/** Unit conversion for declarations and @media conditions (strings are left alone). */
function convertUnits(text, ctx) {
  return mapOutsideStrings(text, (part) => {
    let s = part;
    s = s.replace(/(-?\d*\.?\d+)rpx\b/gi, (_m, num) => rpxToPx(num));
    s = s.replace(/(-?\d*\.?\d+)(vmin|vmax|vh|vw)\b/gi, (_m, num, unit) => `calc(${num} * var(--wx-${unit.toLowerCase()}))`);
    s = s.replace(/\b(?:env|constant)\(\s*safe-area-inset-(top|bottom|left|right)\s*\)/gi, (_m, side) =>
      side.toLowerCase() === "top" ? "var(--wx-safe-t)" : side.toLowerCase() === "bottom" ? "var(--wx-safe-b)" : "0px",
    );
    s = s.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, q, ref) => {
      if (/^(data:|https?:|\/)/i.test(ref)) return m;
      const abs = path.resolve(path.dirname(ctx.file), ref);
      if (!fs.existsSync(abs)) return m;
      return `url(${q}/${path.relative(ctx.rootDir, abs).split(path.sep).join("/")}${q})`;
    });
    return s;
  });
}

const IDENT_START = /[A-Za-z_\u0080-\uffff]/;
const IDENT_CHAR = /[\w\u0080-\uffff-]/;

/** Rewrite `page`, `:host` and component tag names inside one selector list. */
function rewriteSelector(sel, ctx) {
  let out = "";
  let i = 0;
  const n = sel.length;
  while (i < n) {
    const ch = sel[i];
    if (ch === '"' || ch === "'") {
      const end = findStringEnd(sel, i);
      out += sel.slice(i, end);
      i = end;
      continue;
    }
    if (ch === "[") {
      const end = sel.indexOf("]", i + 1);
      const stop = end < 0 ? n : end + 1;
      out += sel.slice(i, stop);
      i = stop;
      continue;
    }
    if (ch === ":" && sel.startsWith(":host", i) && !IDENT_CHAR.test(sel[i + 5] || "")) {
      out += ctx.host || ":host";
      i += 5;
      continue;
    }
    if (IDENT_START.test(ch)) {
      let j = i;
      while (j < n && IDENT_CHAR.test(sel[j])) j++;
      const word = sel.slice(i, j);
      const prev = out.length ? out[out.length - 1] : "";
      const atomStart = prev === "" || /[\s,+~>(]/.test(prev);
      if (atomStart && ctx.tags[word]) out += ctx.tags[word];
      else if (atomStart && word === "page") out += ".wx-page";
      else out += word;
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function resolveImportFile(ref, ctx) {
  return ref.startsWith("/") ? path.join(ctx.rootDir, ref) : path.resolve(path.dirname(ctx.file), ref);
}

function inlineImport(stmt, ctx) {
  const m = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?\s*;?/.exec(stmt);
  const ref = m && m[1];
  if (!ref || /^(https?:|\/\/)/.test(ref)) {
    ctx.warnings.push({ file: ctx.relFile, message: `@import of "${ref}" is not supported (local files only)` });
    return `/* unsupported @import: ${ref} */`;
  }
  const file = resolveImportFile(ref, ctx);
  if (ctx.imported.has(file)) return "";
  if (!fs.existsSync(file)) {
    ctx.warnings.push({ file: ctx.relFile, message: `@import "${ref}" does not resolve to an existing file` });
    return `/* missing @import: ${ref} */`;
  }
  ctx.imported.add(file);
  const text = transformCss(readText(file), Object.assign({}, ctx, { file }));
  return `/* @import "${ref}" */\n${text}\n`;
}

/**
 * Walk the stylesheet with enough structure awareness (comments, strings, parenthesised
 * groups) to tell selector preludes from declarations, and rewrite each.
 */
/** At-rules whose body is a list of rules (selectors inside must be rewritten). */
const NESTING_AT_RULES = new Set(["media", "supports", "container", "layer", "scope", "document"]);

/** Index just after the ")" matching the "(" at `start` (skips strings inside). */
function skipGroup(css, start) {
  let depth = 0;
  let i = start;
  while (i < css.length) {
    const c = css[i];
    if (c === "(") depth++;
    else if (c === ")") {
      depth--;
      if (depth === 0) return i + 1;
    } else if (c === '"' || c === "'") i = findStringEnd(css, i) - 1;
    i++;
  }
  return css.length;
}

function transformCss(css, ctx) {
  let out = "";
  let segStart = 0; // where the current prelude / declaration text begins
  let i = 0;
  const n = css.length;
  const stack = []; // "rule" | "at" | "keyframes" | "declarations"

  while (i < n) {
    const ch = css[i];
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end < 0 ? n : end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      i = findStringEnd(css, i);
      continue;
    }
    if (ch === "(") {
      i = skipGroup(css, i);
      continue;
    }
    if (ch === "{") {
      const prelude = css.slice(segStart, i);
      const at = /^\s*@([\w-]+)/.exec(prelude);
      const parent = stack[stack.length - 1];
      let text;
      if (at) {
        const name = at[1].toLowerCase();
        text = convertUnits(prelude, ctx);
        stack.push(name === "keyframes" ? "keyframes" : NESTING_AT_RULES.has(name) ? "at" : "declarations");
      } else if (parent === "keyframes") {
        text = prelude; // `from`, `to`, `0%` …
        stack.push("frame");
      } else {
        text = rewriteSelector(prelude, ctx);
        stack.push("rule");
      }
      out += text + "{";
      i++;
      segStart = i;
      continue;
    }
    if (ch === "}") {
      out += convertUnits(css.slice(segStart, i), ctx) + "}";
      stack.pop();
      i++;
      segStart = i;
      continue;
    }
    if (ch === ";") {
      out += convertUnits(css.slice(segStart, i), ctx) + ";";
      i++;
      segStart = i;
      continue;
    }
    if (ch === "@") {
      // Block-less at-statements (@import / @charset). Anything with a block is handled by "{".
      const end = css.indexOf(";", i);
      const brace = css.indexOf("{", i);
      if (end < 0 || (brace >= 0 && brace < end)) {
        i++;
        continue;
      }
      const stmt = css.slice(i, end + 1);
      if (/^@import\b/.test(stmt)) out += inlineImport(stmt, ctx);
      else if (!/^@(charset|namespace)\b/.test(stmt)) out += stmt;
      i = end + 1;
      segStart = i;
      continue;
    }
    i++;
  }
  out += css.slice(segStart);
  return out;
}

/**
 * Process one WXSS file.
 * ctx: { file (absolute), relFile, rootDir, aliases (Set of component aliases visible here) | null, host | null, warnings }
 */
function processWxss(text, ctx) {
  const full = Object.assign({}, ctx, {
    tags: selectorTagMap(ctx.aliases),
    imported: new Set([ctx.file]),
  });
  return transformCss(text, full);
}

module.exports = { processWxss, convertUnits, rewriteSelector, rpxToPx, mapOutsideStrings, FRAME };
