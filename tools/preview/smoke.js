#!/usr/bin/env node
"use strict";
/**
 * smoke.js — run the built preview in headless Edge/Chrome and check the harness.
 *
 *   node tools/preview/build.js && node tools/preview/smoke.js [--out <dir>] [--port 8789] [--shot <png>]
 *
 * No npm dependencies: the browser is driven through the DevTools protocol with Node's
 * built-in WebSocket. A tiny static server serves ONLY the output directory on
 * 127.0.0.1 (port 8770–8790) and both the server and the browser are closed at the end.
 *
 * The checks are project-independent: every route opens without runtime errors,
 * navigateTo/back/redirectTo/switchTab keep the stack consistent, inputs accept typing
 * without losing focus, overlays work, and the __preview helpers answer.
 */
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const HERE = __dirname;
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".svg": "image/svg+xml", ".webp": "image/webp", ".css": "text/css; charset=utf-8" };

function parseArgs(argv) {
  const args = { out: path.join(HERE, "out"), port: 8789, shot: null, profile: null, cdpPort: 9333 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out") args.out = path.resolve(argv[++i]);
    else if (a === "--port") args.port = Number(argv[++i]);
    else if (a === "--shot") args.shot = path.resolve(argv[++i]);
    else if (a === "--profile") args.profile = path.resolve(argv[++i]);
    else if (a === "--cdp-port") args.cdpPort = Number(argv[++i]);
    else throw new Error(`unknown option ${a}`);
  }
  if (!(args.port >= 8770 && args.port <= 8790)) throw new Error("--port must be within 8770–8790");
  return args;
}

function findBrowser() {
  const candidates = [
    process.env.PREVIEW_BROWSER,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error("no Edge/Chrome found; set PREVIEW_BROWSER to the browser executable");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function serve(outDir, port) {
  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    } catch (e) {
      res.writeHead(400);
      return res.end("bad request");
    }
    if (pathname === "/") pathname = "/index.html";
    const file = path.normalize(path.join(outDir, pathname));
    if (file !== outDir && !file.startsWith(outDir + path.sep)) {
      res.writeHead(403);
      return res.end("outside the preview root");
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        return res.end("not found");
      }
      res.writeHead(200, { "content-type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

async function connectCdp(port) {
  let target;
  for (let i = 0; i < 40 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = list.find((t) => t.type === "page");
    } catch (e) {
      await sleep(250);
    }
  }
  if (!target) throw new Error("browser did not expose a page target");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error("cannot connect to the browser debugger"));
  });
  let id = 0;
  const pending = new Map();
  const cdp = { exceptions: [], consoleErrors: [], ws };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.rej(new Error(msg.error.message));
      else p.res(msg.result);
      return;
    }
    if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params.exceptionDetails;
      cdp.exceptions.push((d.exception && d.exception.description) || d.text);
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      cdp.consoleErrors.push(msg.params.args.map((a) => (a.value !== undefined ? a.value : a.description)).join(" "));
    }
  };
  cdp.send = (method, params) => new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params: params || {} }));
  });
  cdp.close = () => ws.close();
  return cdp;
}

async function evalJs(cdp, expression) {
  const r = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`page exception: ${(r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text}`);
  return r.result.value;
}

/**
 * Checks for fixtures/kitchen-sink (pages/index/index.json has "kitchen": true): every
 * emulated feature that a typical project does not use, so the harness stays honest.
 * Returns the number of errors the checks intentionally produced (already consumed).
 */
