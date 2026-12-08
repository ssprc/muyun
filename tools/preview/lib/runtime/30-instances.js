/* ════════════════════════════════════════════════════════════════════════════
 * runtime/30-instances.js — Page/Component instances, setData, observers, rendering
 *
 * A page and a component share most machinery (data + setData + a compiled template
 * + a root element + a list of child vnodes); components add properties, lifetimes,
 * events and the default slot. `renderInstance` is the single entry point.
 * ════════════════════════════════════════════════════════════════════════════ */

const RESERVED_COMPONENT_KEYS = new Set([
  "properties", "data", "options", "lifetimes", "pageLifetimes", "observers", "behaviors", "methods",
  "externalClasses", "relations", "relation",
]);
const LEGACY_LIFETIMES = ["created", "attached", "ready", "moved", "detached"];

// ───────────────────────────── setData paths (`a.b[0].c`) ─────────────────────────────

function parsePath(path) {
  const s = String(path);
  const keys = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "." || c === " ") {
      i++;
      continue;
    }
    if (c === "[") {
      const end = s.indexOf("]", i);
      const raw = s.slice(i + 1, end < 0 ? s.length : end).trim();
      keys.push(/^\d+$/.test(raw) ? parseInt(raw, 10) : raw.replace(/^['"]|['"]$/g, ""));
      i = end < 0 ? s.length : end + 1;
      continue;
    }
    let j = i;
    while (j < s.length && s[j] !== "." && s[j] !== "[") j++;
    keys.push(s.slice(i, j));
    i = j;
  }
  return keys;
}

function setPath(obj, path, value) {
  const keys = parsePath(path);
  if (!keys.length) return;
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (cur[k] == null || typeof cur[k] !== "object") cur[k] = typeof keys[i + 1] === "number" ? [] : {};
    cur = cur[k];
  }
  cur[keys[keys.length - 1]] = value;
}

function getPath(obj, path) {
  let cur = obj;
  for (const k of parsePath(path)) {
    if (cur == null) return undefined;
    cur = cur[k];
  }
  return cur;
}

/** setData: data is updated synchronously, the re-render is batched into a microtask. */
function setData(inst, patch, cb) {
  if (!patch || typeof patch !== "object") {
    reportError(inst.__id, new TypeError("setData: patch must be an object"), "setData");
    return;
  }
  for (const key of Object.keys(patch)) setPath(inst.data, key, patch[key]);
  if (typeof cb === "function") inst.__cbs.push(cb);
  schedule(inst);
  if (inst.__observers.length) runObservers(inst);
}

function buildObservers(spec) {
  const list = [];
  for (const key of Object.keys(spec || {})) {
    if (typeof spec[key] !== "function") continue;
    const fields = key.split(",").map((f) => f.trim()).filter(Boolean);
    list.push({ fields, any: fields.includes("**"), fn: spec[key], sig: undefined });
  }
  return list;
}

/** Observers fire after setData when any observed field (or anything below it) changed. */
function runObservers(inst) {
  if (inst.__obsDepth > 10) {
    hwarn(`${inst.__id}: observers keep triggering each other; stopped after 10 rounds`);
    return;
  }
  inst.__obsDepth++;
  try {
    for (const o of inst.__observers) {
      let sig;
      if (o.any) sig = "#" + Date.now() + Math.random(); // `**` fires on every setData
      else {
        sig = safeStringify(o.fields.map((f) => getPath(inst.data, f)));
        if (sig === o.sig) continue;
      }
      o.sig = sig;
      callSafe(inst.__id, o.fn, inst, o.any ? [] : o.fields.map((f) => getPath(inst.data, f)), `observer ${o.fields.join(", ")}`);
    }
  } finally {
    inst.__obsDepth--;
  }
}

// ───────────────────────────── render scheduling ─────────────────────────────

const pendingRender = [];
const pendingAttach = []; // components created since the last flush, awaiting `attached`
let flushQueued = false;

function schedule(inst) {
  if (inst.__destroyed || inst.__dirty) return;
  inst.__dirty = true;
  pendingRender.push(inst);
  if (!flushQueued) {
    flushQueued = true;
    Promise.resolve().then(flushRenders);
  }
}

