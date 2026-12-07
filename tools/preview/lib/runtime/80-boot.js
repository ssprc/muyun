/* ════════════════════════════════════════════════════════════════════════════
 * runtime/80-boot.js — start-up, "reload app", window-level error capture
 * ════════════════════════════════════════════════════════════════════════════ */

/** Evaluate the compiled WXML of every page/component (once; reload keeps the functions). */
function loadTemplates() {
  const units = [...Object.entries(PAGE_DEFS), ...Object.entries(COMP_DEFS)];
  for (const [name, def] of units) {
    if (typeof def.tpl === "function" || typeof def.tpl !== "string") continue;
    try {
      const unit = new Function("return (" + def.tpl + ")")()($w);
      def.tpl = unit.render; // the compiled unit is { render(data), templates }
    } catch (e) {
      reportError(name, e, "template");
      def.tpl = null;
    }
  }
}

/**
 * (Re)start the mini-program: fresh module cache → app.js → every page and component
 * script → onLaunch/onShow → open the first page (or `initial` when given).
 */
function startApp(initial) {
  hideToast();
  teardownAll();
  resetModules();
  appConfig = null;
  appInstance = null;
  for (const k of Object.keys(pageConfigs)) delete pageConfigs[k];
  for (const k of Object.keys(compConfigs)) delete compConfigs[k];
  behaviorList.length = 0;

  if (Object.prototype.hasOwnProperty.call(MODULES, "app.js")) {
    try {
      requireModule("app.js");
    } catch (e) {
      reportError("app.js", e, "require");
    }
  } else hwarn("app.js is not bundled");

  if (appConfig) {
    appInstance = Object.assign({}, appConfig);
    appInstance.globalData = appConfig.globalData || {};
    appInstance.__id = "app"; // console tag for logs from app.js
  } else hwarn("App() was not called (app.js missing or failed to load)");

  // WeChat evaluates every page/component script at start-up; Page()/Component() register then.
  for (const route of Object.keys(PAGE_DEFS)) {
    PAGE_DEFS[route].dir = dirOf(route);
    const id = route + ".js";
    if (!Object.prototype.hasOwnProperty.call(MODULES, id)) continue;
    pageOwner = id;
    try {
      requireModule(id);
    } catch (e) {
      reportError(route, e, "page script");
      pageConfigs[route] = { error: String((e && e.message) || e) };
    }
    pageOwner = null;
    if (!pageConfigs[route]) pageConfigs[route] = { error: `${route}.js was evaluated but never called Page()` };
  }
  for (const compPath of Object.keys(COMP_DEFS)) {
    COMP_DEFS[compPath].dir = dirOf(compPath);
    const id = compPath + ".js";
    if (!Object.prototype.hasOwnProperty.call(MODULES, id)) continue;
    compOwner = id;
    try {
      requireModule(id);
    } catch (e) {
      reportError(compPath, e, "component script");
    }
    compOwner = null;
    COMP_DEFS[compPath].config = compConfigs[compPath] || null;
  }

  const first = Object.keys(PAGE_DEFS)[0];
  const target = initial && PAGE_DEFS[initial.route] ? initial : { route: first, query: {} };
  lastLaunch = { path: target.route, scene: 1001, query: target.query, shareDate: 0, referrerInfo: {} };
  callLifecycle(appInstance, appInstance, "onLaunch", [lastLaunch], "onLaunch");
  callLifecycle(appInstance, appInstance, "onShow", [lastLaunch], "onShow");
  renderNativeTabBar();

  if (!first) {
    herr("app.json lists no pages");
    return;
  }
  const url = buildUrl(target.route, target.query);
  if (isTabRoute(target.route)) switchTab(url);
  else reLaunch(url);
  hlog(`app started (${Object.keys(PAGE_DEFS).length} pages, ${Object.keys(COMP_DEFS).length} components) → ${target.route}`);
}

function boot() {
  frame = document.getElementById("frame");
  pageHost = document.getElementById("page-host");
  overlayHost = document.getElementById("overlay-host");
  tabBarHost = document.getElementById("tabbar-host");
  decoEl = document.getElementById("deco");

  // Globals page scripts may touch besides the ones they are given as parameters.
  window.__wxConfig = { envVersion: "develop", accountInfo: { appId: APPJSON.appId || "" } };
  window.App = App;
  window.Page = Page;
  window.Component = Component;
  window.Behavior = Behavior;
  window.getApp = getApp;
  window.getCurrentPages = getCurrentPages;
  window.wx = wx;

  window.addEventListener("error", (ev) => {
    const msg = ev.error && ev.error.stack ? String(ev.error.stack) : `${ev.message}${ev.filename ? ` (${ev.filename}:${ev.lineno}:${ev.colno})` : ""}`;
    pushLog("error", "window", msg);
    errors.push("window: " + msg);
  });
  window.addEventListener("unhandledrejection", (ev) => {
    const r = ev.reason;
    const msg = r instanceof Error ? r.stack || r.message : safeStringify(r);
    pushLog("error", "promise", "Unhandled promise rejection: " + msg);
    errors.push("promise: " + msg);
  });

  buildPanel();
  storageLoad();
  wireEvents();
  loadTemplates();
  startApp(routeFromHash());

  // Build-time findings, shown once per page load.
  for (const w of BUILD.buildWarnings || []) pushLog("warn", "build", w);
  for (const e of BUILD.buildErrors || []) herr("[build] " + e);
}

boot();
