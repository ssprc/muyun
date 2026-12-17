/* ════════════════════════════════════════════════════════════════════════════
 * runtime/20-vdom.js — template helpers ($w), mount/patch, DOM property mapping
 *
 * Vnodes (all created by the compiled templates through $w):
 *   { k: 1, tag, a: attrs|null, ch: [vnode], m: meta|null, slot?: true }  element
 *   { k: 2, s: "text" }                                                    text
 *   { k: 3, name, a, ch: [vnode] (slot content), m }                       custom component
 * meta: { on: { type: { n: "handler", c: flags } }, ds: {…dataset}, key, fi, hover, stay }
 *   flags: 1 = catch (stop bubbling), 2 = capture phase
 * Runtime fields: elm (DOM node), ctx (instance that owns handlers), inst (component).
 * ════════════════════════════════════════════════════════════════════════════ */

// ───────────────────────────── helpers used by compiled templates ─────────────────────────────

/** Globals that stay real inside `with (scope)`: everything else resolves to a data field. */
const GLOBAL_NAMES = new Set([
  "undefined", "NaN", "Infinity", "Math", "JSON", "Date", "Object", "Array", "String", "Number", "Boolean", "RegExp",
  "Error", "Symbol", "Map", "Set", "WeakMap", "parseInt", "parseFloat", "isNaN", "isFinite", "console", "wx",
]);

/**
 * `with` scope for a template. A `with` object is consulted BEFORE function scope, so
 * the scope must not claim names that live in the enclosing functions — the helpers,
 * the hoisted constants and the loop item/index parameters. The compiler lists them
 * (`__S`); each loop level opens a child scope adding its own parameters.
 * Everything else is read from the data object, and unknown names read as undefined
 * (WXML renders `{{missing.x}}` as "" rather than throwing).
 */
const scopeSetCache = new WeakMap();
function makeScope(data, skip) {
  const target = data && typeof data === "object" ? data : {};
  return new Proxy(target, {
    get(t, k, receiver) {
      if (k === "__wxScope") return true;
      if (k === "__wxSkip") return skip;
      if (k === "__wxData") return t;
      return Reflect.get(t, k, receiver);
    },
    has(t, k) {
      return typeof k === "string" && !skip.has(k) && !GLOBAL_NAMES.has(k);
    },
  });
}

/**
 * `scope(data, skipList)` creates the root scope; `scope(parentScope, name, …)` creates a
 * child scope for a loop level (parent's names + its own item/index parameters).
 */
function scope(base, ...args) {
  const list = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  if (base && base.__wxScope) {
    const skip = new Set(base.__wxSkip);
    for (const n of list) skip.add(n);
    return makeScope(base.__wxData, skip);
  }
  let skip = scopeSetCache.get(list);
  if (!skip) {
    skip = new Set(list);
    scopeSetCache.set(list, skip);
  }
  return makeScope(base, skip);
}

function textVnode(s) {
  return { k: 2, s };
}

/** Flatten nested arrays (block / wx:for / template output) and drop empty branches. */
function normChildren(ch) {
  const out = [];
  if (!ch) return out;
  for (const c of ch) {
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) {
      for (const x of normChildren(c)) out.push(x);
    } else if (typeof c === "object") out.push(c);
    else out.push(textVnode(String(c)));
  }
  return out;
}

function toArray(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === "number" && isFinite(v)) {
    const n = Math.max(0, Math.floor(v));
    return Array.from({ length: n }, (_x, i) => i);
  }
  if (typeof v === "string") return v.split("");
  if (v && typeof v === "object") return Object.values(v);
  return [];
}

function stampKey(list, key) {
  if (key == null) return list;
  for (const v of list) if (v && v.k) v.m = Object.assign({}, v.m, { key });
  return list;
}

