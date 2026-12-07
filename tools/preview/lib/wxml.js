"use strict";
/**
 * WXML parser + compiler for the browser preview harness (no dependencies).
 *
 *   parse(source, file)      -> AST, strict about well-formedness, reports file:line:column
 *   compile(ast, options)    -> JS source of a render function (plus warnings and static info)
 *
 * Compiled shape (evaluated in the browser with `new Function`):
 *
 *   function ($w) {
 *     var __k0 = { ... };                 // hoisted constants (static attrs / handlers / datasets)
 *     var __S = ["$w", "$s", "__T", "__k0", …];   // names the `with` scopes must not claim
 *     var __T = { "card": function (data) { ... } };   // same-file <template name="...">
 *     return {
 *       render: function (data) {
 *         var $s = $w.scope(data, __S);    // Proxy: unknown data fields read as undefined
 *         with ($s) { return [ ...vnodes ]; }   // each wx:for opens a child scope
 *       },                                       // ($s1, $s2 …) that also leaves item/index
 *       templates: __T                          // to its own function parameters
 *     };
 *   }
 *
 * `with` is the only dependency-free way to give `{{item.name}}` WXML scoping rules
 * (loop variables shadow page data) without writing a JS expression parser, so the
 * generated code must stay in sloppy mode. A `with` object is consulted before the
 * enclosing function scope, hence the explicit list of names to leave alone.
 */
const vm = require("vm");
const { WECHAT_BUILTINS, EMULATED_BUILTINS, VOIDISH_TAGS } = require("./tags");

const TAG_NAME_RE = /[A-Za-z_][\w.:-]*/y;
const ATTR_NAME_RE = /[^\s"'<>\/=]+/y;
/** bindtap / catchtap / bind:tap / capture-bind:tap / capture-catch:tap / mut-bind:tap */
const EVENT_ATTR_RE = /^(?:(capture|mut)-)?(bind|catch):?(.+)$/;
const IDENT_RE = /^[A-Za-z_$][\w$]*$/;

class WxmlError extends Error {
  constructor(file, lineStarts, index, message) {
    const loc = locate(lineStarts, index);
    super(`${file}:${loc.line}:${loc.column}: ${message}`);
    this.name = "WxmlError";
    this.file = file;
    this.line = loc.line;
    this.column = loc.column;
    this.index = index;
    this.reason = message;
  }
}

function locate(lineStarts, index) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: index - lineStarts[lo] + 1 };
}

/** Index of the "}}" that closes a mustache whose "{{" ends at `from` (braces/strings aware), or -1. */
function mustacheEnd(src, from) {
  let depth = 0;
  let quote = null;
  for (let k = from; k < src.length; k++) {
    const c = src[k];
    if (quote) {
      if (c === "\\") k++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") {
      if (depth > 0) depth--;
      else if (src[k + 1] === "}") return k;
    }
  }
  return -1;
}

/** "a {{b}} c" -> [{text:"a "},{expr:"b"},{text:" c"}] */
function splitMustaches(str) {
  const parts = [];
  let i = 0;
  for (;;) {
    const open = str.indexOf("{{", i);
    if (open < 0) {
      if (i < str.length) parts.push({ text: str.slice(i), start: i });
      break;
    }
    if (open > i) parts.push({ text: str.slice(i, open), start: i });
    const end = mustacheEnd(str, open + 2);
    const stop = end < 0 ? str.length : end;
    parts.push({ expr: str.slice(open + 2, stop).trim(), start: open + 2, closed: end >= 0 });
    i = end < 0 ? str.length : end + 2;
  }
  return parts;
}

/**
 * WXML whitespace normalisation. Formatting whitespace (a run containing a newline)
 * between/around tags is dropped; a line break inside text is removed together with
 * the indentation of the next line; spaces on a single line are kept verbatim
 * (`<text>典藏 {{n}} 件</text>` must keep its spaces).
 */
function normalizeText(raw) {
  if (raw.indexOf("\n") < 0 && raw.indexOf("\r") < 0) return raw;
  if (!/\S/.test(raw)) return "";
  return raw.split(/\r?\n/).map((line) => line.trim()).join("");
}

