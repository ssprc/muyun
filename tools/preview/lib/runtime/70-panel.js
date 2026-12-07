/* ════════════════════════════════════════════════════════════════════════════
 * runtime/70-panel.js — dev panel (right of the phone frame) and window.__preview
 *
 * The panel is a plain DOM built on the containers that shell.html provides.
 * `window.__preview` is the automation surface: it drives the same router/shims
 * the panel buttons use, so scripted checks and manual clicks behave identically.
 * ════════════════════════════════════════════════════════════════════════════ */

const panel = {};
let scanInputValue = DEFAULT_SCAN_RESULT;
let lastLaunch = null;

/** WXML tag names inside a CSS selector → DOM tag names (`view.card` → `wx-view.card`). */
function translateSelector(selector) {
  return String(selector).replace(/(^|[\s,+~>(])([A-Za-z_][\w-]*)/g, (m, pre, name) => {
    if (SELECTOR_TAGS[name]) return pre + SELECTOR_TAGS[name];
    if (name === "page") return pre + ".wx-page";
    return m;
  });
}

/** Query within the current page root (which also contains the custom tab bar, if any). */
function scoped(selector, all) {
  if (!current) return all ? [] : null;
  const root = current.rootEl;
  const sel = translateSelector(selector);
  let nodes;
  try {
    const self = root.matches(sel) ? [root] : [];
    nodes = all ? self.concat(Array.from(root.querySelectorAll(sel))) : self[0] || root.querySelector(sel);
  } catch (e) {
    throw new Error(`invalid selector "${selector}"`);
  }
  return nodes || (all ? [] : null);
}

function frameRectOf(el) {
  const o = frame.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { left: r.left - o.left, top: r.top - o.top, right: r.right - o.left, bottom: r.bottom - o.top, x: r.left - o.left, y: r.top - o.top, width: r.width, height: r.height };
}

function buildUrl(route, query) {
  let qs = "";
  if (query != null) {
    qs = typeof query === "string" ? query.replace(/^\?/, "") : queryToString(query);
  }
  return `/${route}${qs ? "?" + qs : ""}`;
}

const resultOf = (r) => ({ ok: !!r.ok, errMsg: r.errMsg });

window.__preview = {
  /** reLaunch to a route with a query object or "a=1&b=2" string */
  open(route, query) {
    return resultOf(reLaunch(buildUrl(route, query)));
  },
  navigateTo(url) {
    return resultOf(navigateTo(url));
  },
  redirectTo(url) {
    return resultOf(redirectTo(url));
  },
  switchTab(url) {
    return resultOf(switchTab(url));
  },
  back(delta) {
    return resultOf(navigateBack(delta));
  },
  /** routes bottom → top */
  stack() {
    return stack.map((e) => e.route);
  },
  route() {
    return current ? current.route : null;
  },
  query() {
    return current ? clone(current.query) : {};
  },
  /** deep-cloned data of the current page (JSON-safe) */
  data() {
    return current && current.inst ? JSON.parse(safeStringify(current.inst.data) || "null") : null;
  },
  setData(patch) {
    if (!current || !current.inst) throw new Error("no current page");
    current.inst.setData(patch);
  },
  /** clear storage, then reload the app */
  reset() {
    shims.clearStorageSync();
    startApp(null);
  },
  /** rerun app.js + page scripts and open the first page (storage is kept) */
  reload() {
    startApp(null);
  },
  storage() {
    return storageAll();
  },
  setStorage(key, value) {
    storageSet(String(key), value);
    renderStoragePanel();
  },
  clearStorage() {
    shims.clearStorageSync();
    renderStoragePanel();
  },
  errors() {
    return errors.slice();
  },
  clearErrors() {
    errors.length = 0;
  },
  /** DOMRect of the first match inside the current page, in frame coordinates */
  rect(selector) {
    const node = scoped(selector, false);
    return node ? frameRectOf(node) : null;
  },
  rects(selector) {
    return scoped(selector, true).map(frameRectOf);
  },
  texts(selector) {
    return scoped(selector, true).map((node) => node.innerText);
  },
  count(selector) {
    return scoped(selector, true).length;
  },
  /** WXML tag names of the matches (`view`, `nav`, …) */
  tags(selector) {
    return scoped(selector, true).map((node) => (node.__wxv ? node.__wxv.tag || node.__wxv.name : node.tagName.toLowerCase()));
  },
  setScanResult(value) {
    scanInputValue = String(value);
    if (panel.scanInput) panel.scanInput.value = scanInputValue;
  },
  version: BUILD.generatedAt || "",
};

// ───────────────────────────── panel DOM ─────────────────────────────

function renderRoutes() {
  panel.routeList.textContent = "";
  for (const route of Object.keys(PAGE_DEFS)) {
    const tab = isTabRoute(route);
    const li = document.createElement("li");
    li.setAttribute("data-route", route);
    li.title = (PAGE_DEFS[route].title || "") + (tab ? " (tab page)" : "");
    li.appendChild(el("span", "tab-mark" + (tab ? " is-tab" : ""), tab ? "tab" : "page"));
    li.appendChild(el("span", "route-text", route));
    li.addEventListener("click", () => reLaunch(buildUrl(route, panel.queryInput.value)));
    panel.routeList.appendChild(li);
  }
  updatePanelStack();
}

function updatePanelStack() {
  if (!panel.stackList) return;
  panel.stackList.textContent = "";
  stack.forEach((e, i) => panel.stackList.appendChild(el("li", "stack-item" + (i === stack.length - 1 ? " is-current" : ""), e.route)));
  for (const li of panel.routeList.children) li.classList.toggle("is-current", !!current && li.getAttribute("data-route") === current.route);
  panel.curRoute.textContent = current ? current.route : "—";
}

function renderStoragePanel() {
  if (panel.storageText && document.activeElement !== panel.storageText) panel.storageText.value = JSON.stringify(storageAll(), null, 2);
}

function applyStorageText() {
  let data;
  try {
    data = JSON.parse(panel.storageText.value);
  } catch (e) {
    hwarn(`storage JSON does not parse: ${e.message}`);
    return;
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    hwarn("storage JSON must be an object of key → value");
    return;
  }
  shims.clearStorageSync();
  for (const [k, v] of Object.entries(data)) storageSet(k, v);
  hlog(`storage replaced (${Object.keys(data).length} keys)`);
}

function doShare() {
  const inst = current && current.inst;
  if (!inst) return;
  if (typeof inst.onShareAppMessage !== "function") {
    hlog(`${current.route}: no onShareAppMessage()`);
    return;
  }
  const res = callSafe(inst.__id, inst.onShareAppMessage, inst, [{ from: "button", target: {} }], "onShareAppMessage");
  pushLog(res ? "info" : "warn", "share", `onShareAppMessage() → ${safeStringify(res)}`);
}

function buildPanel() {
  consoleEl = document.getElementById("console");
  panel.routeList = document.getElementById("route-list");
  panel.stackList = document.getElementById("stack-list");
  panel.queryInput = document.getElementById("query-input");
  panel.scanInput = document.getElementById("scan-input");
  panel.storageText = document.getElementById("storage-text");
  panel.curRoute = document.getElementById("cur-route");
  inspectOut = document.getElementById("inspect-out");

  const on = (id, type, fn) => {
    const node = document.getElementById(id);
    if (node) node.addEventListener(type, fn);
  };
  on("btn-reload", "click", () => startApp(null));
  on("btn-reset", "click", () => window.__preview.reset());
  on("btn-clear-storage", "click", () => {
    shims.clearStorageSync();
    renderStoragePanel();
    hlog("storage cleared");
  });
  on("btn-back", "click", () => navigateBack(1));
  on("btn-share", "click", doShare);
  on("btn-clear-log", "click", () => {
    consoleEl.textContent = "";
  });
  on("btn-storage-apply", "click", applyStorageText);
  on("btn-storage-refresh", "click", renderStoragePanel);
  on("btn-open", "click", () => {
    const route = current ? current.route : Object.keys(PAGE_DEFS)[0];
    if (route) reLaunch(buildUrl(route, panel.queryInput.value));
  });
  on("query-input", "keydown", (ev) => {
    if (ev.key === "Enter" && current) reLaunch(buildUrl(current.route, panel.queryInput.value));
  });
  on("chk-inspect", "change", (ev) => {
    inspectorOn = ev.target.checked;
    if (!inspectorOn) clearInspect();
  });
  panel.scanInput.value = scanInputValue;
  panel.scanInput.addEventListener("input", () => {
    scanInputValue = panel.scanInput.value;
  });

  renderRoutes();
  renderStoragePanel();
  for (const entry of logBuffer.splice(0)) appendLog(entry);
}