async function kitchenChecks(cdp, evalJs, check, sleep) {
  const ev = (expression) => evalJs(cdp, expression);
  await ev("__preview.open('pages/index/index')");
  await sleep(400);
  const d = await ev("__preview.data()");
  check("K: CommonJS chain, getApp().globalData", d.marker === "kitchen" && d.utilSum === 3 && d.mul === 6 && d.appLaunched === 1, JSON.stringify({ utilSum: d.utilSum, mul: d.mul, appLaunched: d.appLaunched }));
  check(
    "K: <template> spread / combine / key:value data + wx:key",
    JSON.stringify(await ev("__preview.texts('.t-combine')")) === JSON.stringify(["a=1;b=2;extra=E;flag=false;id=1", "a=3;b=4;extra=E;flag=true;id=2"]) &&
      JSON.stringify(await ev("__preview.texts('.t-pair')")) === JSON.stringify(["7-eight", "E-5"]),
    JSON.stringify([await ev("__preview.texts('.t-combine')"), await ev("__preview.texts('.t-pair')")]),
  );
  check("K: wx:if / wx:elif / wx:else chain", (await ev("__preview.texts('.chain')"))[0] === "one");
  await ev("document.querySelector('.btn-state').click()");
  await sleep(100);
  check("K: chain re-evaluates after setData", (await ev("__preview.texts('.chain')"))[0] === "many");
  check("K: standalone wx:if and wx:for + wx:if on one element", (await ev("__preview.count('.solo-if')")) === 0 && JSON.stringify(await ev("__preview.texts('.for-if')")) === JSON.stringify(["1", "2"]));
  check(
    "K: wx:for over a number + nested loops reusing loop names",
    JSON.stringify(await ev("__preview.texts('.num-loop')")) === JSON.stringify(["0:0", "1:1", "2:2"]) &&
      JSON.stringify(await ev("__preview.texts('.nested-in')")) === JSON.stringify(["0-0-x", "0-1-y", "1-0-z"]),
  );
  check(
    "K: unknown tag → div[data-unknown-tag], hidden attribute",
    (await ev("__preview.tags('.unknown')"))[0] === "swiper" && (await ev('__preview.count(\'div[data-unknown-tag="swiper"]\')')) === 1 &&
      (await ev("getComputedStyle(document.querySelector('.hid')).display")) === "none" && (await ev("getComputedStyle(document.querySelector('.hid2')).display")) !== "none",
  );
  check(
    "K: page {} selector, rpx in WXSS / inline style / @media",
    (await ev("getComputedStyle(document.querySelector('.box')).color")) === "rgb(255, 0, 0)" && Math.round((await ev("__preview.rect('.box')")).width) === 52 &&
      Math.round((await ev("__preview.rect('.box-rpx')")).height) === 21 && parseFloat(await ev("getComputedStyle(document.querySelector('.page')).paddingTop")) === 10.4,
    JSON.stringify([await ev("getComputedStyle(document.querySelector('.box')).color"), await ev("__preview.rect('.box').width"), await ev("__preview.rect('.box-rpx').height"), await ev("getComputedStyle(document.querySelector('.page')).paddingTop")]),
  );

  // custom component: host node, coerced properties, nested component, slot, observers, event
  const comp = await ev("(function(){ var b = document.querySelector('wx-badge'); return { text: b.innerText.replace(/\\s+/g, ' '), flag: b.querySelector('.badge').classList.contains('is-flag'), dot: !!b.querySelector('wx-dot .dot'), dotSize: b.querySelector('.dot').style.width, slot: b.querySelector('.slot-content').textContent, is: b.getAttribute('is') }; })()");
  check("K: component host, property coercion, nested component, default slot", comp.is === "components/badge/index" && comp.flag === true && comp.dot && comp.dotSize === "4px" && comp.slot === "slot E" && /(^|\s)5(\s|$)/.test(comp.text) && /att=true ready=true/.test(comp.text), JSON.stringify(comp));
  await ev("document.querySelector('.btn-count').click()");
  await sleep(150);
  const after = await ev("document.querySelector('wx-badge .badge-meta').textContent + '|' + document.querySelector('.badge-count').textContent");
  check("K: parent re-render updates component props, observers + lifetimes run once", after === "obs=2 att=true ready=true shown=1|6", after);
  await ev("document.querySelector('wx-badge .badge').click()");
  await sleep(100);
  check("K: triggerEvent → page handler with detail, host id/dataset", (await ev("__preview.data()")).fromBadge === "12@b1:true", (await ev("__preview.data()")).fromBadge);

  // catch / bind bubbling
  await ev("document.querySelector('.inner-catch').click()");
  await sleep(60);
  await ev("document.querySelector('.inner-bind').click()");
  await sleep(60);
  const taps = await ev("__preview.data().outerTaps + '/' + __preview.data().innerTaps");
  check("K: catchtap stops bubbling, bindtap bubbles", taps === "1/2", taps);

  // keyed list: typing goes through setData paths, focus is kept, reorder keeps the nodes
  await ev("document.querySelector('.item-input').focus()");
  await cdp.send("Input.insertText", { text: "hello" });
  await sleep(150);
  const typed = await ev("__preview.data().items[0].id + '=' + __preview.data().items[0].val + ' focus=' + (document.activeElement === document.querySelector('.item-input'))");
  await ev("document.querySelector('.btn-reverse').click()");
  await sleep(150);
  const order = await ev("Array.from(document.querySelectorAll('.item')).map(function(i){ return i.querySelector('.item-name').textContent + ':' + i.querySelector('.item-input').value; }).join(',')");
  check("K: setData path items[0].val, focus kept while typing, wx:key keeps nodes on reorder", typed === "a=hello focus=true" && order === "C:,B:,A:hello", `${typed} → ${order}`);

  // picker mode="region"
  await ev("document.querySelector('.pick').click()");
  await sleep(100);
  const sheet = await ev("!!document.querySelector('.wx-region-sheet') && document.querySelectorAll('.wx-region-input')[1].value");
  await ev("(function(){ var i = document.querySelectorAll('.wx-region-input'); document.querySelector('.wx-region-actions .wx-modal-btn-confirm').click(); })()");
  await sleep(100);
  const reg = await ev("__preview.data().regionText + ' ' + __preview.data().regionCode");
  check("K: picker mode=region opens a dialog and fires bindchange", sheet === "杭州市" && reg === "浙江省/杭州市/西湖区 330106/310013", reg);

  // scroll-view
  const sv = await ev("(function(){ var s = document.querySelector('.sv'); s.scrollTop = 250; s.dispatchEvent(new Event('scroll')); var c = getComputedStyle(s); return c.overflowY + '/' + c.overflowX + '/' + c.scrollbarWidth; })()");
  await sleep(100);
  check("K: scroll-view scroll-y, hidden scrollbar, bindscrolltolower", sv === "auto/hidden/none" && (await ev("__preview.data()")).lowered === true, sv);

  // focus attr, placeholder-class, maxlength, controlled value, confirm / blur
  await ev("document.querySelector('.btn-focus').click()");
  await sleep(150);
  const ph = await ev("(function(){ var i = document.querySelector('.in-focus'); var c = getComputedStyle(i, '::placeholder'); return { focused: document.activeElement === i, ph: c.color, fs: c.fontSize, max: i.getAttribute('maxlength') }; })()");
  await cdp.send("Input.insertText", { text: "abcdef" });
  await sleep(120);
  const txt = await ev("document.querySelector('.in-focus').value + '|' + __preview.data().text");
  await ev("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); document.activeElement.blur();");
  await sleep(100);
  const fb = await ev("__preview.data().focused + '/' + __preview.data().blurred + '/' + __preview.data().confirmed");
  check("K: focus attr, placeholder-class colour, maxlength, controlled value, bindconfirm/bindblur", ph.focused && ph.ph === "rgb(0, 128, 0)" && ph.fs === "12px" && ph.max === "3" && txt === "ab|ab" && fb === "true/true/ab", `${JSON.stringify(ph)} ${txt} ${fb}`);

  // textarea auto-height
  await ev("document.querySelector('.ta').focus()");
  await cdp.send("Input.insertText", { text: "line\nline\nline" });
  await sleep(150);
  const ta = await ev("Math.round(document.querySelector('.ta').getBoundingClientRect().height) + '/' + __preview.data().ta.length");
  check("K: textarea auto-height grows with content", +ta.split("/")[0] > 30 && ta.split("/")[1] === "14", ta);

  // images
  await sleep(200);
  const img = await ev("(function(){ var d = __preview.data(); var w = document.querySelector('.img-ok'); return d.imgLoaded + ' ' + d.imgError + ' ' + w.querySelector('img').getAttribute('src') + ' ' + getComputedStyle(w.querySelector('img')).objectFit + ' ' + Math.round(w.getBoundingClientRect().width) + 'x' + Math.round(w.getBoundingClientRect().height); })()");
  check("K: image bindload / binderror, widthFix, aspectFit", img === "2x1 true /images/ok.png fill 320x160", img);

  // hover-class and longpress with real mouse events
  const frameOrigin = () => ev("(function(){ var r = document.getElementById('frame').getBoundingClientRect(); return [r.left, r.top]; })()");
  const centre = async (sel) => {
    await ev(`document.querySelector('${sel}').scrollIntoView({ block: 'center' })`);
    // the document itself may scroll too (scrollIntoView scrolls every ancestor): read the origin afterwards
    const o = await frameOrigin();
    const r = await ev(`__preview.rect('${sel}')`);
    return { x: o[0] + r.left + r.width / 2, y: o[1] + r.top + r.height / 2 };
  };
  const hr = await centre(".btn-hover");
  await cdp.send("Input.dispatchMouseEvent", Object.assign({ type: "mousePressed", button: "left", clickCount: 1 }, hr));
  const hovered = await ev("document.querySelector('.btn-hover').classList.contains('pressed')");
  await cdp.send("Input.dispatchMouseEvent", Object.assign({ type: "mouseReleased", button: "left", clickCount: 1 }, hr));
  await sleep(250);
  check("K: hover-class while pressed, removed after release", hovered === true && (await ev("document.querySelector('.btn-hover').classList.contains('pressed')")) === false);
  const pr = await centre(".press-target");
  await cdp.send("Input.dispatchMouseEvent", Object.assign({ type: "mousePressed", button: "left", clickCount: 1 }, pr));
  await sleep(450);
  await cdp.send("Input.dispatchMouseEvent", Object.assign({ type: "mouseReleased", button: "left", clickCount: 1 }, pr));
  await sleep(100);
  check("K: bindlongpress fires after a 350 ms press", (await ev("__preview.data()")).longPressed === true);

  // native tab bar and window height
  await ev("wx.setNavigationBarColor({ frontColor: '#ffffff' })");
  const tab = await ev("(function(){ var b = document.querySelector('.wx-tabbar-native'); return b ? { display: getComputedStyle(b).display, items: Array.from(b.querySelectorAll('.wx-tabbar-native-item')).map(function(i){ return i.textContent + ':' + getComputedStyle(i).color; }), pageH: __preview.rect('.wx-page').height, win: wx.getWindowInfo().windowHeight, front: document.getElementById('deco').getAttribute('data-front') } : null; })()");
  check("K: native tab bar, colours, window 760px on tab pages, status bar front colour", tab && tab.display !== "none" && JSON.stringify(tab.items) === JSON.stringify(["Home:rgb(255, 0, 0)", "Two:rgb(153, 153, 153)"]) && tab.pageH === 760 && tab.win === 760 && tab.front === "light", JSON.stringify(tab));
  await ev("__preview.switchTab('/pages/second/second')");
  await sleep(200);
  await ev("__preview.switchTab('/pages/index/index')");
  await sleep(200);
  await ev("__preview.switchTab('/pages/second/second')");
  await sleep(200);
  check("K: switchTab keeps tab page state (onShow again)", (await ev("__preview.texts('.visits')"))[0] === "visits=2");
  await ev("document.querySelector('.btn-third').click()");
  await sleep(250);
  const third = await ev("__preview.route() + ' ' + __preview.texts('.opts')[0] + ' win=' + wx.getWindowInfo().windowHeight + ' tab=' + getComputedStyle(document.querySelector('.wx-tabbar-native')).display");
  await ev("document.querySelector('.btn-back').click()");
  await sleep(250);
  check("K: navigateTo from a tab page (full 844px window), navigateBack shows it again", third === 'pages/third/third {"x":"1"} win=844 tab=none' && (await ev("__preview.route()")) === "pages/second/second" && (await ev("__preview.texts('.visits')"))[0] === "visits=3", third);
  const before = await ev("__preview.errors().length");
  await ev("document.querySelector('.btn-back').click()");
  await sleep(150);
  check("K: navigateBack at the root page fails with a clear message", (await ev("__preview.texts('.back-err')"))[0] === "navigateBack:fail cannot navigate back at first page" && (await ev("__preview.errors().length")) === before + 1);

  // storage survives an app reload
  await ev("__preview.setStorage('k.v', { v: 1 }); __preview.reload()");
  await sleep(500);
  check("K: storage survives an app reload", (await ev("(__preview.storage()['k.v'] || {}).v")) === 1 && (await ev("__preview.route()")) === "pages/index/index");
  return before + 1;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(path.join(args.out, "index.html"))) throw new Error(`${args.out}/index.html not found — run build.js first`);
  const browser = findBrowser();
  const profile = args.profile || path.join(os.tmpdir(), `wx-preview-smoke-${process.pid}`);
  fs.mkdirSync(profile, { recursive: true });

  const results = [];
  const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail: detail || "" });
  const server = await serve(args.out, args.port);
  const child = spawn(browser, [
    "--headless=new", `--remote-debugging-port=${args.cdpPort}`, `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1280,900", "about:blank",
  ], { stdio: "ignore" });
  let cdp;
  try {
    cdp = await connectCdp(args.cdpPort);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${args.port}/index.html` });
    await sleep(800);

    const errorsSince = (n) => evalJs(cdp, `__preview.errors().slice(${n})`);
    let errBase = await evalJs(cdp, "__preview.errors().length");
    check("boot: __preview available and a page is open", (await evalJs(cdp, "typeof __preview.route()")) === "string", await evalJs(cdp, "__preview.route()"));

    const routes = await evalJs(cdp, "Object.keys(__WX_BUILD__.pages)");
    const tabRoutes = await evalJs(cdp, "((__WX_BUILD__.appJson.tabBar || {}).list || []).map((t) => t.pagePath)");
    const nonTab = routes.filter((r) => !tabRoutes.includes(r));
    for (const route of routes) {
      await evalJs(cdp, `__preview.open(${JSON.stringify(route)})`);
      await sleep(450);
      const errs = await errorsSince(errBase);
      errBase += errs.length;
      const dom = await evalJs(cdp, `(function(){ var p = document.querySelector('.wx-page[data-route="${route}"]'); return p ? p.querySelectorAll('*').length : -1; })()`);
      check(`route ${route} renders without runtime errors`, errs.length === 0 && dom > 0, errs.length ? errs.join(" | ").slice(0, 600) : `${dom} elements`);
    }

    // navigation: navigateTo / back / redirectTo / switchTab
    if (nonTab.length) {
      await evalJs(cdp, `__preview.open(${JSON.stringify(nonTab[0])})`);
      await sleep(300);
      if (nonTab[1]) {
        await evalJs(cdp, `__preview.navigateTo('/${nonTab[1]}')`);
        await sleep(300);
        check("navigateTo pushes the page", (await evalJs(cdp, "__preview.stack().length")) === 2 && (await evalJs(cdp, "__preview.route()")) === nonTab[1]);
        await evalJs(cdp, "__preview.back()");
        await sleep(300);
        check("navigateBack reveals the previous page", (await evalJs(cdp, "__preview.stack().length")) === 1 && (await evalJs(cdp, "__preview.route()")) === nonTab[0]);
        await evalJs(cdp, `__preview.redirectTo('/${nonTab[1]}')`);
        await sleep(300);
        check("redirectTo replaces the top page", (await evalJs(cdp, "__preview.stack().length")) === 1 && (await evalJs(cdp, "__preview.route()")) === nonTab[1]);
      }
      await evalJs(cdp, `__preview.navigateTo('/${nonTab[0]}?a=1%202&b=%E4%B8%AD')`);
      await sleep(300);
      check("query string is decoded for onLoad", JSON.stringify((await evalJs(cdp, "__preview.query()"))) === JSON.stringify({ a: "1 2", b: "中" }));
      await evalJs(cdp, "__preview.back()");
    }
    for (const route of tabRoutes) {
      await evalJs(cdp, `__preview.switchTab('/${route}')`);
      await sleep(350);
      check(`switchTab ${route}`, (await evalJs(cdp, "__preview.route()")) === route && (await evalJs(cdp, "__preview.stack().length")) === 1);
    }
    if (tabRoutes.length && (await evalJs(cdp, "!!__WX_BUILD__.customTabBar"))) {
      // custom tab bar: one instance per live tab page, exactly one visible, page keeps the full frame height
      const bars = await evalJs(
        cdp,
        "(function(){ var all = Array.from(document.querySelectorAll('.wx-tabbar')); var shown = all.filter(function(b){ var p = b.closest('.wx-page'); return p && p.style.display !== 'none'; }); return { total: all.length, shown: shown.length, text: shown.map(function(b){ return b.innerText.replace(/\\s+/g, ' ').trim(); })[0] || '' }; })()",
      );
      const pageH = (await evalJs(cdp, "__preview.rect('.wx-page')") || {}).height;
      check("custom tab bar: one visible instance per tab page, full 844px page", bars.total === tabRoutes.length && bars.shown === 1 && pageH === 844, `${JSON.stringify(bars)} pageHeight=${pageH}`);
    }
    const compCount = await evalJs(cdp, "Object.keys(__WX_BUILD__.components).length");
    if (compCount) {
      const hosts = await evalJs(cdp, "(function(){ var all = Array.from(document.querySelectorAll('[is]')).filter(function(e){ return !e.classList.contains('wx-tabbar'); }); return { count: all.length, block: all.filter(function(e){ return getComputedStyle(e).display === 'block'; }).length }; })()");
      check("custom components render as block host nodes", hosts.count > 0 && hosts.count === hosts.block, JSON.stringify(hosts));
    }
    const bad = await evalJs(cdp, "__preview.navigateTo('/pages/does-not/exist')");
    check("unknown route is refused with an error", bad && bad.ok === false);
    errBase = await evalJs(cdp, "__preview.errors().length"); // the refused navigation above is expected

    // inputs: open non-tab pages until one has a control with a bindinput handler, then type into it
    let typed = false;
    for (const route of nonTab) {
      await evalJs(cdp, `__preview.open(${JSON.stringify(route)})`);
      await sleep(350);
      const hasInput = await evalJs(
        cdp,
        `(function(){ var el = Array.from(document.querySelectorAll('.wx-page[data-route="' + __preview.route() + '"] input, .wx-page[data-route="' + __preview.route() + '"] textarea')).find(function(e){ return e.__wxv && e.__wxv.m && e.__wxv.m.on && e.__wxv.m.on.input && !e.disabled; }); if (!el) return false; window.__smokeEl = el; el.focus(); return true; })()`,
      );
      if (!hasInput) continue;
      const before = await evalJs(cdp, "JSON.stringify(__preview.data())");
      await cdp.send("Input.insertText", { text: "abc123" });
      await sleep(250);
      const after = await evalJs(cdp, "JSON.stringify(__preview.data())");
      const focused = await evalJs(cdp, "document.activeElement === window.__smokeEl");
      const value = await evalJs(cdp, "window.__smokeEl.value");
      check(`typing in an input on ${route} reaches page data and keeps focus`, focused && before !== after, `value="${value}"`);
      const errs = await errorsSince(errBase);
      errBase += errs.length;
      check("no runtime errors while typing", errs.length === 0, errs.join(" | ").slice(0, 600));
      typed = true;
      break;
    }
    if (!typed) check("typing in an input reaches page data and keeps focus", true, "skipped (no page has an input with bindinput)");

    // overlays
    await evalJs(cdp, "window.__smokeModal = null; wx.showModal({ title: 'smoke', content: 'x\\ny', confirmColor: '#B3261E', success: function(r){ window.__smokeModal = r; } })");
    const modalShown = await evalJs(cdp, "!!document.querySelector('.wx-modal')");
    const confirmColor = await evalJs(cdp, "getComputedStyle(document.querySelector('.wx-modal-btn-confirm')).color");
    await evalJs(cdp, "document.querySelector('.wx-modal-btn-confirm').click()");
    await sleep(100);
    const modalRes = await evalJs(cdp, "window.__smokeModal");
    check("wx.showModal shows a dialog, colours the confirm button and reports confirm", modalShown && confirmColor === "rgb(179, 38, 30)" && modalRes && modalRes.confirm === true && (await evalJs(cdp, "!document.querySelector('.wx-modal')")), confirmColor);
    await evalJs(cdp, "wx.showToast({ title: 'smoke toast', icon: 'none', duration: 0 })");
    check("wx.showToast renders", await evalJs(cdp, "(document.querySelector('.wx-toast-text') || {}).textContent === 'smoke toast'"));
    await evalJs(cdp, "wx.hideToast(); wx.showLoading({ title: 'loading' })");
    check("wx.showLoading renders", await evalJs(cdp, "!!document.querySelector('.wx-toast--loading')"));
    await evalJs(cdp, "wx.hideLoading(); wx.showActionSheet({ itemList: ['a', 'b'], success: function(r){ window.__smokeSheet = r; } })");
    await evalJs(cdp, "document.querySelectorAll('.wx-action-sheet-item')[1].click()");
    check("wx.showActionSheet reports tapIndex", (await evalJs(cdp, "window.__smokeSheet && window.__smokeSheet.tapIndex")) === 1);

    // __preview helpers, storage, lifecycle consistency
    check("__preview.rect/texts/count answer", (await evalJs(cdp, "Array.isArray(__preview.rects('view')) && Array.isArray(__preview.texts('view')) && __preview.count('view') >= 0")));
    await evalJs(cdp, "__preview.setStorage('smoke.key', { a: 1 })");
    check("storage round-trips", (await evalJs(cdp, "__preview.storage()['smoke.key'].a")) === 1);
    await evalJs(cdp, "__preview.clearStorage()");
    check("getCurrentPages() matches __preview.stack()", (await evalJs(cdp, "getCurrentPages().length === __preview.stack().length && getCurrentPages().every(function(p){ return typeof p.route === 'string' && p.data; })")));
    check("wx.getWindowInfo() reports the iPhone 14 frame", (await evalJs(cdp, "JSON.stringify([wx.getWindowInfo().windowWidth, wx.getWindowInfo().windowHeight, wx.getMenuButtonBoundingClientRect().width])")) === JSON.stringify([390, 844, 87]));
    let threw = false;
    try {
      await evalJs(cdp, "wx.thisDoesNotExist");
    } catch (e) {
      threw = /not shimmed/.test(e.message);
    }
    check("unknown wx API throws a clear error", threw);
    check("wx.cloud is undefined", (await evalJs(cdp, "typeof wx.cloud")) === "undefined");
    check("console panel captured app logs", (await evalJs(cdp, "document.querySelectorAll('#console .log').length")) > 0);

    // feature checks for fixtures/kitchen-sink (only when that project is built into out/)
    const kitchen = await evalJs(cdp, "!!(__WX_BUILD__.pages['pages/index/index'] && __WX_BUILD__.pages['pages/index/index'].json && __WX_BUILD__.pages['pages/index/index'].json.kitchen)");
    if (kitchen) errBase = await kitchenChecks(cdp, evalJs, check, sleep);

    const errs = await errorsSince(errBase);
    check("no runtime errors during the whole run", errs.length === 0 && cdp.exceptions.length === 0, errs.concat(cdp.exceptions).join(" | ").slice(0, 800));

    if (args.shot) {
      await evalJs(cdp, `__preview.open(${JSON.stringify(routes[0])})`);
      await sleep(600);
      const shot = await cdp.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 1040, height: 880, scale: 1 } });
      fs.mkdirSync(path.dirname(args.shot), { recursive: true });
      fs.writeFileSync(args.shot, Buffer.from(shot.data, "base64"));
    }
  } finally {
    if (cdp) {
      try {
        await cdp.send("Browser.close");
      } catch (e) {
        /* browser already gone */
      }
      cdp.close();
    }
    server.close();
    await sleep(500);
    child.kill();
    if (!args.profile) fs.rmSync(profile, { recursive: true, force: true });
  }

  const failed = results.filter((r) => !r.ok).length;
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? "  — " + r.detail : ""}`);
  console.log(`\nsmoke: ${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(`smoke failed: ${e && e.stack ? e.stack : e}`);
  process.exit(2);
});