function flushRenders() {
  flushQueued = false;
  const list = pendingRender.splice(0);
  // pages first: a parent render already re-renders children whose props changed
  list.sort((a, b) => (a.__depth || 0) - (b.__depth || 0));
  for (const inst of list) if (inst.__dirty && !inst.__destroyed) renderInstance(inst);
  flushAttach();
  updatePanelStack();
}

/** Re-run the compiled template with the instance's data and patch its root element. */
function renderInstance(inst) {
  inst.__dirty = false;
  if (inst.__destroyed || typeof inst.__render !== "function") return;
  const isPage = !!inst.__isPage;
  const focusRec = isPage ? recordFocus(inst.__rootEl) : null;
  inst.__newSlotEl = undefined;
  let vnodes;
  try {
    vnodes = withCtx(inst.__id, () => normChildren(inst.__render(inst.data)));
  } catch (e) {
    reportError(inst.__id, e, "render");
    return;
  }
  patchChildren(inst.__rootEl, inst.__ch, vnodes, inst);
  inst.__ch = vnodes;
  // now that everything is in the tree (and the root's theme class is final)
  refreshPlaceholders(inst.__rootEl);
  if (!isPage) syncSlot(inst);
  else {
    restoreFocus(inst.__rootEl, focusRec);
    flushPendingFocus();
  }
  const cbs = inst.__cbs;
  if (cbs.length) {
    inst.__cbs = [];
    for (const cb of cbs) callSafe(inst.__id, cb, inst, [], "setData callback");
  }
}

/** `attached` fires once the host node is in the visible page; `ready` on the next frame. */
function flushAttach() {
  if (!pendingAttach.length) return;
  const list = pendingAttach.splice(0);
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i];
    if (c.__destroyed || !c.__rootEl || !c.__rootEl.isConnected) continue;
    c.__attached = true;
    callLifecycle(c, c.__lifetimes, "attached");
  }
  for (const c of list) {
    if (!c.__destroyed && c.__attached && c.__page && c.__page.__entry === current) pageLifetime(c, "show");
  }
  requestAnimationFrame(() => {
    for (const c of list) if (!c.__destroyed && c.__attached) callLifecycle(c, c.__lifetimes, "ready");
  });
}

function walkComps(ch, fn) {
  for (const v of ch) {
    if (v.k === 3) fn(v.inst);
    else if (v.k === 1) walkComps(v.ch, fn);
  }
}

function destroyComp(inst) {
  if (!inst || inst.__destroyed) return;
  inst.__destroyed = true;
  inst.__dirty = false;
  walkComps(inst.__ch, destroyComp);
  if (inst.__page && inst.__page.__allComps) inst.__page.__allComps.delete(inst);
  callLifecycle(inst, inst.__lifetimes, "detached");
}

function pageLifetime(comp, name) {
  const fn = comp.__pageLifetimes[name];
  if (typeof fn === "function") callSafe(comp.__id, fn, comp, [], "pageLifetimes." + name);
}

function compsPageLifetime(entry, name) {
  if (!entry.inst) return;
  for (const c of [...entry.inst.__allComps]) if (!c.__destroyed) pageLifetime(c, name);
}

// ───────────────────────────── custom components ─────────────────────────────

function defaultValueFor(type) {
  if (type === String) return "";
  if (type === Number) return 0;
  if (type === Boolean) return false;
  if (type === Array) return [];
  if (type === Object) return {};
  return null;
}

/** properties: `{ x: String }` | `{ x: { type, value } }` | `{ x: null }` */
function normalizeProperties(props) {
  const out = {};
  for (const name of Object.keys(props || {})) {
    const p = props[name];
    if (p == null) out[name] = { type: null, value: null };
    else if (typeof p === "function") out[name] = { type: p, value: defaultValueFor(p) };
    else out[name] = { type: p.type || null, value: p.value !== undefined ? p.value : defaultValueFor(p.type), observer: p.observer };
  }
  return out;
}

/** Attribute strings are converted to the declared property type (`size="22"` -> 22). */
function coerce(type, v) {
  if (type === Number && typeof v === "string" && v.trim() !== "" && !isNaN(Number(v))) return Number(v);
  if (type === Boolean && typeof v === "string") return v !== "false";
  if (type === String && typeof v === "number") return String(v);
  return v;
}