const $w = {
  scope,
  t: (v) => textVnode(v == null ? "" : String(v)),
  u: (v) => (v == null ? "" : String(v)),
  h: (tag, attrs, children, meta) => ({ k: 1, tag, a: attrs || null, ch: normChildren(children), m: meta || null }),
  c: (name, attrs, children, meta) => ({ k: 3, name, a: attrs || {}, ch: normChildren(children), m: meta || null }),
  slot: () => ({ k: 1, tag: "slot", a: null, ch: [], m: null, slot: true }),
  each(list, fn) {
    const arr = toArray(list);
    const out = new Array(arr.length);
    for (let i = 0; i < arr.length; i++) out[i] = fn(arr[i], i);
    return out;
  },
  toArray,
  keyed: (list, key) => stampKey(list, key),
  /** <template is="x" data="...">: run the sub-template in its own data scope. */
  call(fn, data, key) {
    if (typeof fn !== "function") return null;
    const out = fn(data || {}) || [];
    return stampKey(out, key);
  },
  pick(tpls, name) {
    const fn = tpls[name];
    if (typeof fn !== "function") hwarn(`template "${name}" is not defined in this file (import/include are not supported)`);
    return fn;
  },
};

// ───────────────────────────── DOM tag / attribute mapping ─────────────────────────────

const domTagCache = Object.create(null);
const warnedTags = new Set();

function domTagOf(name) {
  let t = domTagCache[name];
  if (t) return t;
  t = name === "input" || name === "textarea" ? name : EMULATED.has(name) ? "wx-" + name : "div";
  domTagCache[name] = t;
  return t;
}

function setGeneric(el, k, v) {
  switch (k) {
    case "class":
      el.className = v == null ? "" : String(v);
      break;
    case "style":
      el.style.cssText = cssText(v);
      break;
    case "id":
      if (v) el.setAttribute("id", String(v));
      else el.removeAttribute("id");
      break;
    case "hidden":
      if (v) el.setAttribute("hidden", "");
      else el.removeAttribute("hidden");
      break;
    default: // aria-*, role, title, lang, dir, tabindex
      if (v == null || v === false) el.removeAttribute(k);
      else el.setAttribute(k, v === true ? "true" : String(v));
  }
}

/** class / style / id / hidden / aria-* / role: same rules for every element incl. component hosts. */
function applyGeneric(el, o, n) {
  const a = n.a || EMPTY;
  if (!o) {
    for (const k in a) if (GENERIC_ATTR.test(k)) setGeneric(el, k, a[k]);
    return;
  }
  const oa = o.a || EMPTY;
  for (const k in a) if (GENERIC_ATTR.test(k) && a[k] !== oa[k]) setGeneric(el, k, a[k]);
  for (const k in oa) if (GENERIC_ATTR.test(k) && !(k in a)) setGeneric(el, k, undefined);
}

/**
 * Local image paths: absolute and data/http URLs pass through; relative paths resolve
 * against the directory of the file that rendered them (like WeChat); fake temp paths
 * from chooseMedia map back onto the bundled demo images.
 */
function resolveSrc(src, ctx) {
  if (src == null || src === "") return "";
  const s = typeof src === "string" ? src : String(src);
  if (/^(data:|blob:|https?:)/i.test(s)) return s;
  if (s.startsWith("/")) return s;
  if (/^(wxfile:|cloud:|http:\/\/tmp\/|http:\/\/usr\/)/i.test(s)) {
    const base = s.split("/").pop();
    if (IMAGES.includes(base)) return "/images/" + base;
    hwarn(`cannot show "${s}" in the preview (not a bundled image)`);
    return s;
  }
  const dir = ctx && ctx.__dir ? ctx.__dir : "";
  return "/" + normPath(`${dir}/${s}`);
}

function fireIf(vn, type, detail) {
  if (vn && vn.m && vn.m.on && vn.m.on[type]) fire(vn, type, detail, vn);
}