/** WeChat dataset rule: `data-piece-id` -> `pieceId`, upper-case letters are lower-cased. */
function camelizeDataset(name) {
  return name.slice(5).toLowerCase().replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

// ───────────────────────────────── parser ─────────────────────────────────

function parse(source, file) {
  const name = file || "inline.wxml";
  const lineStarts = [0];
  for (let k = 0; k < source.length; k++) if (source.charCodeAt(k) === 10) lineStarts.push(k + 1);
  const fail = (index, message) => {
    throw new WxmlError(name, lineStarts, index, message);
  };
  const at = (index) => {
    const l = locate(lineStarts, index);
    return `${l.line}:${l.column}`;
  };

  const root = { type: "root", name: "#root", attrs: [], children: [], index: 0, line: 1, column: 1, lineStarts };
  const stack = [root];
  const warnings = [];
  const n = source.length;
  let i = 0;
  let textStart = 0;

  const pushText = (end) => {
    if (end > textStart) {
      const raw = source.slice(textStart, end);
      if (raw) {
        const loc = locate(lineStarts, textStart);
        stack[stack.length - 1].children.push({ type: "text", text: raw, index: textStart, line: loc.line, column: loc.column });
      }
    }
  };

  while (i < n) {
    if (source.charCodeAt(i) !== 60 /* < */) {
      // Text run: find the next "<" that really starts a tag; mustaches may contain "<".
      let j = i;
      textStart = j;
      for (;;) {
        const lt = source.indexOf("<", j);
        const mu = source.indexOf("{{", j);
        if (mu !== -1 && (lt === -1 || mu < lt)) {
          const end = mustacheEnd(source, mu + 2);
          if (end === -1) fail(mu, 'unclosed "{{" in text (missing "}}")');
          j = end + 2;
          continue;
        }
        if (lt === -1 || source[lt + 1] === undefined) {
          j = n;
          break;
        }
        if (!/[A-Za-z_\/!]/.test(source[lt + 1])) {
          j = lt + 1; // a lone "<" is literal text
          continue;
        }
        j = lt;
        break;
      }
      pushText(j);
      i = j;
      continue;
    }

    const c = source[i + 1];
    if (c === "!" || c === "?") {
      if (source.startsWith("<!--", i)) {
        const end = source.indexOf("-->", i + 4);
        if (end === -1) fail(i, "unterminated comment (missing \"-->\")");
        i = end + 3;
      } else {
        const end = source.indexOf(">", i);
        if (end === -1) fail(i, "unterminated declaration");
        i = end + 1;
      }
      textStart = i;
      continue;
    }
    if (c === "/") {
      const closeIndex = i;
      TAG_NAME_RE.lastIndex = i + 2;
      const m = TAG_NAME_RE.exec(source);
      if (!m) fail(i + 2, "expected a tag name after \"</\"");
      const tagName = m[0];
      i += 2 + tagName.length;
      while (i < n && /\s/.test(source[i])) i++;
      if (source[i] !== ">") fail(i, `expected ">" to close </${tagName}`);
      i++;
      const open = stack.pop();
      if (open.type === "root") fail(closeIndex, `unexpected closing tag </${tagName}> (nothing is open)`);
      if (open.name !== tagName) {
        fail(closeIndex, `mismatched closing tag </${tagName}>: expected </${open.name}> (opened at ${at(open.index)})`);
      }
      textStart = i;
      continue;
    }

    // Start tag.
    const tagIndex = i;
    TAG_NAME_RE.lastIndex = i + 1;
    const m = TAG_NAME_RE.exec(source);
    if (!m) fail(i + 1, "expected a tag name after \"<\"");
    const tagName = m[0];
    i += 1 + tagName.length;
    const attrs = [];
    let selfClosing = false;
    for (;;) {
      while (i < n && /\s/.test(source[i])) i++;
      const ch = source[i];
      if (ch === undefined) fail(tagIndex, `unexpected end of file inside the <${tagName}> start tag`);
      if (ch === ">") {
        i++;
        break;
      }
      if (ch === "/") {
        if (source[i + 1] !== ">") fail(i, `unexpected "/" in <${tagName}> (expected ">")`);
        i += 2;
        selfClosing = true;
        break;
      }
      ATTR_NAME_RE.lastIndex = i;
      const am = ATTR_NAME_RE.exec(source);
      if (!am) fail(i, `expected an attribute name in <${tagName}> (found "${ch}")`);
      const attrIndex = i;
      const attrName = am[0];
      i += attrName.length;
      while (i < n && /\s/.test(source[i])) i++;
      let value = null;
      if (source[i] === "=") {
        i++;
        while (i < n && /\s/.test(source[i])) i++;
        const q = source[i];
        if (q !== '"' && q !== "'") {
          fail(i, `attribute "${attrName}" in <${tagName}> must have a quoted value (found ${q === undefined ? "end of file" : `"${q}"`})`);
        }
        const end = source.indexOf(q, i + 1);
        if (end === -1) fail(i, `unterminated value of attribute "${attrName}" in <${tagName}>`);
        value = source.slice(i + 1, end);
        i = end + 1;
      }
      if (attrs.some((a) => a.name === attrName)) {
        warnings.push({ file: name, line: locate(lineStarts, attrIndex).line, column: locate(lineStarts, attrIndex).column, message: `duplicate attribute "${attrName}" in <${tagName}>` });
      }
      const loc = locate(lineStarts, attrIndex);
      attrs.push({ name: attrName, value, index: attrIndex, line: loc.line, column: loc.column });
    }

    const loc = locate(lineStarts, tagIndex);
    const node = { type: "element", name: tagName, attrs, children: [], index: tagIndex, line: loc.line, column: loc.column, selfClosing };
    stack[stack.length - 1].children.push(node);
    if (selfClosing) {
      textStart = i;
      continue;
    }
    // Real WXML accepts `<image ...>` with no closing tag. Treat void-ish tags written
    // without "/" as self-closing unless `</name>` follows immediately.
    if (VOIDISH_TAGS.has(tagName)) {
      let j = i;
      while (j < n && /\s/.test(source[j])) j++;
      if (!source.startsWith("</" + tagName, j)) {
        textStart = i;
        continue;
      }
    }
    stack.push(node);
    textStart = i;
  }

  pushText(n);
  if (stack.length > 1) {
    const open = stack[stack.length - 1];
    fail(n, `unclosed tag <${open.name}> (opened at ${at(open.index)}): expected </${open.name}>`);
  }
  return { root, warnings, lineStarts };
}

// ───────────────────────────────── compiler ─────────────────────────────────

function attr(node, name) {
  for (const a of node.attrs) if (a.name === name) return a;
  return null;
}

/** Splits "a, k: v, ...spread" on top-level commas (nesting / strings / ternaries aware). */
function splitTopLevel(expr) {
  const segs = [];
  let depth = 0;
  let ternary = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (depth === 0) {
      if (c === "?") ternary++;
      else if (c === ":") {
        if (ternary > 0) ternary--;
      } else if (c === ",") {
        segs.push(expr.slice(start, i));
        start = i + 1;
      }
    }
  }
  segs.push(expr.slice(start));
  return segs.map((s) => s.trim()).filter(Boolean);
}

