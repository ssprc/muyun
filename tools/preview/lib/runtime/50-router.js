/* ════════════════════════════════════════════════════════════════════════════
 * runtime/50-router.js — page stack, lifecycle order, tab bar
 *
 * Only the top of `stack` is visible; hidden pages keep their DOM, data and scroll
 * position. Tab pages additionally live in `tabCache` while they are not on the stack
 * (switchTab closes every non-tab page but never unloads a tab page; reLaunch does).
 *
 * Lifecycle order (mirrors WeChat):
 *   navigateTo   : onHide (old) → onLoad → onShow → first render → onReady
 *   navigateBack : onUnload (popped) → onShow (revealed)
 *   redirectTo   : onUnload (old top) → onLoad → onShow …
 *   switchTab    : onHide → onUnload of all non-tab pages → onShow (or load) of the tab
 * ════════════════════════════════════════════════════════════════════════════ */

const stack = []; // bottom → top
const tabCache = new Map(); // route -> entry of a tab page that is alive but off the stack
let current = null;

function isTabRoute(route) {
  return TAB_ROUTES.has(route);
}

function decodePart(s) {
  try {
    return decodeURIComponent(s);
  } catch (e) {
    return s;
  }
}

function parseQuery(qs) {
  const query = {};
  for (const pair of String(qs || "").split("&")) {
    if (!pair) continue;
    const eq = pair.indexOf("=");
    const k = decodePart(eq >= 0 ? pair.slice(0, eq) : pair);
    query[k] = eq >= 0 ? decodePart(pair.slice(eq + 1).replace(/\+/g, " ")) : "";
  }
  return query;
}