function applyImage(el, o, n) {
  let img = el.__img;
  if (!img) {
    img = document.createElement("img");
    img.alt = "";
    img.draggable = false;
    img.addEventListener("load", () => {
      const vn = el.__wxv;
      if (vn) fireIf(vn, "load", { width: img.naturalWidth, height: img.naturalHeight });
    });
    img.addEventListener("error", () => {
      const vn = el.__wxv;
      if (vn) fireIf(vn, "error", { errMsg: `image loading failed: ${img.src}` });
    });
    el.appendChild(img);
    el.__img = img;
  }
  const a = n.a || EMPTY;
  const oa = o ? o.a || EMPTY : EMPTY;
  const mode = a.mode || "scaleToFill";
  if (!o || (oa.mode || "scaleToFill") !== mode) el.setAttribute("mode", mode);
  const src = resolveSrc(a.src, n.ctx);
  n.__src = src; // on every vnode: left unset when unchanged, the next patch would re-apply the src and fire `load` again
  if (!o || src !== o.__src) {
    if (src) img.setAttribute("src", src);
    else img.removeAttribute("src");
  }
}

/** Replace the value of a focused control without throwing the caret away. */
function setCaretPreserving(el, v) {
  if (document.activeElement !== el) {
    el.value = v;
    return;
  }
  const len = el.value.length;
  const start = el.selectionStart;
  const end = el.selectionEnd;
  const dir = el.selectionDirection;
  el.value = v;
  const clamp = (x) => Math.max(0, Math.min(v.length, x));
  try {
    // keep the distance from the end of the text: typing at the end stays at the end
    el.setSelectionRange(clamp(v.length - (len - start)), clamp(v.length - (len - end)), dir || "none");
  } catch (e) {
    /* number-type inputs do not support selection */
  }
}

/**
 * `placeholder-class` cannot style ::placeholder directly: measure an element with that
 * class and feed the computed colour/font-size to ::placeholder through CSS variables.
 * The tokens a class like `.wx-ph { color: var(--muted) }` relies on are defined on the
 * page's themed root (`.wx`), so the probe has to sit in the input's own root: measured
 * against the page shell it fell back to the inherited colour (near black), which made
 * placeholders invisible in the dark theme. The measurement is repeated whenever that
 * root's class changes (theme switch). Elements are not in the tree while they are being
 * patched, so this runs after the patch — see renderInstance.
 */
function refreshPlaceholders(scope) {
  const inputs = scope.querySelectorAll("input, textarea");
  for (let i = 0; i < inputs.length; i++) {
    const el = inputs[i];
    const cls = el.__phCls;
    if (!cls) continue;
    const host = el.closest(".wx, .wx-scope") || el.__phRoot || frame;
    const key = host.className + "|" + cls;
    if (el.__phKey === key) continue;
    const probe = document.createElement("span");
    probe.className = cls;
    probe.style.cssText = "position:absolute;visibility:hidden";
    host.appendChild(probe);
    const cs = getComputedStyle(probe);
    const color = cs.color;
    const fontSize = cs.fontSize;
    probe.remove();
    el.style.setProperty("--wx-ph", color);
    el.style.setProperty("--wx-ph-fs", fontSize);
    el.__phKey = key;
  }
}

function autoSize(el) {
  el.style.height = "auto";
  el.style.height = el.scrollHeight + "px";
}

let pendingFocus = [];
function queueFocus(el) {
  pendingFocus.push(el);
}
function flushPendingFocus() {
  if (!pendingFocus.length) return;
  const el = pendingFocus[pendingFocus.length - 1];
  pendingFocus = [];
  const page = el.closest(".wx-page");
  if (page && page.style.display !== "none") {
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      /* ignore */
    }
  }
}