function updateProps(inst, vn, initial) {
  const defs = inst.__propDefs;
  if (!defs || !vn) return;
  const a = vn.a || EMPTY;
  let changed = false;
  for (const name in defs) {
    const d = defs[name];
    const v = Object.prototype.hasOwnProperty.call(a, name) ? coerce(d.type, a[name]) : clone(d.value);
    if (!initial && inst.data[name] === v) continue;
    const old = inst.data[name];
    inst.data[name] = v;
    changed = true;
    if (!initial && typeof d.observer === "function") callSafe(inst.__id, d.observer, inst, [v, old], `observer of property "${name}"`);
  }
  if (changed && !initial) {
    schedule(inst);
    if (inst.__observers.length) runObservers(inst);
  }
}

function createComponentInstance(def, opts) {
  const cfg = def.config || {};
  const merged = mergeBehaviors(cfg);
  const inst = {};
  inst.__isComp = true;
  inst.is = def.path;
  inst.__id = def.path;
  inst.__def = def;
  inst.__page = opts.page || null;
  inst.__hostVn = opts.hostVn || null;
  inst.__rootEl = opts.host;
  inst.__compMap = def.compMap || {};
  inst.__render = def.tpl || null;
  inst.__ch = [];
  inst.__dirty = false;
  inst.__cbs = [];
  inst.__depth = opts.depth || 1;
  inst.__dir = def.dir || "";
  inst.__slotEl = null;
  inst.__obsDepth = 0;
  inst.__propDefs = normalizeProperties(Object.assign({}, merged.properties, cfg.properties));
  const data = Object.assign({}, clone(merged.data), clone(cfg.data || {}));
  for (const name in inst.__propDefs) data[name] = clone(inst.__propDefs[name].value); // properties live in data too
  inst.data = data;
  inst.__observers = buildObservers(Object.assign({}, merged.observers, cfg.observers));

  // methods and custom fields sit directly on the instance (`this.method()`)
  for (const k of Object.keys(cfg)) if (!RESERVED_COMPONENT_KEYS.has(k)) inst[k] = cfg[k];
  Object.assign(inst, merged.methods, cfg.methods || {});

  const legacyLifetimes = {};
  for (const name of LEGACY_LIFETIMES) if (typeof cfg[name] === "function") legacyLifetimes[name] = cfg[name];
  inst.__lifetimes = Object.assign({}, merged.lifetimes, legacyLifetimes, cfg.lifetimes || {});
  inst.__pageLifetimes = Object.assign({}, merged.pageLifetimes, { show: cfg.show, hide: cfg.hide }, cfg.pageLifetimes || {});

  inst.properties = new Proxy(
    {},
    {
      get: (_t, k) => inst.data[k],
      has: (_t, k) => k in inst.__propDefs,
    },
  );
  inst.setData = (patch, cb) => setData(inst, patch, cb);
  inst.triggerEvent = (name, detail, options) => triggerEvent(inst, name, detail, options);
  inst.selectComponent = (sel) => selectComponent(inst, sel, false);
  inst.selectAllComponents = (sel) => selectComponent(inst, sel, true);
  inst.createSelectorQuery = () => new SelectorQuery(inst.__rootEl, inst);
  inst.createIntersectionObserver = notShimmed("createIntersectionObserver");
  inst.getPageId = () => (inst.__page && inst.__page.__id) || "";
  Object.defineProperty(inst, "id", { get: () => (inst.__hostVn && inst.__hostVn.a && inst.__hostVn.a.id) || "", enumerable: true });
  Object.defineProperty(inst, "dataset", { get: () => (inst.__hostVn && inst.__hostVn.m && inst.__hostVn.m.ds) || {}, enumerable: true });

  if (inst.__page && inst.__page.__allComps) inst.__page.__allComps.add(inst);
  if (inst.__hostVn) updateProps(inst, inst.__hostVn, true);
  callLifecycle(inst, inst.__lifetimes, "created");
  return inst;
}

/**
 * Parent content for the default <slot> is rendered in the parent's scope but lives
 * inside the component's DOM. The slot element is `display: contents`; when a re-render
 * of the component replaces (or removes) it, the existing child nodes are moved along.
 */