function queryToString(query) {
  return Object.keys(query)
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(query[k])}`)
    .join("&");
}

/** `/pages/detail/detail?id=0007&from=x` → { ok, route, query }; unregistered pages are an error. */
function parseUrl(url) {
  if (url == null || String(url).trim() === "") return navError("navigation", "url is empty");
  let s = String(url).trim();
  const hash = s.indexOf("#");
  if (hash >= 0) s = s.slice(0, hash);
  const qi = s.indexOf("?");
  const route = (qi >= 0 ? s.slice(0, qi) : s).replace(/^\/+|\/+$/g, "");
  const query = qi >= 0 ? parseQuery(s.slice(qi + 1)) : {};
  if (!PAGE_DEFS[route]) return navError("navigation", `page "${route}" is not registered in app.json pages (url: ${url})`);
  return { ok: true, route, query };
}

/** A refused navigation: logged with the api name; `errMsg` itself has no "api:fail" prefix (the wx shim adds it). */
function navError(api, errMsg) {
  herr(`${api}:fail ${errMsg}`);
  return { ok: false, errMsg };
}

// ───────────────────────────── entries ─────────────────────────────

function failEntry(entry, message) {
  entry.error = message;
  entry.rootEl.textContent = "";
  const box = document.createElement("div");
  box.className = "wx-page-error";
  const title = document.createElement("div");
  title.className = "wx-page-error-title";
  title.textContent = `页面无法在预览中打开：${entry.route}`;
  const body = document.createElement("pre");
  body.textContent = message + "\n\nSee the console panel for details (build errors are listed by build.js / check.js too).";
  box.appendChild(title);
  box.appendChild(body);
  entry.rootEl.appendChild(box);
  herr(message);
}

function createEntry(route, query) {
  const def = PAGE_DEFS[route];
  const isTab = isTabRoute(route);
  const rootEl = document.createElement("div");
  rootEl.className = "wx-page" + (isTab && !CUSTOM_TAB_BAR ? " wx-page--tab" : "");
  rootEl.setAttribute("data-route", route);
  rootEl.style.display = "none";
  pageHost.appendChild(rootEl);
  const entry = { route, query, rootEl, inst: null, tabInst: null, tabEl: null, isTab, readyFired: false, scrollTop: 0, atBottom: false, unloaded: false, error: null };
  if (!def || typeof def.tpl !== "function") {
    failEntry(entry, `WXML of "${route}" is missing or failed to compile`);
    return entry;
  }
  const reg = pageConfigs[route];
  if (!reg || !reg.config) {
    failEntry(entry, reg && reg.error ? `page script failed to load: ${reg.error}` : `"${route}.js" did not call Page()`);
    return entry;
  }
  try {
    entry.inst = createPageInstance(Object.assign({}, def, { config: reg.config }), route, query, entry);
  } catch (e) {
    reportError(route, e, "create page");
    failEntry(entry, String((e && e.message) || e));
  }
  return entry;
}

/**
 * One custom tab bar instance per tab page, living inside the page root (so it inherits
 * the `page` CSS variables) as the last child, above the page content.
 */
function attachTabBar(entry) {
  if (!CUSTOM_TAB_BAR || !entry.isTab || !entry.inst) return;
  const def = COMP_DEFS[BUILD.customTabBar.path];
  if (!def || !def.config) {
    hwarn(`custom-tab-bar script is not usable (${BUILD.customTabBar.path}.js must call Component())`);
    return;
  }
  const host = document.createElement("div");
  host.className = "wx-tabbar";
  host.setAttribute("is", def.path);
  entry.rootEl.appendChild(host);
  entry.rootEl.__wxTail = host; // patchChildren keeps the page's own nodes before it
  entry.tabEl = host;
  const inst = createComponentInstance(def, { page: entry.inst, hostVn: null, host, depth: 1 });
  entry.tabInst = inst;
  entry.inst.__tabInst = inst;
  renderInstance(inst);
  pendingAttach.push(inst);
}

function showEntry(entry) {
  current = entry;
  entry.rootEl.style.display = "";
  if (entry.scrollTop) entry.rootEl.scrollTop = entry.scrollTop;
  updateHash(entry);
  updateTabBarVisibility();
  callLifecycle(entry.inst, entry.inst, "onShow", [], "onShow");
  compsPageLifetime(entry, "show");
  updatePanelStack();
}

function hideEntry(entry) {
  if (!entry) return;
  entry.scrollTop = entry.rootEl.scrollTop;
  entry.rootEl.style.display = "none";
  callLifecycle(entry.inst, entry.inst, "onHide", [], "onHide");
  compsPageLifetime(entry, "hide");
  current = null;
}

function unloadEntry(entry) {
  entry.unloaded = true;
  if (entry.inst) {
    callLifecycle(entry.inst, entry.inst, "onUnload", [], "onUnload");
    for (const c of [...entry.inst.__allComps]) destroyComp(c);
  }
  if (entry.rootEl.parentNode) entry.rootEl.parentNode.removeChild(entry.rootEl);
  if (current === entry) current = null;
}

/** Bring a freshly created entry up: onLoad → onShow → first render → (next frame) onReady. */
function openEntry(entry) {
  current = entry;
  entry.rootEl.style.display = "";
  updateHash(entry);
  attachTabBar(entry); // before onShow: pages call this.getTabBar() in onShow
  const inst = entry.inst;
  callLifecycle(inst, inst, "onLoad", [entry.query], "onLoad");
  callLifecycle(inst, inst, "onShow", [], "onShow");
  if (inst) renderInstance(inst); // first paint now rather than in the microtask
  // components created by the first render get attached → pageLifetimes.show in flushAttach()
  flushAttach();
  if (inst && !entry.readyFired) {
    entry.readyFired = true;
    requestAnimationFrame(() => {
      if (!entry.unloaded) callLifecycle(entry.inst, entry.inst, "onReady", [], "onReady");
    });
  }
  updateTabBarVisibility();
  updatePanelStack();
}

// ───────────────────────────── navigation ─────────────────────────────

function navigateTo(url) {
  const p = parseUrl(url);
  if (!p.ok) return p;
  if (isTabRoute(p.route)) return navError("navigateTo", `can not navigateTo a tabbar page (${p.route}) — use switchTab`);
  if (stack.length >= MAX_STACK) return navError("navigateTo", `webview count limit exceed (${MAX_STACK})`);
  hideEntry(current);
  const entry = createEntry(p.route, p.query);
  stack.push(entry);
  openEntry(entry);
  return { ok: true };
}

function redirectTo(url) {
  const p = parseUrl(url);
  if (!p.ok) return p;
  if (isTabRoute(p.route)) return navError("redirectTo", `can not redirectTo a tabbar page (${p.route})`);
  const old = stack.pop();
  if (old) {
    old.rootEl.style.display = "none";
    unloadEntry(old);
  }
  current = null;
  const entry = createEntry(p.route, p.query);
  stack.push(entry);
  openEntry(entry);
  return { ok: true };
}

function navigateBack(delta) {
  const d = Math.max(1, Math.floor(Number(delta) || 1));
  if (stack.length <= 1) return navError("navigateBack", "cannot navigate back at first page");
  const n = Math.min(d, stack.length - 1);
  hideEntry(current);
  for (let i = 0; i < n; i++) unloadEntry(stack.pop());
  showEntry(stack[stack.length - 1]);
  return { ok: true };
}

function switchTab(url) {
  const p = parseUrl(url);
  if (!p.ok) return p;
  if (!isTabRoute(p.route)) return navError("switchTab", `can not switch to no-tabBar page (${p.route})`);
  if (current && current.route === p.route) return { ok: true };
  hideEntry(current);
  while (stack.length) {
    const e = stack.pop();
    if (isTabRoute(e.route)) tabCache.set(e.route, e); // stays alive with its state
    else unloadEntry(e);
  }
  const cached = tabCache.get(p.route);
  if (cached) {
    tabCache.delete(p.route);
    stack.push(cached);
    showEntry(cached);
  } else {
    const entry = createEntry(p.route, p.query);
    stack.push(entry);
    openEntry(entry);
  }
  return { ok: true };
}

function reLaunch(url) {
  const p = parseUrl(url);
  if (!p.ok) return p;
  hideEntry(current);
  for (const e of stack) unloadEntry(e);
  stack.length = 0;
  for (const e of tabCache.values()) unloadEntry(e);
  tabCache.clear();
  const entry = createEntry(p.route, p.query);
  stack.push(entry);
  openEntry(entry);
  return { ok: true };
}

function teardownAll() {
  if (current) callLifecycle(current.inst, current.inst, "onHide", [], "onHide");
  current = null;
  for (const e of stack) unloadEntry(e);
  stack.length = 0;
  for (const e of tabCache.values()) unloadEntry(e);
  tabCache.clear();
  pageHost.textContent = "";
  tabBarHost.textContent = "";
  overlayHost.textContent = "";
  pendingAttach.length = 0;
  pendingRender.length = 0;
}

// ───────────────────────────── native-style tab bar (tabBar.custom absent/false) ─────────────────────────────

function renderNativeTabBar() {
  tabBarHost.textContent = "";
  if (CUSTOM_TAB_BAR || !(TAB_BAR.list || []).length) return;
  const bar = document.createElement("div");
  bar.className = "wx-tabbar-native";
  bar.style.background = TAB_BAR.backgroundColor || "#f7f7f7";
  bar.style.borderTopColor = TAB_BAR.borderStyle === "black" ? "rgba(0,0,0,.33)" : "#fff";
  for (const item of TAB_BAR.list) {
    const b = document.createElement("div");
    b.className = "wx-tabbar-native-item";
    b.setAttribute("data-route", item.pagePath);
    b.textContent = item.text || "";
    b.style.setProperty("--wx-tab-color", TAB_BAR.color || "#999");
    b.style.setProperty("--wx-tab-selected", TAB_BAR.selectedColor || "#1aad19");
    b.addEventListener("click", () => switchTab("/" + item.pagePath));
    bar.appendChild(b);
  }
  tabBarHost.appendChild(bar);
}

function updateTabBarVisibility() {
  const bar = tabBarHost.firstElementChild;
  if (!bar) return;
  bar.style.display = current && current.isTab ? "" : "none";
  for (const b of tabBarHost.querySelectorAll(".wx-tabbar-native-item")) {
    b.classList.toggle("is-on", !!current && b.getAttribute("data-route") === current.route);
  }
}

// ───────────────────────────── URL hash = current route (survives a browser refresh) ─────────────────────────────

function updateHash(entry) {
  if (!entry) return;
  const qs = queryToString(entry.query);
  try {
    history.replaceState(null, "", `#/${entry.route}${qs ? "?" + qs : ""}`);
  } catch (e) {
    /* file:// or sandboxed contexts may refuse */
  }
}

function routeFromHash() {
  const m = /^#\/?([^?]*)(?:\?(.*))?$/.exec(location.hash || "");
  if (!m || !m[1] || !PAGE_DEFS[m[1]]) return null;
  return { route: m[1], query: parseQuery(m[2] || "") };
}