function applyInput(el, o, n, isTextarea) {
  const a = n.a || EMPTY;
  const oa = o ? o.a || EMPTY : EMPTY;
  const val = (k, d) => (k in a ? a[k] : d);
  const old = (k, d) => (o ? (k in oa ? oa[k] : d) : undefined);

  // Controlled value: follows page data, except while an IME composition is in progress.
  let v = val("value", "");
  v = v == null ? "" : String(v);
  if (el.__ret != null) {
    v = el.__ret; // bindinput returned a replacement string
    el.__ret = null;
  }
  if (el.value !== v && !el.__composing) setCaretPreserving(el, v);

  if (!isTextarea) {
    const domType = a.password ? "password" : "text";
    if (el.type !== domType) el.type = domType; // <textarea>.type is read-only
  }
  const type = String(val("type", "text"));
  const inputMode = type === "number" || type === "idcard" ? "numeric" : type === "digit" ? "decimal" : "text";
  if (el.inputMode !== inputMode) el.inputMode = inputMode;

  const ml = parseInt(val("maxlength", 140), 10); // WeChat default 140; -1 = unlimited
  if (!o || ml !== parseInt(old("maxlength", 140), 10)) {
    if (isNaN(ml) || ml < 0) el.removeAttribute("maxlength");
    else el.setAttribute("maxlength", String(ml));
  }

  const ph = val("placeholder", "");
  if (!o || ph !== old("placeholder", "")) {
    if (ph) el.setAttribute("placeholder", String(ph));
    else el.removeAttribute("placeholder");
  }

  const pc = val("placeholder-class", "");
  if (!o || pc !== old("placeholder-class", "") || (a.style !== oa.style && pc)) {
    // Only recorded here; the colour is measured once the element is in the tree.
    el.__phCls = pc || "";
    el.__phRoot = (n.ctx && n.ctx.__rootEl) || null;
    if (!pc) {
      el.style.removeProperty("--wx-ph");
      el.style.removeProperty("--wx-ph-fs");
    }
  }

  const dis = !!a.disabled;
  if (!o || dis !== !!oa.disabled) {
    if (dis) el.setAttribute("disabled", "");
    else el.removeAttribute("disabled");
  }

  // focus="{{true}}" focuses the control once, after it is in the visible page
  if (a.focus && (!o || !oa.focus)) queueFocus(el);

  if (isTextarea) {
    const ah = !!a["auto-height"];
    if (ah !== el.classList.contains("wx-autoheight")) el.classList.toggle("wx-autoheight", ah);
    if (ah) autoSize(el);
  }
}