function syncSlot(inst) {
  const slotEl = inst.__newSlotEl || null;
  if (slotEl === inst.__slotEl) return;
  inst.__slotEl = slotEl;
  const hv = inst.__hostVn;
  if (!hv) return;
  if (slotEl) {
    for (const c of hv.ch) if (c.elm) slotEl.appendChild(c.elm);
  } else {
    for (const c of hv.ch) if (c.elm && c.elm.parentNode) c.elm.parentNode.removeChild(c.elm);
  }
}

function createComp(vn, ctx) {
  const path = ctx && ctx.__compMap ? ctx.__compMap[vn.name] : null;
  const def = path ? COMP_DEFS[path] : null;
  if (!def) {
    hwarn(`<${vn.name}> is not declared in usingComponents for this template — rendered as a placeholder`);
    vn.k = 1;
    vn.tag = vn.name;
    return create(vn, ctx);
  }
  const host = document.createElement("wx-" + vn.name);
  host.setAttribute("is", path);
  vn.elm = host;
  vn.ctx = ctx;
  host.__wxv = vn;
  applyGeneric(host, null, vn);
  const inst = createComponentInstance(def, { page: ctx.__page, hostVn: vn, host, depth: (ctx.__depth || 0) + 1 });
  vn.inst = inst;
  renderInstance(inst);
  syncSlot(inst);
  for (const c of vn.ch) {
    const elm = create(c, ctx);
    if (inst.__slotEl) inst.__slotEl.appendChild(elm);
  }
  pendingAttach.push(inst);
  return host;
}

function patchComp(o, n, ctx) {
  if (!o.inst || o.inst.__destroyed) {
    const elm = createComp(n, ctx);
    if (o.elm && o.elm.parentNode) o.elm.parentNode.insertBefore(elm, o.elm);
    unmount(o);
    return elm;
  }
  const inst = o.inst;
  n.inst = inst;
  n.elm = o.elm;
  n.ctx = ctx;
  n.elm.__wxv = n;
  inst.__hostVn = n;
  applyGeneric(n.elm, o, n);
  updateProps(inst, n, false);
  if (inst.__dirty) renderInstance(inst); // before slot content: the slot element may have been replaced
  patchChildren(inst.__slotEl, o.ch, n.ch, ctx);
  return n.elm;
}

/** `bind:whatever` / `catch:whatever` on the component tag; bubbles up through host nodes when asked. */
function triggerEvent(inst, name, detail, options) {
  const bubbles = !!(options && options.bubbles);
  const hv = inst.__hostVn;
  if (!hv || !hv.elm) {
    hwarn(`triggerEvent("${name}") on ${inst.__id}: the component has no host node`);
    return;
  }
  let cur = hv.elm;
  while (cur && cur !== frame) {
    const vn = cur.__wxv;
    if (vn && vn.m && vn.m.on && vn.m.on[name]) {
      const h = vn.m.on[name];
      fire(vn, name, detail, hv);
      if (h.c & 1) return;
    }
    if (!bubbles) return;
    cur = cur.parentElement;
  }
}

function selectComponent(inst, sel, all) {
  const root = inst.__rootEl;
  if (!root) return all ? [] : null;
  let nodes;
  try {
    nodes = root.querySelectorAll(translateSelector(sel));
  } catch (e) {
    hwarn(`selectComponent("${sel}"): invalid selector`);
    return all ? [] : null;
  }
  const set = new Set(nodes);
  const out = [];
  for (const c of inst.__page ? [...inst.__page.__allComps] : []) {
    if (c.__rootEl && set.has(c.__rootEl)) {
      if (!all) return c;
      out.push(c);
    }
  }
  return all ? out : null;
}

// ───────────────────────────── pages ─────────────────────────────