/** Index of the first top-level colon that is not part of a ternary, or -1. */
function topLevelColon(seg) {
  let depth = 0;
  let ternary = 0;
  let quote = null;
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (depth === 0) {
      if (c === "?") ternary++;
      else if (c === ":") {
        if (ternary > 0) ternary--;
        else return i;
      }
    }
  }
  return -1;
}

function propertyKey(k) {
  return IDENT_RE.test(k) ? k : JSON.stringify(k.replace(/^['"]|['"]$/g, ""));
}

/**
 * Compile an AST (from parse()) into a render function.
 * options: { file, components: Set<string> — aliases declared via usingComponents in this scope }
 */
function compile(root, options) {
  const opts = options || {};
  const file = opts.file || "inline.wxml";
  const components = opts.components || new Set();
  const lineStarts = root.lineStarts || [0];
  const fail = (index, message) => {
    throw new WxmlError(file, lineStarts, index, message);
  };
  const warnings = [];
  const info = { handlers: [], classes: [], srcs: [], expressions: [], tags: [], templates: [] };
  const warned = new Set();
  const warn = (index, message) => {
    const loc = locate(lineStarts, index);
    warnings.push({ file, line: loc.line, column: loc.column, message });
  };
  const warnOnce = (key, index, message) => {
    if (warned.has(key)) return;
    warned.add(key);
    warn(index, message);
  };

  const hoisted = [];
  let hoistCount = 0;
  const hoist = (expr) => {
    const id = "__k" + hoistCount++;
    hoisted.push(`var ${id} = ${expr};`);
    return id;
  };

  let inTplFlag = false; // true while generating a <template name> body (own data scope)
  const check = (code, index, what) => {
    try {
      new vm.Script(`(${code}\n)`, { filename: file });
    } catch (e) {
      fail(index, `invalid expression in ${what}: "${code}" (${e.message})`);
    }
  };
  const record = (code, node, loop, inTpl, index) => {
    const loc = locate(lineStarts, index);
    info.expressions.push({ code, line: loc.line, column: loc.column, loop: loop.slice(), inTpl: !!inTpl });
  };

  /** JS expression for an attribute value. A value that is exactly one `{{ }}` keeps its type. */
  const attrCode = (a, node, loop, inTpl) => {
    if (a.value == null) return "true";
    if (a.value.indexOf("{{") < 0) return JSON.stringify(a.value);
    const parts = splitMustaches(a.value);
    const exprs = parts.filter((p) => p.expr !== undefined);
    if (parts.some((p) => p.expr !== undefined && !p.closed)) fail(a.index, `unclosed "{{" in attribute "${a.name}"`);
    if (parts.length === 1 && exprs.length === 1) {
      const code = exprs[0].expr;
      if (!code) fail(a.index, `empty {{ }} in attribute "${a.name}"`);
      check(code, a.index, `attribute "${a.name}"`);
      record(code, node, loop, inTplFlag, a.index);
      return `(${code})`;
    }
    return (
      parts
        .map((p) => {
          if (p.expr === undefined) return JSON.stringify(p.text);
          check(p.expr, a.index, `attribute "${a.name}"`);
          record(p.expr, node, loop, inTplFlag, a.index);
          return `$w.u(${p.expr})`;
        })
        .join(" + ") || "''"
    );
  };

  const staticStr = (a, fallback) => (a && a.value ? a.value : fallback);

  // ── same-file <template name="..."> definitions ──
  const templates = [];
  (function collectDefinitions(nodes) {
    for (const nd of nodes) {
      if (nd.type !== "element") continue;
      if (nd.name === "template" && !attr(nd, "is") && attr(nd, "name")) {
        templates.push({ name: attr(nd, "name").value || "", node: nd });
        continue;
      }
      collectDefinitions(nd.children);
    }
  })(root.children);
  const tplNames = new Set();
  for (const t of templates) {
    if (tplNames.has(t.name)) warn(t.node.index, `template "${t.name}" is defined more than once; the last definition wins`);
    if (!t.name) warn(t.node.index, "<template> without a name or is attribute is ignored");
    tplNames.add(t.name);
    info.templates.push(t.name);
  }

  const genText = (node, loop, inTpl) => {
    const norm = normalizeText(node.text);
    if (!norm) return null;
    if (norm.indexOf("{{") < 0) return JSON.stringify(norm);
    const parts = splitMustaches(norm);
    const exprs = parts.filter((p) => p.expr !== undefined);
    const at = (p) => node.index + Math.max(0, node.text.indexOf(p.expr));
    if (parts.length === 1 && exprs.length === 1) {
      check(exprs[0].expr, at(exprs[0]), "text");
      record(exprs[0].expr, node, loop, inTplFlag, at(exprs[0]));
      return `$w.t(${exprs[0].expr})`;
    }
    return (
      "$w.t(" +
      parts
        .map((p) => {
          if (p.expr === undefined) return JSON.stringify(p.text);
          check(p.expr, at(p), "text");
          record(p.expr, node, loop, inTplFlag, at(p));
          return `$w.u(${p.expr})`;
        })
        .join(" + ") +
      ")"
    );
  };

  /** `data="{{...item, extra: pageField}}"` / `{{a, b}}` / `{{k: v}}` / `{{item}}` */
  const templateDataCode = (a, node, loop) => {
    const v = a.value;
    if (v == null) return "{}";
    if (v.indexOf("{{") < 0) return JSON.stringify(v);
    const parts = splitMustaches(v);
    if (!(parts.length === 1 && parts[0].expr !== undefined)) fail(a.index, 'data of <template is> must be a single {{ }} expression');
    if (!parts[0].closed) fail(a.index, 'unclosed "{{" in data of <template is>');
    const expr = parts[0].expr;
    const segs = splitTopLevel(expr);
    const combine = segs.length > 1 || /^\.\.\./.test(segs[0] || "") || (segs.length === 1 && !/^\{/.test(segs[0]) && topLevelColon(segs[0]) >= 0);
    let code;
    if (!combine) {
      code = `(${expr})`;
    } else {
      const items = segs.map((seg) => {
        if (/^\.\.\./.test(seg)) return `...(${seg.slice(3).trim()})`;
        const ci = topLevelColon(seg);
        if (ci >= 0) return `${propertyKey(seg.slice(0, ci).trim())}: (${seg.slice(ci + 1).trim()})`;
        return `${propertyKey(seg)}: (${seg})`;
      });
      code = `{ ${items.join(", ")} }`;
    }
    check(code, a.index, "data of <template is>");
    record(expr, node, loop, false, a.index);
    return code;
  };

  const genTemplateUse = (node, loop, extra) => {
    const isA = attr(node, "is");
    if (!isA) return "null";
    if (node.children.some((c) => c.type !== "text" || /\S/.test(c.text))) {
      warn(node.index, "children of <template is=\"...\"> are ignored");
    }
    let fnCode;
    if (isA.value && isA.value.indexOf("{{") < 0) {
      if (!tplNames.has(isA.value)) warn(node.index, `template "${isA.value}" is not defined in this file (import/include are not supported)`);
      fnCode = `__T[${JSON.stringify(isA.value)}]`;
    } else {
      fnCode = `$w.pick(__T, ${attrCode(isA, node, loop, false)})`;
    }
    const dataA = attr(node, "data");
    const dataCode = dataA ? templateDataCode(dataA, node, loop) : "{}";
    return `$w.call(${fnCode}, ${dataCode}${extra && extra.key ? `, ${extra.key}` : ""})`;
  };

  /** key / for-index metadata for an element that carries wx:for */
  const loopMeta = (node, itemName, idxName) => {
    const meta = { fi: idxName };
    const k = attr(node, "wx:key");
    if (!k) return meta;
    const v = k.value;
    if (v == null || v === "") {
      warn(k.index, "wx:key without a value is ignored (use \"*this\" or a field name)");
      return meta;
    }
    if (v === "*this") meta.key = itemName;
    else if (v.indexOf("{{") >= 0) meta.key = attrCode(k, node, [itemName, idxName], false);
    else meta.key = `((${itemName} && typeof ${itemName} === "object") ? ${itemName}[${JSON.stringify(v)}] : ${idxName})`;
    return meta;
  };

  const genPlain = (node, loop, extra) => {
    if (node.name === "block") {
      const code = genChildren(node.children, loop);
      return extra && extra.key ? `$w.keyed(${code}, ${extra.key})` : code;
    }
    if (node.name === "template") return genTemplateUse(node, loop, extra);
    if (node.name === "slot") return "$w.slot()"; // the component's default slot container
    if (node.name === "import" || node.name === "include" || node.name === "wxs") {
      warnOnce(node.name + ":" + node.index, node.index, `<${node.name}> is not supported in the preview and renders nothing`);
      return "null";
    }
    if (node.name === "slot" && node.children.length) {
      warn(node.index, "fallback content inside <slot> is ignored");
    }

    const isComp = components.has(node.name);
    const what = isComp ? "component" : "tag";
    info.tags.push(node.name);
    if (!isComp) {
      if (!WECHAT_BUILTINS.has(node.name)) {
        warnOnce("tag:" + node.name, node.index, `unknown tag <${node.name}> is rendered as div[data-unknown-tag="${node.name}"]`);
      } else if (!EMULATED_BUILTINS.has(node.name)) {
        warnOnce("tag:" + node.name, node.index, `built-in component <${node.name}> is not emulated and renders as a placeholder div`);
      }
    }

    const attrs = [];
    const onStatic = [];
    const onDynamic = [];
    const ds = [];
    const meta = [];
    if (extra) {
      if (extra.key) meta.push(`key: ${extra.key}`);
      if (extra.fi) meta.push(`fi: ${extra.fi}`);
    }
    for (const a of node.attrs) {
      const name = a.name;
      if (name.startsWith("wx:")) continue;
      const ev = EVENT_ATTR_RE.exec(name);
      if (ev && (name.includes(":") || /^(bind|catch)/.test(name)) && !/^bind-|^catch-/.test(name)) {
        const flags = (ev[2] === "catch" ? 1 : 0) | (ev[1] === "capture" ? 2 : 0);
        if (a.value == null || a.value === "") {
          warn(a.index, `event binding ${name} has no handler name`);
          continue;
        }
        if (a.value.indexOf("{{") < 0) {
          onStatic.push(`${JSON.stringify(ev[3])}: { n: ${JSON.stringify(a.value)}, c: ${flags} }`);
          info.handlers.push({ name: a.value, event: ev[3], line: a.line, column: a.column, attrs: node.attrs.map((x) => x.name) });
        } else {
          onDynamic.push(`${JSON.stringify(ev[3])}: { n: ${attrCode(a, node, loop)}, c: ${flags} }`);
        }
        continue;
      }
      if (/^data-/.test(name)) {
        ds.push(`${JSON.stringify(camelizeDataset(name))}: ${attrCode(a, node, loop)}`);
        continue;
      }
      if (name === "hover-class" || name === "hover-stay-time") {
        if (name === "hover-class") {
          if (a.value === "none") continue;
          meta.push(`hover: ${attrCode(a, node, loop)}`);
        } else {
          meta.push(`stay: ${attrCode(a, node, loop)}`);
        }
        continue;
      }
      if (name === "class" && a.value) {
        // only the static parts of e.g. class="wx {{theme === 'dark' ? 'theme-dark' : ''}}"
        for (const part of splitMustaches(a.value)) {
          if (part.expr !== undefined) continue;
          for (const cls of part.text.split(/\s+/)) if (cls && !cls.endsWith("-")) info.classes.push(cls); // `ic-{{name}}`: the prefix is not a class
        }
      }
      if (name === "src" && a.value && a.value.charAt(0) === "/" && a.value.indexOf("{{") < 0) {
        info.srcs.push({ path: a.value, line: a.line, column: a.column });
      }
      attrs.push(`${JSON.stringify(name)}: ${attrCode(a, node, loop)}`);
    }
    if (onDynamic.length) meta.push(`on: Object.assign(${onStatic.length ? hoist("{" + onStatic.join(", ") + "}") : "{}"}, { ${onDynamic.join(", ")} })`);
    else if (onStatic.length) meta.push(`on: ${hoist("{" + onStatic.join(", ") + "}")}`);
    if (ds.length) meta.push(`ds: { ${ds.join(", ")} }`);

    const children = genChildren(node.children, loop);
    const metaCode = meta.length ? `{ ${meta.join(", ")} }` : "null";
    return `${isComp ? "$w.c" : "$w.h"}(${JSON.stringify(node.name)}, ${attrs.length ? `{ ${attrs.join(", ")} }` : "null"}, ${children}, ${metaCode})`;
  };

  const condCode = (node, loop) => {
    const a = attr(node, "wx:if") || attr(node, "wx:elif");
    return attrCode(a, node, loop);
  };
  const hasElse = (node) => !!attr(node, "wx:else");

  /** `<view wx:if>` plus its wx:elif / wx:else siblings -> one ternary chain */
  const genChain = (chain, loop, firstExtra) => {
    const last = chain[chain.length - 1];
    let s = hasElse(last) ? genPlain(last, loop, null) : `((${condCode(last, loop)}) ? (${genPlain(last, loop, null)}) : null)`;
    for (let k = chain.length - 2; k >= 0; k--) {
      s = `((${condCode(chain[k], loop)}) ? (${genPlain(chain[k], loop, k === 0 ? firstExtra : null)}) : (${s}))`;
    }
    return s;
  };

  /**
   * A standalone `wx:if` (no wx:elif / wx:else siblings) is a one-branch chain, and so is
   * a `wx:for` element that also carries `wx:if` (evaluated per item).
   */
  const genElement = (node, loop, tail) => {
    const forA = attr(node, "wx:for");
    const guarded = (body, scope) => (attr(node, "wx:if") ? `((${condCode(node, scope)}) ? (${body}) : null)` : body);
    if (forA) {
      const itemName = staticStr(attr(node, "wx:for-item"), "item");
      const idxName = staticStr(attr(node, "wx:for-index"), "index");
      if (!IDENT_RE.test(itemName) || !IDENT_RE.test(idxName)) fail(node.index, "wx:for-item / wx:for-index must be plain identifiers");
      const inner = loop.concat([itemName, idxName]);
      const extra = loopMeta(node, itemName, idxName);
      const body = tail.length ? genChain([node].concat(tail), inner, extra) : guarded(genPlain(node, inner, extra), inner);
      // A `with` object shadows function scope, so every loop level opens a child scope
      // that leaves its own item/index parameters (and the helpers) to the enclosing functions.
      const level = loop.length / 2 + 1;
      const scopeVar = "$s" + level;
      const parentScope = level === 1 ? "$s" : "$s" + (level - 1);
      return `$w.each($w.toArray(${attrCode(forA, node, loop)}), function (${itemName}, ${idxName}) { var ${scopeVar} = $w.scope(${parentScope}, ${JSON.stringify(itemName)}, ${JSON.stringify(idxName)}); with (${scopeVar}) { return ${body}; } })`;
    }
    if (!tail.length) return guarded(genPlain(node, loop, null), loop);
    return genChain([node].concat(tail), loop, null);
  };

  const genChildren = (nodes, loop, inTpl) => {
    const out = [];
    for (let k = 0; k < nodes.length; k++) {
      const node = nodes[k];
      if (node.type === "text") {
        const code = genText(node, loop, inTpl);
        if (code) out.push(code);
        continue;
      }
      if (node.name === "template" && !attr(node, "is")) continue; // definition, rendered via <template is>
      if (!attr(node, "wx:if") && (attr(node, "wx:elif") || attr(node, "wx:else"))) {
        warn(node.index, `wx:${attr(node, "wx:elif") ? "elif" : "else"} without a preceding wx:if sibling; treated as its own condition`);
      }
      const tail = [];
      if (attr(node, "wx:if")) {
        let j = k + 1;
        while (j < nodes.length) {
          const nx = nodes[j];
          if (nx.type === "text") {
            if (!/\S/.test(nx.text)) {
              j++;
              continue;
            }
            break;
          }
          if (nx.name === "template" && !attr(nx, "is")) {
            j++;
            continue;
          }
          if (!(attr(nx, "wx:elif") || attr(nx, "wx:else"))) break;
          tail.push(nx);
          j++;
        }
        k = j - 1;
      }
      out.push(genElement(node, loop, tail));
    }
    return "[" + out.join(",\n") + "]";
  };

  inTplFlag = true;
  const tplFns = templates.map(
    (t) =>
      `${JSON.stringify(t.name)}: function (data) { var $s = $w.scope(data, __S); with ($s) { return ${genChildren(t.node.children, [], true)}; } }`,
  );
  inTplFlag = false;

  // Generate every template first: generation creates the hoisted constants (__kN) that
  // the skip list and the hoisted block below must already know about.
  const rootChildren = genChildren(root.children, [], false);

  // Names the `with` scopes must not intercept: helpers, hoisted constants, loop scope
  // variables ($s1… one per nesting level). See makeScope() in the runtime.
  const skipNames = ["$w", "$s", "__T", "__S"];
  for (let i = 0; i < 12; i++) skipNames.push("$s" + (i + 1));
  for (let i = 0; i < hoistCount; i++) skipNames.push("__k" + i);

  const code = [
    `function ($w) {`,
    hoisted.join("\n"),
    `var __S = ${JSON.stringify(skipNames)};`,
    `var __T = {`,
    tplFns.join(",\n"),
    `};`,
    `return {`,
    `  render: function (data) { var $s = $w.scope(data, __S); with ($s) { return ${rootChildren}; } },`,
    `  templates: __T`,
    `};`,
    `}`,
  ].join("\n");

  try {
    new vm.Script(`(${code})`, { filename: file });
  } catch (e) {
    throw new WxmlError(file, lineStarts, 0, `generated render function does not parse: ${e.message}`);
  }
  return { code, warnings, info };
}

module.exports = { parse, compile, WxmlError, splitMustaches, mustacheEnd, normalizeText, camelizeDataset, locate, attr };