function applyButton(el, o, n) {
  const a = n.a || EMPTY;
  const oa = o ? o.a || EMPTY : EMPTY;
  for (const k of ["type", "size", "plain", "loading", "open-type", "form-type", "lang"]) {
    const v = a[k];
    if (o && v === oa[k]) continue;
    if (v === undefined || v === false || v === "") el.removeAttribute(k);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  const dis = !!a.disabled;
  if (!o || dis !== !!oa.disabled) {
    if (dis) el.setAttribute("disabled", "");
    else el.removeAttribute("disabled");
  }
}

function applyScrollView(el, o, n) {
  const a = n.a || EMPTY;
  const oa = o ? o.a || EMPTY : EMPTY;
  el.classList.toggle("wx-scroll-x", !!a["scroll-x"]);
  el.classList.toggle("wx-scroll-y", !!a["scroll-y"]);
  // Scrollbars are hidden like on a phone; `enhanced show-scrollbar` shows them.
  el.classList.toggle("wx-show-scrollbar", !!a.enhanced && a["show-scrollbar"] === true);
  if (!o || a["scroll-top"] !== oa["scroll-top"]) el.scrollTop = Number(a["scroll-top"]) || 0;
  if (!o || a["scroll-left"] !== oa["scroll-left"]) el.scrollLeft = Number(a["scroll-left"]) || 0;
  if (a["scroll-into-view"] && (!o || a["scroll-into-view"] !== oa["scroll-into-view"])) {
    const target = el.querySelector("#" + CSS.escape(String(a["scroll-into-view"]).replace(/^#/, "")));
    if (target) target.scrollIntoView({ block: "start", inline: "start" });
  }
}

function applyPicker(el, o, n) {
  const a = n.a || EMPTY;
  const oa = o ? o.a || EMPTY : EMPTY;
  const mode = a.mode || "selector";
  if (!o || mode !== (oa.mode || "selector")) el.setAttribute("mode", mode);
  const dis = !!a.disabled;
  if (!o || dis !== !!oa.disabled) {
    if (dis) el.setAttribute("disabled", "");
    else el.removeAttribute("disabled");
  }
}

function applyProps(el, o, n) {
  applyGeneric(el, o, n);
  switch (n.tag) {
    case "image":
      applyImage(el, o, n);
      break;
    case "input":
      applyInput(el, o, n, false);
      break;
    case "textarea":
      applyInput(el, o, n, true);
      break;
    case "button":
      applyButton(el, o, n);
      break;
    case "scroll-view":
      applyScrollView(el, o, n);
      break;
    case "picker":
      applyPicker(el, o, n);
      break;
  }
}

// ───────────────────────────── focus preservation across re-renders ─────────────────────────────

function isField(el) {
  return el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
}

/** Path of (tag, index-among-same-tag-siblings) steps from `root` down to `el`. */
function domPath(el, root) {
  const path = [];
  for (let cur = el; cur && cur !== root; cur = cur.parentElement) {
    let idx = 0;
    for (let p = cur.previousElementSibling; p; p = p.previousElementSibling) if (p.tagName === cur.tagName) idx++;
    path.push({ tag: cur.tagName, idx });
  }
  return path.reverse();
}

function resolveDomPath(root, path) {
  let cur = root;
  for (const step of path) {
    let idx = 0;
    let found = null;
    for (let c = cur.firstElementChild; c; c = c.nextElementSibling) {
      if (c.tagName !== step.tag) continue;
      if (idx === step.idx) {
        found = c;
        break;
      }
      idx++;
    }
    if (!found) return null;
    cur = found;
  }
  return cur;
}

function recordFocus(rootEl) {
  const a = document.activeElement;
  if (!isField(a) || !rootEl.contains(a)) return null;
  let start = null;
  let end = null;
  let dir = null;
  try {
    start = a.selectionStart;
    end = a.selectionEnd;
    dir = a.selectionDirection;
  } catch (e) {
    /* ignore */
  }
  return { el: a, id: a.id, path: domPath(a, rootEl), start, end, dir };
}

/**
 * Keyed patching normally keeps the focused control alive; when structural changes
 * replaced it, find its counterpart (id, or same structural path) and restore focus + selection.
 */
function restoreFocus(rootEl, rec) {
  if (!rec || document.activeElement === rec.el) return;
  let el = null;
  if (rec.id) el = rootEl.querySelector("#" + CSS.escape(rec.id));
  if (!el) el = resolveDomPath(rootEl, rec.path);
  if (!el || !isField(el) || el.disabled) return;
  try {
    el.focus({ preventScroll: true });
    if (rec.start != null) el.setSelectionRange(rec.start, rec.end, rec.dir || "none");
  } catch (e) {
    /* ignore */
  }
}

// ───────────────────────────── mount / patch ─────────────────────────────

function create(vn, ctx) {
  if (vn.k === 2) {
    vn.elm = document.createTextNode(vn.s);
    return vn.elm;
  }
  if (vn.k === 3) return createComp(vn, ctx);
  const tag = domTagOf(vn.tag);
  const el = document.createElement(tag);
  if (tag === "div" && !warnedTags.has(vn.tag)) {
    warnedTags.add(vn.tag);
    hwarn(`unknown tag <${vn.tag}> rendered as div[data-unknown-tag="${vn.tag}"]`);
  }
  if (tag === "div") el.setAttribute("data-unknown-tag", vn.tag);
  vn.elm = el;
  vn.ctx = ctx;
  el.__wxv = vn;
  applyProps(el, null, vn);
  const ch = vn.ch;
  for (let i = 0; i < ch.length; i++) el.appendChild(create(ch[i], ctx));
  if (vn.slot) ctx.__newSlotEl = el;
  return el;
}

function sameType(a, b) {
  return a.k === b.k && (a.k !== 1 || a.tag === b.tag) && (a.k !== 3 || a.name === b.name);
}

/** Destroy component instances below a vnode and detach its DOM. */
function unmount(vn) {
  if (vn.k === 3) {
    destroyComp(vn.inst);
    if (vn.elm && vn.elm.parentNode) vn.elm.parentNode.removeChild(vn.elm);
    vn.elm = null;
    return;
  }
  // 一个文本节点没被新列表复用时，要把它从父节点里拿掉；元素节点整个删掉时它的文本孩子跟着走，不用单独处理
  if (vn.k === 2) {
    if (vn.elm && vn.elm.parentNode) vn.elm.parentNode.removeChild(vn.elm);
    vn.elm = null;
    return;
  }
  if (vn.k === 1) {
    for (const c of vn.ch) if (c.k !== 2) unmount(c);
    if (vn.elm && vn.elm.parentNode) vn.elm.parentNode.removeChild(vn.elm);
    vn.elm = null;
  }
}

function patch(o, n, ctx) {
  if (!sameType(o, n)) {
    const elm = create(n, ctx);
    if (o.elm && o.elm.parentNode) o.elm.parentNode.insertBefore(elm, o.elm);
    unmount(o);
    return elm;
  }
  n.elm = o.elm;
  if (n.k === 2) {
    if (o.s !== n.s) n.elm.nodeValue = n.s;
    return n.elm;
  }
  n.ctx = ctx;
  if (n.k === 3) return patchComp(o, n, ctx);
  n.elm.__wxv = n;
  applyProps(n.elm, o, n);
  patchChildren(n.elm, o.ch, n.ch, ctx);
  if (n.slot) ctx.__newSlotEl = n.elm;
  return n.elm;
}

/**
 * Keyed reconciliation of a flat child list. Keyed nodes match by key + type; unkeyed
 * nodes match by their ordinal among unkeyed nodes + type (WeChat uses the index as the
 * key when wx:key is missing). `container` may be null: slot content whose <slot> is
 * currently absent is kept mounted-less until the slot reappears.
 */
function patchChildren(container, oldCh, newCh, ctx) {
  if (!oldCh) {
    for (const n of newCh) {
      const elm = create(n, ctx);
      // a tab-bar host appended to the page root must stay the last child
      if (container) container.insertBefore(elm, container.__wxTail || null);
    }
    return;
  }
  const oldByKey = new Map();
  const oldUnkeyed = [];
  for (const o of oldCh) {
    const key = o.m ? o.m.key : undefined;
    if (key === undefined) oldUnkeyed.push(o);
    else {
      if (!oldByKey.has(key)) oldByKey.set(key, []);
      oldByKey.get(key).push(o); // several siblings may share a key (multi-root templates)
    }
  }
  const usedOld = new Set();
  let ui = 0;
  let prev = null;
  for (const n of newCh) {
    const key = n.m ? n.m.key : undefined;
    let o = null;
    if (key !== undefined) {
      const bucket = oldByKey.get(key);
      if (bucket) o = bucket.find((x) => !usedOld.has(x) && sameType(x, n)) || null;
    } else if (ui < oldUnkeyed.length) {
      const cand = oldUnkeyed[ui];
      ui++;
      if (sameType(cand, n)) o = cand;
    }
    let elm;
    if (o) {
      usedOld.add(o);
      elm = patch(o, n, ctx);
    } else elm = create(n, ctx);
    if (container) {
      const inPlace = prev ? elm.previousSibling === prev : elm.parentNode === container && elm === container.firstChild;
      if (!inPlace) container.insertBefore(elm, prev ? prev.nextSibling : container.firstChild);
    }
    prev = elm;
  }
  for (const o of oldCh) if (!usedOld.has(o)) unmount(o);
}