function createPageInstance(def, route, query, entry) {
  const cfg = def.config;
  const inst = {};
  for (const k of Object.keys(cfg)) inst[k] = cfg[k];
  inst.data = clone(cfg.data || {});
  inst.route = route;
  inst.is = route;
  inst.options = query;
  inst.__isPage = true;
  inst.__id = route;
  inst.__entry = entry;
  inst.__page = inst;
  inst.__compMap = def.compMap || {};
  inst.__render = def.tpl || null;
  inst.__ch = [];
  inst.__dirty = false;
  inst.__cbs = [];
  inst.__depth = 0;
  inst.__dir = route.includes("/") ? route.slice(0, route.lastIndexOf("/")) : "";
  inst.__allComps = new Set(); // every live component instance below this page (incl. nested, tab bar)
  inst.__rootEl = entry.rootEl;
  inst.__tabInst = null;
  inst.__observers = [];
  inst.__obsDepth = 0;
  inst.setData = (patch, cb) => setData(inst, patch, cb);
  inst.getTabBar = () => inst.__tabInst;
  inst.selectComponent = (sel) => selectComponent(inst, sel, false);
  inst.selectAllComponents = (sel) => selectComponent(inst, sel, true);
  inst.createSelectorQuery = () => new SelectorQuery(entry.rootEl, inst);
  inst.createIntersectionObserver = notShimmed("createIntersectionObserver");
  inst.getPageId = () => route;
  return inst;
}

// ───────────────────────────── SelectorQuery (boundingClientRect / scrollOffset) ─────────────────────────────

class NodeRef {
  constructor(request) {
    this.__req = request;
  }
  boundingClientRect(cb) {
    this.__req.rect = cb || null;
    return this;
  }
  scrollOffset(cb) {
    this.__req.scroll = cb || null;
    return this;
  }
  fields(spec, cb) {
    this.__req.rect = spec && spec.rect ? cb || null : this.__req.rect;
    this.__req.scroll = spec && spec.scrollOffset ? cb || null : this.__req.scroll;
    this.__req.size = spec && spec.size ? cb || null : null;
    return this;
  }
  context() {
    return this;
  }
  node() {
    return this;
  }
}

class SelectorQuery {
  constructor(scopeEl, inst) {
    this.__scope = scopeEl;
    this.__inst = inst;
    this.__requests = [];
  }
  in(component) {
    return new SelectorQuery(component.__rootEl, component);
  }
  select(sel) {
    return this.__push(sel, false, false);
  }
  selectAll(sel) {
    return this.__push(sel, true, false);
  }
  selectViewport() {
    return this.__push(null, false, true);
  }
  __push(sel, all, viewport) {
    const req = { sel, all, viewport, rect: null, scroll: null, size: null };
    this.__requests.push(req);
    return new NodeRef(req);
  }
  exec(cb) {
    const origin = frame.getBoundingClientRect();
    const results = this.__requests.map((req) => {
      let nodes;
      if (req.viewport) nodes = [frame];
      else {
        try {
          nodes = req.all ? this.__scope.querySelectorAll(translateSelector(req.sel)) : [this.__scope.querySelector(translateSelector(req.sel))];
        } catch (e) {
          hwarn(`createSelectorQuery: invalid selector "${req.sel}"`);
          nodes = [];
        }
        nodes = nodes.filter(Boolean);
      }
      const one = (el) => {
        const r = el.getBoundingClientRect();
        const vn = el.__wxv;
        const out = { id: el.id || "", dataset: (vn && vn.m && vn.m.ds) || {} };
        if (req.rect) Object.assign(out, { left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top, width: r.width, height: r.height });
        if (req.size && !req.rect) Object.assign(out, { width: r.width, height: r.height });
        if (req.scroll) Object.assign(out, { scrollLeft: el.scrollLeft, scrollTop: el.scrollTop, scrollWidth: el.scrollWidth, scrollHeight: el.scrollHeight });
        return out;
      };
      const value = req.all || req.viewport ? nodes.map(one) : nodes.length ? one(nodes[0]) : null;
      return value;
    });
    this.__requests.forEach((req, i) => {
      const fn = req.rect || req.scroll || req.size;
      if (typeof fn === "function") callSafe(this.__inst ? this.__inst.__id : currentTag(), fn, undefined, [results[i]], "createSelectorQuery callback");
    });
    if (typeof cb === "function") callSafe(this.__inst ? this.__inst.__id : currentTag(), cb, undefined, [results], "createSelectorQuery.exec");
    return this;
  }
}
