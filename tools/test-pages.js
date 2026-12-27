// 页面脚本测试：在 Node 里用内存版 wx / Page / App 把每个页面的逻辑跑一遍。
// 只测页面脚本和数据流，不渲染界面（渲染靠 tools/preview）。
// 用法：node tools/test-pages.js
const path = require("path");
const fs = require("fs");
const assert = require("assert");

const MP = path.join(__dirname, "..", "miniprogram");
const clone = (v) => JSON.parse(JSON.stringify(v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 模板原文：入口的位置和样式这类「页面上长什么样」的事，只能看 wxml 文本
const wxmlText = (rel) => fs.readFileSync(path.join(MP, rel), "utf8");

// 这个测试测的是本地演示。仓库切到云端模式（USE_MOCK = false）之后，这里先让配置回到演示模式：
// 页面和 utils/api.js 是在加载时读这个值的，所以要赶在它们加载之前改
require(path.join(MP, "utils", "config.js")).USE_MOCK = true;

// ---------- 内存版 wx ----------
const store = {};
const calls = [];
const record = (name) => (arg) => {
  calls.push({ name, arg });
};
const modalAnswer = { confirm: true };
const app = { globalData: { pickAddressId: "" } };
global.wx = {
  getStorageSync: (k) => (k in store ? clone(store[k]) : ""),
  setStorageSync: (k, v) => {
    store[k] = clone(v);
  },
  removeStorageSync: (k) => {
    delete store[k];
  },
  getStorageInfoSync: () => ({ keys: Object.keys(store) }),
  getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, screenHeight: 844, screenWidth: 390, statusBarHeight: 47, pixelRatio: 3, safeArea: { top: 47, bottom: 810, left: 0, right: 390, width: 390, height: 763 } }),
  getMenuButtonBoundingClientRect: () => ({ width: 87, height: 32, top: 51, bottom: 83, left: 296, right: 383 }),
  navigateTo: record("navigateTo"),
  redirectTo: record("redirectTo"),
  switchTab: record("switchTab"),
  reLaunch: record("reLaunch"),
  navigateBack: record("navigateBack"),
  showToast: record("showToast"),
  showLoading: record("showLoading"),
  hideLoading: record("hideLoading"),
  showActionSheet: record("showActionSheet"),
  scanCode: record("scanCode"),
  previewImage: record("previewImage"),
  setNavigationBarColor: record("setNavigationBarColor"),
  setBackgroundColor: record("setBackgroundColor"),
  requestPayment: record("requestPayment"),
  setClipboardData: record("setClipboardData"),
  showModal: (arg) => {
    calls.push({ name: "showModal", arg });
    if (arg.success) arg.success(modalAnswer);
  },
  getFileSystemManager: () => ({ saveFile: ({ tempFilePath, success }) => success({ savedFilePath: tempFilePath }) }),
};
global.getCurrentPages = () => [];
global.getApp = () => app;

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log("✓", name);
  } catch (e) {
    failed += 1;
    console.log("✗", name, "\n   ", (e && e.stack) || e);
  }
}

// ---------- 载入页面并做成实例 ----------
function load(rel) {
  const file = path.join(MP, rel);
  delete require.cache[require.resolve(file)];
  global.__page = null;
  global.Page = (cfg) => {
    global.__page = cfg;
  };
  global.Component = (cfg) => cfg;
  global.App = (cfg) => {
    global.__app = cfg;
  };
  require(file);
  const cfg = global.__page;
  const inst = Object.assign({}, cfg);
  inst.data = clone(cfg.data);
  inst.setData = function setData(patch, cb) {
    Object.keys(patch).forEach((key) => {
      const parts = key.replace(/\[(\d+)\]/g, ".$1").split(".");
      let obj = this.data;
      for (let i = 0; i < parts.length - 1; i++) {
        if (obj[parts[i]] === undefined || obj[parts[i]] === null) obj[parts[i]] = /^\d+$/.test(parts[i + 1]) ? [] : {};
        obj = obj[parts[i]];
      }
      obj[parts[parts.length - 1]] = patch[key];
    });
    if (cb) cb();
  };
  return inst;
}
const ev = (dataset = {}, detail = {}) => ({ currentTarget: { dataset }, detail });
const lastCall = (name) => [...calls].reverse().find((c) => c.name === name);
async function until(cond, ms = 3000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (cond()) return;
    await sleep(20);
  }
  throw new Error("等待超时");
}
const state = () => store[mock.KEY];
const pieceOf = (no) => state().pieces.find((p) => p.no === no);
const orderOf = (no) => state().orders.find((o) => o.piece.no === no);
// 今天的日期，和本地演示里存的写法一致：2026.12.16
const todayText = () => {
  const t = new Date();
  return `${t.getFullYear()}.${String(t.getMonth() + 1).padStart(2, "0")}.${String(t.getDate()).padStart(2, "0")}`;
};
// 溯源码里的日期，和当天第几件：2026.12.16 → 261216，序号按演示数据里今天已有几件往后数
const todayCode = () => todayText().replace(/\./g, "").slice(2);
const seqOfToday = () => String(state().pieces.filter((x) => x.madeOn === todayText()).length + 1).padStart(2, "0");

let api = require(path.join(MP, "utils", "api.js"));
const mock = require(path.join(MP, "utils", "mock.js"));
// 模拟关掉小程序再打开：读取缓存的那一层重新加载（内存里的缓存没了），本地存储还在
const restartApi = () => {
  [path.join(MP, "utils", "api.js"), path.join(MP, "utils", "page.js")].forEach((f) => delete require.cache[require.resolve(f)]);
  api = require(path.join(MP, "utils", "api.js"));
};

(async () => {
  await test("首页：轮播图、在售作品、跳转", async () => {
    const p = load("pages/home/home.js");
    assert.strictEqual(p.data.loading, true);
    p.onShow();
    await until(() => !p.data.loading);
    assert.strictEqual(p.data.banners.length, 3);
    assert.deepStrictEqual(p.data.pieces.map((x) => x.no), ["0007", "0005", "0008"]);
    assert.strictEqual(p.data.pieces[0].priceText, "168");
    p.onTrackScroll(ev({}, { scrollLeft: 360 }));
    assert.strictEqual(p.data.bannerIndex, 1);
    p.jumpBanner(ev({ index: 2 }));
    assert.strictEqual(p.data.bannerIndex, 2);
    assert.strictEqual(p.data.trackLeft, 780, "首图通栏，一张就是一屏宽（390）");
    p.openBanner(ev({ index: 0 }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/series/series?id=s-guibeizhu");
    p.openBanner(ev({ index: 1 }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/detail/detail?id=local-0007");
    p.openDetail(ev({}, { id: "local-0005" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/detail/detail?id=local-0005");
    p.goShop();
    assert.strictEqual(lastCall("switchTab").arg.url, "/pages/shop/shop");
  });

  await test("首页：读不到数据时显示失败页，重试后恢复", async () => {
    api.clearCache(); // 手上没有缓存才会显示失败页
    const p = load("pages/home/home.js");
    const goodGet = global.wx.getStorageSync;
    const goodSet = global.wx.setStorageSync;
    global.wx.getStorageSync = () => {
      throw new Error("boom");
    };
    global.wx.setStorageSync = () => {
      throw new Error("boom");
    };
    try {
      p.onShow();
      await until(() => p.data.netError);
      assert.strictEqual(p.data.canRetry, true);
    } finally {
      global.wx.getStorageSync = goodGet;
      global.wx.setStorageSync = goodSet;
    }
    p.retry();
    await until(() => !p.data.loading);
    assert.strictEqual(p.data.netError, false);
    assert.strictEqual(p.data.banners.length, 3);
  });

  await test("缓存：再进来先用缓存、不等网络；刷新回来数据没变就不再渲染；写入以后缓存清掉", async () => {
    api.clearCache();
    const first = load("pages/shop/shop.js");
    first.onShow();
    assert.strictEqual(first.data.loading, true, "第一次没有缓存，先是骨架屏");
    await until(() => !first.data.loading);
    assert.ok(store["wuxiang.cache.v1:getSeries:{}"], "系列是公开的目录数据，存一份到本地");
    assert.ok(!store["wuxiang.cache.v1:getUser:{}"] && !store["wuxiang.cache.v1:getGallery:{}"], "带用户的数据只留在内存里");

    // 再进一次：onShow 返回时内容就已经在页面上了（不用等网络回来）
    const again = load("pages/shop/shop.js");
    again.onShow();
    assert.deepStrictEqual([again.data.loading, again.data.series.length], [false, 4], "有缓存就先出缓存");
    let renders = 0;
    const realSetData = again.setData;
    again.setData = function (patch, cb) {
      renders += 1;
      realSetData.call(this, patch, cb);
    };
    await sleep(150);
    assert.strictEqual(renders, 0, "刷新回来的数据和缓存一样，不再渲染一遍");

    // 写入成功以后缓存清掉：下一次读要重新等网络
    again.setFamily(ev({ id: "f-wenwan" }));
    await api.call("toggleFavorite", { pieceId: "local-0007" });
    await api.call("toggleFavorite", { pieceId: "local-0007" });
    assert.ok(!store["wuxiang.cache.v1:getSeries:{}"], "本地那份也清掉");
    const afterWrite = load("pages/shop/shop.js");
    afterWrite.onShow();
    assert.strictEqual(afterWrite.data.loading, true, "缓存没了，回到骨架屏");
    await until(() => !afterWrite.data.loading);
    assert.strictEqual(afterWrite.data.series.length, 4);
    // 已经在页面上的那一页重新拿到数据：用户选的系列还在
    again.onShow();
    await sleep(150);
    assert.deepStrictEqual([again.data.familyId, again.data.series.length], ["f-wenwan", 3], "重新渲染不把用户选的系列冲掉");
  });

  await test("缓存：读失败时手上有缓存就保持缓存的内容；重启以后先用本地上次的数据", async () => {
    api.clearCache();
    const p = load("pages/home/home.js");
    p.onShow();
    await until(() => !p.data.loading);
    assert.strictEqual(p.data.banners.length, 3);

    // 网络断了（演示数据的读写都失败）：缓存的内容还在页面上，不显示失败页
    const goodGet = global.wx.getStorageSync;
    const goodSet = global.wx.setStorageSync;
    global.wx.getStorageSync = () => {
      throw new Error("boom");
    };
    global.wx.setStorageSync = () => {
      throw new Error("boom");
    };
    try {
      const offline = load("pages/home/home.js");
      offline.onShow();
      assert.deepStrictEqual([offline.data.loading, offline.data.banners.length], [false, 3]);
      await sleep(150);
      assert.strictEqual(offline.data.netError, false, "有缓存就不显示失败页");
      assert.strictEqual(offline.data.banners.length, 3);
    } finally {
      global.wx.getStorageSync = goodGet;
      global.wx.setStorageSync = goodSet;
    }

    // 关掉再打开：内存里的缓存没了，页面先用本地上次的数据渲染，再在后台刷新
    restartApi();
    const fresh = load("pages/home/home.js");
    fresh.onShow();
    assert.deepStrictEqual([fresh.data.loading, fresh.data.banners.length, fresh.data.pieces.length], [false, 3, 3], "本地那份先顶上");
    await sleep(150);
    assert.strictEqual(fresh.data.banners.length, 3);
    assert.ok(store["wuxiang.cache.v1:getHome:{}"], "刷新完再存一份");
    api.clearCache();
  });

  await test("首页：切走再切回来，轮播还停在原来那一张；换了轮播图才回到第一张", async () => {
    api.clearCache();
    const p = load("pages/home/home.js");
    p.onShow();
    await until(() => !p.data.loading);
    p.jumpBanner(ev({ index: 2 }));
    assert.strictEqual(p.data.bannerIndex, 2);
    const before = p.data.banners;
    p.render({ banners: before, pieces: p.data.pieces });
    assert.deepStrictEqual([p.data.bannerIndex, p.data.trackLeft], [2, 780], "还是那几张轮播，不拉回第一张");
    p.render({ banners: before.slice(0, 2), pieces: p.data.pieces });
    assert.deepStrictEqual([p.data.bannerIndex, p.data.trackLeft], [0, 0]);
  });

  await test("首页：招牌浮在通栏首图上，向下滑时渐隐；首图滑出状态栏后状态栏换回深色", async () => {
    api.clearCache();
    const p = load("pages/home/home.js");
    const barColor = () => lastCall("setNavigationBarColor").arg.frontColor;
    const barCalls = () => calls.filter((c) => c.name === "setNavigationBarColor").length;
    p.onShow();
    assert.deepStrictEqual([p.data.hero, p.data.mastAlpha, barColor()], [true, 1, "#ffffff"], "加载中先摆一个空的展柜，招牌浮在上面，状态栏白字");
    await until(() => !p.data.loading);
    assert.strictEqual(p.data.hero, true, "有轮播图就是首图");

    p.onPageScroll({ scrollTop: 47 });
    assert.strictEqual(p.data.mastAlpha, 0.5, "下滑一个状态栏的高度（47），招牌半透明");
    p.onPageScroll({ scrollTop: 200 });
    assert.strictEqual(p.data.mastAlpha, 0, "再往下滑，招牌看不见了");
    assert.strictEqual(barColor(), "#ffffff", "首图还压在状态栏下面，还是白字");
    p.onPageScroll({ scrollTop: 360 });
    assert.strictEqual(barColor(), "#000000", "首图 390 高，滑出状态栏（390 - 47）以后换回深色");
    p.onPageScroll({ scrollTop: 300 });
    assert.strictEqual(barColor(), "#ffffff", "滑回来又是白字");

    // 滚动的时候不一步步 setData：从顶滑到 400，透明度只按 20 级重画，颜色只换一次
    p.onPageScroll({ scrollTop: 0 });
    let paints = 0;
    const realSetData = p.setData;
    p.setData = function (patch, cb) {
      paints += 1;
      realSetData.call(this, patch, cb);
    };
    const colorsBefore = barCalls();
    for (let top = 0; top <= 400; top += 4) p.onPageScroll({ scrollTop: top });
    p.setData = realSetData;
    assert.ok(paints <= 20, `透明度只按级数重画（${paints} 次）`);
    assert.strictEqual(barCalls() - colorsBefore, 1, "颜色只在滑出首图的时候换一次");

    // 切走再切回来：已经滑过首图，状态栏不要先白一下
    p.onPageScroll({ scrollTop: 360 });
    p.onShow();
    await until(() => !p.data.loading);
    assert.deepStrictEqual([p.data.mastAlpha, barColor()], [0, "#000000"], "回到页面时首图不在状态栏下面，还是深色");

    // 没有轮播图：没有首图，招牌回到页面里
    p.onPageScroll({ scrollTop: 0 });
    p.render({ banners: [], pieces: p.data.pieces });
    assert.deepStrictEqual([p.data.hero, p.data.mastAlpha, barColor()], [false, 1, "#000000"]);

    // 读失败：同样没有首图
    p.render({ banners: p.data.banners.concat([{ _id: "x", image: "" }]), pieces: [] });
    p.read = () => Promise.reject(new Error("offline"));
    await p.load();
    assert.deepStrictEqual([p.data.netError, p.data.hero, barColor()], [true, false, "#000000"]);
    api.clearCache();
  });

  await test("wimg：加载完才淡入；换图时新图叠在旧图上淡入，再交给底层", async () => {
    // 组件脚本不导出东西，配置是从 Component() 里截下来的
    let cfg = null;
    global.Component = (c) => (cfg = c);
    delete require.cache[require.resolve(path.join(MP, "components", "wimg", "index.js"))];
    require(path.join(MP, "components", "wimg", "index.js"));
    // 做一个组件实例：数据、方法和 setData 都照页面的做法模拟
    const make = (src) => {
      const inst = Object.assign({}, cfg.methods, { data: Object.assign({ src, mode: "aspectFill", lazy: false, tall: 100 }, clone(cfg.data)) });
      inst.setData = function (patch, cb) {
        Object.assign(this.data, patch);
        if (cb) cb();
      };
      cfg.lifetimes.attached.call(inst);
      return inst;
    };
    const A = "/images/a.jpg", B = "/images/b.jpg", C = "/images/c.jpg";

    const a = make(A);
    assert.deepStrictEqual([a.data.base, a.data.baseOn], [A, false], "第一张直接给底层，加载完之前不显示");
    cfg.methods.onBaseLoad.call(a);
    assert.strictEqual(a.data.baseOn, true, "加载完，淡入");

    // 换图：新图先到上层，旧图留在底层
    cfg.observers.src.call(a, B);
    assert.deepStrictEqual([a.data.base, a.data.over, a.data.overOn], [A, B, false]);
    cfg.methods.onOverLoad.call(a);
    assert.strictEqual(a.data.overOn, true, "新图加载完，叠在旧图上淡入");
    await sleep(320);
    assert.strictEqual(a.data.base, B, "淡入完了，交给底层");
    cfg.methods.onBaseLoad.call(a);
    assert.deepStrictEqual([a.data.base, a.data.baseOn, a.data.over, a.data.overOn], [B, true, "", false], "底层接住以后撤掉上层");

    // 上层还没显出来又换了一张：直接换成最新的；换回底层那张：上层撤掉
    const b = make(A);
    cfg.methods.onBaseLoad.call(b);
    cfg.observers.src.call(b, B);
    cfg.observers.src.call(b, C);
    assert.strictEqual(b.data.over, C);
    cfg.observers.src.call(b, A);
    assert.strictEqual(b.data.overOn, false);
    await sleep(320);
    assert.strictEqual(b.data.over, "");

    // 正在换的时候又点了一张：记下来，这一下换完了接着换
    const c = make(A);
    cfg.methods.onBaseLoad.call(c);
    cfg.observers.src.call(c, B);
    cfg.methods.onOverLoad.call(c);
    cfg.observers.src.call(c, C);
    await sleep(320);
    assert.strictEqual(c.data.base, B);
    cfg.methods.onBaseLoad.call(c);
    assert.strictEqual(c.data.over, C, "接着换到下一张");
    cfg.methods.onOverLoad.call(c);
    await sleep(320);
    assert.strictEqual(c.data.base, C);
    cfg.methods.onBaseLoad.call(c);
    assert.strictEqual(c.data.over, "");
    cfg.lifetimes.detached.call(c);

    // 加载事件重复来了（有的平台重绘一次会再发一次）：当成没发生，状态不动、不重新渲染
    const d = make(A);
    let renders = 0;
    d.setData = function (patch, cb) {
      renders += 1;
      Object.assign(this.data, patch);
      if (cb) cb();
    };
    cfg.methods.onBaseLoad.call(d);
    cfg.methods.onBaseLoad.call(d);
    cfg.methods.onOverLoad.call(d);
    assert.strictEqual(renders, 1, "底层已经显出来了，重复的加载事件不再 setData；上层已经撤掉，它的加载事件也不算");
    assert.deepStrictEqual([d.data.baseOn, d.data.overOn], [true, false]);
    cfg.observers.src.call(d, B);
    cfg.methods.onOverLoad.call(d);
    const rendersAfterFirst = renders;
    cfg.methods.onOverLoad.call(d);
    cfg.methods.onOverLoad.call(d);
    assert.strictEqual(renders, rendersAfterFirst, "上层已经显出来了，重复的加载事件不再 setData");
    await sleep(320);
    assert.strictEqual(d.data.base, B, "交给底层的是上层那张，不会被清空");
    cfg.methods.onBaseLoad.call(d);
    assert.deepStrictEqual([d.data.base, d.data.over], [B, ""]);
    cfg.lifetimes.detached.call(d);
  });

  await test("系列：顶部按分类切换，下面只显示那个分类下的系列，售罄的置后；系列页按材质筛作品", async () => {
    const shop = load("pages/shop/shop.js");
    shop.onShow();
    await until(() => !shop.data.loading);
    assert.deepStrictEqual(shop.data.families.map((f) => [f.name, f.productCount]), [["红木×文玩", 3], ["红木×热植", 1]]);
    assert.strictEqual(shop.data.familyName, "全部系列");
    // 演示数据里镇纸（下架）、香插（已入藏）在售 0 件：排到最后，组内先后不变
    assert.deepStrictEqual(shop.data.series.map((s) => [s.name, s.onSaleCount]), [["龟背竹杯垫", 2], ["茶则", 1], ["镇纸", 0], ["香插", 0]]);
    assert.strictEqual(shop.data.series[0].priceText, "¥148–168");
    assert.deepStrictEqual([shop.data.series[0].familyName, shop.data.series[0].custom], ["红木×热植", true]);
    // 点一个分类：只剩它下面的系列，售罄的照样在后面
    shop.setFamily(ev({ id: "f-wenwan" }));
    assert.deepStrictEqual([shop.data.familyId, shop.data.familyName, shop.data.series.map((s) => s.name)], ["f-wenwan", "红木×文玩", ["茶则", "镇纸", "香插"]]);
    shop.setFamily(ev({ id: "" }));
    assert.strictEqual(shop.data.series.length, 4, "回到全部");
    shop.openSeries(ev({ id: "s-guibeizhu" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/series/series?id=s-guibeizhu");

    // 把茶则下架、镇纸上架：有货的（龟背竹杯垫、镇纸）在前并保持原来先后，售罄的（茶则、香插）置后也保持先后
    pieceOf("0005").onSale = false;
    Object.assign(pieceOf("0003"), { onSale: true, priceFen: 9800 });
    api.clearCache();
    const resorted = load("pages/shop/shop.js");
    resorted.onShow();
    await until(() => !resorted.data.loading && resorted.data.series.length === 4);
    assert.deepStrictEqual(resorted.data.series.map((s) => [s.name, s.onSaleCount]), [["龟背竹杯垫", 2], ["镇纸", 1], ["茶则", 0], ["香插", 0]], "售罄的置后，两组里各自保持原来的先后");
    resorted.setFamily(ev({ id: "f-wenwan" }));
    assert.deepStrictEqual(resorted.data.series.map((s) => s.name), ["镇纸", "茶则", "香插"], "分类里也是售罄的在后");
    // 改回演示数据
    pieceOf("0005").onSale = true;
    Object.assign(pieceOf("0003"), { onSale: false, priceFen: 0 });
    api.clearCache();

    const s = load("pages/series/series.js");
    s.onLoad({ id: "s-guibeizhu" });
    s.onShow();
    await until(() => s.data.series);
    assert.strictEqual(s.data.series.name, "龟背竹杯垫");
    assert.deepStrictEqual([s.data.series.familyName, s.data.series.customText], ["红木×热植", "大红酸枝、微凹黄檀"]);
    assert.deepStrictEqual(s.data.materials.map((m) => [m.name, m.count]), [["大红酸枝", 2], ["微凹黄檀", 1]], "各材质的件数，材质库里的在前");
    assert.deepStrictEqual(s.data.pieces.map((x) => x.status), ["sale", "sale", "claimed"]);
    assert.strictEqual(s.data.pieces[2].tail, "已入藏");
    assert.strictEqual(s.data.visible.length, 3, "默认显示全部单件");
    // 按材质筛：只留这种材质的
    s.setMaterial(ev({ name: "微凹黄檀" }));
    assert.deepStrictEqual([s.data.material, s.data.visible.map((x) => x.no)], ["微凹黄檀", ["0001"]]);
    s.setMaterial(ev({ name: "大红酸枝" }));
    assert.deepStrictEqual(s.data.visible.map((x) => x.no), ["0007", "0008"]);
    s.setMaterial(ev({ name: "" }));
    assert.strictEqual(s.data.visible.length, 3);
    s.openDetail(ev({}, { id: "local-0007" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/detail/detail?id=local-0007");
    // 只有一种材质的系列不显示筛选条；找不到的系列显示没找到
    const one = load("pages/series/series.js");
    one.onLoad({ id: "s-chaze" });
    one.onShow();
    await until(() => one.data.series);
    assert.strictEqual(one.data.materials.length, 1);
    const missing = load("pages/series/series.js");
    missing.onLoad({ id: "nope" });
    missing.onShow();
    await until(() => missing.data.notFound);
  });

  await test("作品详情：正反面、收藏、同款的其他单件、系列入口、档案里的溯源", async () => {
    const p = load("pages/detail/detail.js");
    p.onLoad({ id: "local-0007" });
    p.onShow();
    await until(() => p.data.piece);
    assert.deepStrictEqual(p.data.piece.images.length, 3);
    assert.strictEqual(p.data.favorited, false);
    assert.deepStrictEqual(p.data.sameSeries.map((x) => x.no), ["0001", "0008"]);
    assert.strictEqual(p.data.specs[0].v, "龟背竹杯垫");
    assert.deepStrictEqual(p.data.specs.map((x) => x.k), ["系列", "材质", "工艺", "尺寸", "溯源码", "生产", "入档"]);
    assert.deepStrictEqual([p.data.specs[4].v, p.data.specs[5].v], ["BJ-DHS-261012-01", "2026.10.12，当天第 1 件"]);
    assert.strictEqual(p.data.viewLabel, "正面");
    p.setView(ev({ index: 1 }));
    assert.strictEqual(p.data.viewLabel, "反面");
    p.setView(ev({ index: 2 }));
    assert.strictEqual(p.data.src, "/images/leaf-duo-daylight.jpg");
    assert.strictEqual(p.data.viewLabel, "第 3 张");
    await p.toggleFav();
    assert.strictEqual(p.data.favorited, true);
    assert.ok(state().favorites.includes("local-0007"));
    await p.toggleFav();
    assert.strictEqual(p.data.favorited, false);
    p.goSeries();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/series/series?id=s-guibeizhu");
    p.buy();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/checkout/checkout?id=local-0007");
    const missing = load("pages/detail/detail.js");
    missing.onLoad({ id: "nope" });
    missing.onShow();
    await until(() => missing.data.notFound);
  });

  await test("作品收藏页", async () => {
    const f = load("pages/favorites/favorites.js");
    f.onShow();
    await until(() => !f.data.loading);
    assert.deepStrictEqual(f.data.pieces.map((x) => x.no), ["0005"]);
    f.openDetail(ev({}, { id: "local-0005" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/detail/detail?id=local-0005");
    f.goShop();
    assert.strictEqual(lastCall("switchTab").arg.url, "/pages/shop/shop");
  });

  await test("我的：资料、订单四个状态、入口", async () => {
    const { SELL_IN_APP } = require(path.join(MP, "utils", "config.js"));
    const p = load("pages/profile/profile.js");
    p.onShow();
    await until(() => p.data.user && p.data.owned === 2 && p.data.isAdmin);
    assert.strictEqual(p.data.phoneText, "138****2061");
    // 站内交易关着时页面不取订单，四个状态上就没有数量
    assert.deepStrictEqual(
      p.data.orderStates.map((s) => s.label + (SELL_IN_APP ? s.count : s.count || "")),
      SELL_IN_APP ? ["待付款1", "待发货0", "待收货0", "已完成0"] : ["待付款", "待发货", "待收货", "已完成"],
    );
    assert.strictEqual(p.data.sellInApp, SELL_IN_APP, "开关交给了页面，模板据此藏起订单和地址");
    p.goProfile();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/settings/profile");
    p.goOrders(ev({ state: "shipped" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/orders/orders?state=shipped");
    p.goOrders(ev({}));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/orders/orders");
    p.goFavorites();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/favorites/favorites");
    p.goAddresses();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/address/list/list");
    p.goClaim();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/claim/claim");
    p.pickTheme();
    lastCall("showActionSheet").arg.success({ tapIndex: 1 });
    assert.strictEqual(p.data.theme, "dark");
    assert.strictEqual(lastCall("setNavigationBarColor").arg.frontColor, "#ffffff", "切换风格的当场就换状态栏颜色");
    store["wuxiang.theme"] = "light";
    p.goWork();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/home/home", "商家工作台进工作台，是 navigateTo；根页之间才用 redirectTo");
  });

  await test("我的订单：状态页签和数量", async () => {
    const p = load("pages/orders/orders.js");
    p.onLoad({ state: "unpaid" });
    p.onShow();
    await until(() => p.data.loaded);
    assert.strictEqual(p.data.filter, "unpaid");
    assert.deepStrictEqual(p.data.tabs.map((t) => t.label + t.count), ["全部3", "待付款1", "待发货0", "待收货0", "已完成0"]);
    assert.deepStrictEqual(p.data.orders.map((o) => o.state), ["unpaid"]);
    p.setFilter(ev({ key: "" }));
    assert.strictEqual(p.data.orders.length, 3);
    assert.strictEqual(p.data.orders.find((o) => o.state === "closed").stateText, "已关闭，待退款");
    p.setFilter(ev({ key: "done" }));
    assert.strictEqual(p.data.orders.length, 0);
    const unpaid = state().orders.find((o) => o.state === "unpaid");
    p.continuePay(ev({ id: unpaid._id }));
    assert.strictEqual(lastCall("navigateTo").arg.url, `/pages/order/order?id=${unpaid._id}&pay=1`);
    p.cancelOrder(ev({ id: unpaid._id }));
    await until(() => !state().orders.some((o) => o._id === unpaid._id && o.state === "unpaid"));
    p.goShop();
    assert.strictEqual(lastCall("switchTab").arg.url, "/pages/shop/shop");
  });

  await test("地址簿：列表、选择模式、新建、编辑、删除", async () => {
    const list = load("pages/address/list/list.js");
    list.onLoad({ select: "1" });
    list.onShow();
    await until(() => list.data.loaded);
    assert.strictEqual(list.data.select, true);
    assert.strictEqual(list.data.addresses.length, 1);
    list.pick(ev({ id: "a1" }));
    assert.strictEqual(app.globalData.pickAddressId, "a1");
    assert.strictEqual(lastCall("navigateBack").arg.delta, 1);
    app.globalData.pickAddressId = "";
    list.add();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/address/edit/edit");
    const plain = load("pages/address/list/list.js");
    plain.onLoad({});
    plain.onShow();
    await until(() => plain.data.loaded);
    plain.pick(ev({ id: "a1" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/address/edit/edit?id=a1");

    const edit = load("pages/address/edit/edit.js");
    edit.onLoad({});
    await edit.save();
    assert.ok(edit.data.errors.name && edit.data.errors.phone && edit.data.errors.detail && edit.data.errors.region);
    edit.onField(ev({ key: "name" }, { value: "阿相" }));
    edit.onField(ev({ key: "phone" }, { value: "13900001234" }));
    edit.onField(ev({ key: "detail" }, { value: "文三路 5 号" }));
    edit.onRegion(ev({}, { value: ["浙江省", "杭州市", "西湖区"] }));
    edit.toggleDefault();
    await edit.save();
    await until(() => state().addresses.length === 2);
    assert.deepStrictEqual(state().addresses.map((a) => a.isDefault), [false, true]);
    assert.strictEqual(lastCall("navigateBack").arg.delta, 1);

    const second = state().addresses.find((a) => a.name === "阿相");
    const e2 = load("pages/address/edit/edit.js");
    e2.onLoad({ id: second._id });
    e2.onShow();
    await until(() => e2.data.form.name === "阿相");
    assert.strictEqual(e2.data.isDefault, true);
    e2.onField(ev({ key: "name" }, { value: "阿相 · 公司" }));
    await e2.save();
    await until(() => state().addresses.find((a) => a._id === second._id).name === "阿相 · 公司");
    e2.remove();
    await until(() => state().addresses.length === 1);
    assert.strictEqual(state().addresses[0].isDefault, true, "删掉默认地址后，剩下那条成为默认");
  });

  await test("个人资料：昵称、头像、绑定手机号", async () => {
    const p = load("pages/settings/profile.js");
    p.onShow();
    await until(() => p.data.phoneText);
    assert.strictEqual(p.data.phoneText, "138****2061");
    await p.onNick(ev({}, { value: "  " }));
    assert.strictEqual(lastCall("showToast").arg.title, "昵称不能为空");
    await p.onNick(ev({}, { value: "晚舟" }));
    assert.strictEqual(state().user.nickName, "晚舟");
    assert.strictEqual(lastCall("showToast").arg.title, "昵称已更新");
    global.wx.chooseMedia = () => Promise.resolve({ tempFiles: [{ tempFilePath: "wxfile://tmp/face.jpg" }] });
    p.onAvatarTap();
    await until(() => p.data.user.avatarUrl === "wxfile://tmp/face.jpg");
    delete global.wx.chooseMedia;
    p.onAvatarTap();
    await sleep(100);
    assert.strictEqual(p.data.user.avatarUrl, "wxfile://tmp/face.jpg", "取消选图不改头像");
    p.onPhoneTap();
    await until(() => state().user.phoneBoundAt > 0);
    assert.ok(/^\d{11}$/.test(state().user.phone));
    assert.strictEqual(lastCall("showToast").arg.title, "手机号已绑定");
  });

  let orderId;
  let pieceId = "local-0007";
  await test("确认订单：用地址簿的默认地址，下单时带地址 id", async () => {
    const p = load("pages/checkout/checkout.js");
    p.onLoad({ id: pieceId });
    p.onShow();
    await until(() => p.data.piece);
    assert.strictEqual(p.data.editing, false);
    assert.deepStrictEqual(p.data.address, { name: "林晚舟", phone: "13800002061", region: "浙江省 杭州市 西湖区", detail: "满觉陇路 12 号 3 幢 201 室" });
    p.pickAddress();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/address/list/list?select=1");
    p.editAddress();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/address/edit/edit?id=a1");
    await p.placeOrder();
    assert.strictEqual(p.data.sheetVisible, true);
    orderId = state().orders.find((o) => o.piece.no === "0007")._id;
    assert.strictEqual(state().orders.find((o) => o._id === orderId).addressId, "a1");
    const before = calls.length;
    p.pay();
    await until(() => calls.slice(before).some((c) => c.name === "reLaunch"), 4000);
    assert.strictEqual(lastCall("reLaunch").arg.url, `/pages/order/order?id=${orderId}`);
  });

  await test("确认订单：在地址簿里换一个地址；没有地址时当场填", async () => {
    await api.call("saveAddress", { id: "", address: { name: "阿相", phone: "13900001234", region: ["北京市", "北京市", "朝阳区"], detail: "望京 8 号", isDefault: false } });
    const other = state().addresses.find((a) => a.name === "阿相");
    const p = load("pages/checkout/checkout.js");
    app.globalData.pickAddressId = other._id;
    p.onLoad({ id: "local-0008" });
    p.onShow();
    await until(() => p.data.piece);
    assert.strictEqual(p.data.address.name, "阿相");
    assert.strictEqual(app.globalData.pickAddressId, "", "选中的地址只带回一次");

    // 地址簿清空：表单展开，填完存进地址簿再下单
    state().addresses.slice().forEach((a) => api.call("deleteAddress", { id: a._id }));
    const q = load("pages/checkout/checkout.js");
    q.onLoad({ id: "local-0008" });
    q.onShow();
    await until(() => q.data.piece && state().addresses.length === 0);
    await sleep(200);
    assert.strictEqual(q.data.editing, true);
    await q.placeOrder();
    assert.strictEqual(lastCall("showToast").arg.title, "请先填写收货地址");
    q.onField(ev({ key: "name" }, { value: "阿相" }));
    q.onField(ev({ key: "phone" }, { value: "13900001234" }));
    q.onField(ev({ key: "detail" }, { value: "望京 8 号" }));
    q.onRegion(ev({}, { value: ["北京市", "北京市", "朝阳区"] }));
    await q.saveAddress();
    await until(() => state().addresses.length === 1);
    assert.strictEqual(state().addresses[0].isDefault, true, "第一条地址自动成为默认");
    await until(() => q.data.address && q.data.editing === false);
    const gone = load("pages/checkout/checkout.js");
    gone.onLoad({ id: pieceId });
    gone.onShow();
    await until(() => gone.data.gone);
  });

  await test("订单：继续支付 → 发货 → 确认收货 → 入藏", async () => {
    const { order: fresh } = await api.call("createOrder", { pieceId: "local-0005", addressId: state().addresses[0]._id });
    const o1 = load("pages/order/order.js");
    o1.onLoad({ id: fresh._id, pay: "1" });
    o1.onShow();
    await until(() => o1.data.order);
    assert.strictEqual(o1.data.sheetVisible, true);
    await o1.pay();
    await until(() => o1.data.order.state === "toShip");
    assert.strictEqual(pieceOf("0005").orderId, fresh._id);

    const work = load("pages/work/orders/orders.js");
    work.onShow();
    await until(() => work.data.list.length > 0);
    work.openShip(ev({ id: orderId }));
    work.onField(ev({ key: "trackingNo" }, { value: "SF 888" }));
    await work.saveShip();
    assert.strictEqual(state().orders.find((o) => o._id === orderId).state, "shipped");

    const o2 = load("pages/order/order.js");
    o2.onLoad({ id: orderId });
    o2.onShow();
    await until(() => o2.data.order);
    assert.strictEqual(o2.data.head.title, "已发货");
    o2.confirm();
    await until(() => state().orders.find((o) => o._id === orderId).state === "done");
    assert.strictEqual(lastCall("redirectTo").arg.url, `/pages/claimed/claimed?id=${pieceId}&via=order`);
    assert.strictEqual(pieceOf("0007").owner, "local-user");

    const c = load("pages/claimed/claimed.js");
    c.onLoad({ id: pieceId, via: "order" });
    c.onShow();
    await until(() => c.data.piece);
    assert.strictEqual(c.data.piece.seriesName, "龟背竹杯垫");
  });

  await test("订单：付款时作品已售出的那一单，买家看到的是待退款", async () => {
    const p = load("pages/order/order.js");
    p.onLoad({ id: "local-o3" });
    p.onShow();
    await until(() => p.data.order);
    assert.deepStrictEqual(p.data.head, { title: "订单已关闭", text: "付款时这件作品刚刚售出。" });
    assert.strictEqual(p.data.payText, "已支付，待退款");
    assert.strictEqual(p.data.order.refundDue, true);

    // 以后新增了状态却没配文案：给一句提示，不让整页报错
    const raw = state().orders.find((o) => o._id === "local-o3");
    raw.state = "brandNew";
    await p.load();
    assert.strictEqual(p.data.head.title, "订单处理中");
    assert.strictEqual(p.data.missing, "");
    raw.state = "closed";
    await p.load();
    assert.strictEqual(p.data.head.title, "订单已关闭");
  });

  await test("我的展馆：三件已入藏", async () => {
    const p = load("pages/pavilion/pavilion.js");
    p.onShow();
    await until(() => !p.data.loading);
    assert.deepStrictEqual(p.data.pieces.map((x) => x.no).sort(), ["0001", "0006", "0007"]);
    p.goClaim();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/claim/claim");
  });

  await test("认领：格式校验、错的码、扫码、成功", async () => {
    const p = load("pages/claim/claim.js");
    p.submit();
    assert.ok(p.data.errors.no && p.data.errors.code);
    p.onField(ev({ key: "no" }, { value: "00a03" }));
    p.onField(ev({ key: "code" }, { value: "9999" }));
    assert.strictEqual(p.data.form.no, "0003", "只留数字");
    await p.submit();
    await until(() => p.data.errors.code);
    p.scan();
    lastCall("scanCode").arg.success({ result: "https://wuxiang.example/c/0009/4242" });
    assert.deepStrictEqual(p.data.form, { no: "0009", code: "4242" });
    p.scan();
    lastCall("scanCode").arg.success({ result: "not-a-card" });
    assert.ok(p.data.formError.includes("不是物相"));
    p.onField(ev({ key: "no" }, { value: "0003" }));
    p.onField(ev({ key: "code" }, { value: "3303" }));
    const before = calls.length;
    p.submit();
    await until(() => calls.slice(before).some((c) => c.name === "redirectTo"), 4000);
    assert.strictEqual(lastCall("redirectTo").arg.url, "/pages/claimed/claimed?id=local-0003&via=card");
    assert.strictEqual(pieceOf("0003").owner, "local-user");
    const again = load("pages/claim/claim.js");
    again.onField(ev({ key: "no" }, { value: "0003" }));
    again.onField(ev({ key: "code" }, { value: "3303" }));
    await again.submit();
    assert.ok(again.data.formError.includes("已在你的展馆中"), again.data.formError);
  });

  await test("商家 · 作品管理：系列名和状态，溯源码；点一行进编辑", async () => {
    const p = load("pages/work/pieces/pieces.js");
    p.onShow();
    await until(() => p.data.list.length === 6);
    const counts = Object.fromEntries(p.data.tabs.map((t) => [t.key, t.count]));
    assert.deepStrictEqual(counts, { all: 6, sale: 1, pendingClaim: 0, sold: 1, claimed: 4 });
    const row = p.data.list.find((x) => x.no === "0008");
    assert.strictEqual(row.seriesName, "龟背竹杯垫");
    assert.strictEqual(row.statusText, "在售");
    assert.strictEqual(row.subText, "¥148");
    assert.deepStrictEqual(row.actions.map((a) => a.act), ["markSold"], "在售的行里有「标记已售」");
    assert.strictEqual(row.traceCode, "BJ-DHS-261120-01");
    const claimedRow = p.data.list.find((x) => x.no === "0007");
    assert.deepStrictEqual([claimedRow.statusText, claimedRow.subText.slice(0, 2), claimedRow.actions], ["已入藏", "入藏", []], "已入藏的写入藏日期，行里没有操作（撤销入藏在编辑页）");
    // 筛选：只看在售的
    p.setFilter(ev({ key: "sale" }));
    assert.deepStrictEqual(p.data.list.map((x) => x.no), ["0008"]);
    // 诊断条：页签和行各记一条 tap（对照组：这两个在真机上是通的）
    p.edit(ev({ id: "local-0001" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/new/new?id=local-0001");
  });

  await test("商家 · 作品管理：关键词即时过滤（名字、编号、认领码、溯源码，不分大小写），页签计数不随关键词变；两种空态", async () => {
    const { pieces } = await api.call("listPieces");
    assert.ok(pieces.length >= 6 && pieces.every((x) => x.familyName), "listPieces 每件都带着分类名（seriesId → series.familyId → families）");
    const p = load("pages/work/pieces/pieces.js");
    p.onLoad({});
    p.onShow();
    await until(() => p.data.list.length === pieces.length);
    const counts = Object.fromEntries(p.data.tabs.map((t) => [t.key, t.count]));
    const nos = (xs) => xs.map((x) => x.no);

    // 名字：子串。关键词马上进 data，列表等 200ms 防抖再筛
    const one = pieces.find((x) => x.no === "0007");
    p.onKeyword(ev({}, { value: "双色" }));
    assert.deepStrictEqual([p.data.keyword, nos(p.data.list)], ["双色", nos(pieces)], "敲完第一下列表还没动");
    await until(() => p.data.list.length < pieces.length);
    assert.deepStrictEqual(nos(p.data.list), nos(pieces.filter((x) => x.name.includes("双色"))), "按名字筛出 No. 0007");
    // 溯源码：子串、不分大小写（输小写也搜得到大写的码）
    p.onKeyword(ev({}, { value: one.traceCode.toLowerCase() }));
    await until(() => p.data.list.length === 1);
    assert.deepStrictEqual(nos(p.data.list), ["0007"], "溯源码小写也能搜到");
    // 编号：把「No. 」和前导零去掉再比，输 7、0007、No. 0007 都是 No. 0007；「搜索」键只是收起键盘，不等防抖
    for (const q of ["7", "0007", "No. 0007", "no.7"]) {
      p.onSearchConfirm(ev({}, { value: q }));
      assert.deepStrictEqual(nos(p.data.list), ["0007"], `编号「${q}」→ No. 0007`);
    }
    // 认领码：整串相等（按子串比的话输一个数字会捞出一堆）
    p.onSearchConfirm(ev({}, { value: one.claimCode }));
    assert.deepStrictEqual(nos(p.data.list), ["0007"], "认领码 7707 → No. 0007");
    // 页签计数是全部作品的状态计数，不随关键词变
    assert.deepStrictEqual(Object.fromEntries(p.data.tabs.map((t) => [t.key, t.count])), counts, "页签计数不随关键词变");

    // 空态一：这个页签有作品、被关键词筛没了
    p.onSearchConfirm(ev({}, { value: "根本没有这个词" }));
    assert.deepStrictEqual([p.data.list.length, p.data.emptyFiltered, p.data.loaded], [0, true, true], "有作品但被筛没了");
    const tpl = wxmlText("pages/work/pieces/pieces.wxml");
    assert.ok(/wx:if="\{\{emptyFiltered\}\}"[\s\S]*?没有符合的作品[\s\S]*?wx:else[\s\S]*?这里还没有作品/.test(tpl), "两种空态都在模板里，按 emptyFiltered 切换");
    // 空态二：页签本来就没作品（演示里认领中是 0 件），即使带着关键词也沿用「这里还没有作品」；切页签不清关键词
    const emptyTab = p.data.tabs.find((t) => t.key !== "all" && t.count === 0);
    assert.ok(emptyTab, "演示数据里有一个空页签");
    p.setFilter(ev({ key: emptyTab.key }));
    assert.deepStrictEqual([p.data.list.length, p.data.emptyFiltered, p.data.keyword], [0, false, "根本没有这个词"], "页签本来是空的不算被筛没；切页签不清关键词");
    p.setFilter(ev({ key: "all" }));
    p.clearKeyword();
    assert.deepStrictEqual([p.data.keyword, nos(p.data.list)], ["", nos(pieces)], "清空关键词回到全部");

    // 分类、器型的选项从作品里去重，按作品里出现的顺序
    assert.deepStrictEqual(p.familyOptions.map((f) => f.name), [...new Set(pieces.map((x) => x.familyName))], "分类选项按出现顺序去重");
    assert.deepStrictEqual(p.seriesOptions.map((s) => s.name), [...new Set(pieces.map((x) => x.seriesName))], "器型选项按出现顺序去重");
    // 筛选面板：打开时带着现在的条件（都是「全部」）；选了分类，器型只列这个分类下的；没点确定列表不动
    p.openSheet();
    assert.deepStrictEqual([p.data.sheetVisible, p.data.pickFamilyNames[0], p.data.pickSeriesNames[0], p.data.pickFamilyIndex, p.data.pickSeriesIndex], [true, "全部", "全部", 0, 0]);
    p.onPickFamily(ev({}, { value: 1 }));
    const fam = p.familyOptions[0];
    const inFam = p.seriesOptions.filter((s) => s.familyId === fam._id);
    assert.deepStrictEqual([p.data.pickFamilyId, p.data.pickSeriesNames], [fam._id, ["全部"].concat(inFam.map((s) => s.name))], "器型选项收窄到这个分类下");
    assert.ok(inFam.length < p.seriesOptions.length, "这个分类下的器型比全部少，收窄看得出来");
    assert.deepStrictEqual(nos(p.data.list), nos(pieces), "面板里改的是草稿，列表不动");
    p.confirmSheet();
    await until(() => !p.data.sheetVisible, 1000);
    const famPieces = pieces.filter((x) => x.familyId === fam._id);
    assert.deepStrictEqual([p.data.familyId, nos(p.data.list), p.data.chips], [fam._id, nos(famPieces), [{ key: "familyId", label: fam.name }]], "确定后按分类筛，底下出一枚标签");
    // 再选器型：叠加在分类上
    p.openSheet();
    assert.strictEqual(p.data.pickFamilyId, fam._id, "再打开时带着已选的分类");
    p.onPickSeries(ev({}, { value: 1 }));
    const ser = inFam[0];
    p.confirmSheet();
    await until(() => !p.data.sheetVisible, 1000);
    const both = famPieces.filter((x) => x.seriesId === ser._id);
    assert.deepStrictEqual([p.data.seriesId, nos(p.data.list), p.data.chips.map((c) => c.label)], [ser._id, nos(both), [fam.name, ser.name]], "分类 + 器型一起筛，两枚标签");
    // 和页签叠加：在售 + 分类 + 器型；切页签不清筛选条件，计数仍是全部作品的
    p.setFilter(ev({ key: "sale" }));
    assert.deepStrictEqual(nos(p.data.list), nos(both.filter((x) => x.status === "sale")), "在售 + 分类 + 器型");
    assert.deepStrictEqual([p.data.familyId, p.data.seriesId, Object.fromEntries(p.data.tabs.map((t) => [t.key, t.count]))], [fam._id, ser._id, counts], "切页签不清筛选，计数不变");
    // 面板里换一个分类，原来选的器型不在它下面：草稿里的器型清掉
    p.openSheet();
    p.onPickFamily(ev({}, { value: 2 }));
    assert.deepStrictEqual([p.data.pickFamilyId, p.data.pickSeriesId, p.data.pickSeriesIndex], [p.familyOptions[1]._id, "", 0], "器型不在新分类下就清掉");
    // 点遮罩关掉：草稿作废，条件不变
    p.closeSheet();
    await until(() => !p.data.sheetVisible, 1000);
    assert.deepStrictEqual([p.data.familyId, p.data.seriesId], [fam._id, ser._id], "没点确定，条件不变");
    // 去掉一个条件：点标签上的 ×
    p.removeChip(ev({ key: "familyId" }));
    assert.deepStrictEqual([p.data.familyId, p.data.seriesId, nos(p.data.list), p.data.chips], ["", ser._id, nos(both.filter((x) => x.status === "sale")), [{ key: "seriesId", label: ser.name }]], "去掉分类，器型和页签还在");
    // 重置 + 确定：条件全清，标签行也空了
    p.openSheet();
    p.resetSheet();
    assert.deepStrictEqual([p.data.pickFamilyId, p.data.pickSeriesId], ["", ""]);
    p.confirmSheet();
    await until(() => !p.data.sheetVisible, 1000);
    assert.deepStrictEqual([p.data.familyId, p.data.seriesId, p.data.chips, nos(p.data.list)], ["", "", [], nos(pieces.filter((x) => x.status === "sale"))]);
    // 选着的分类在重新读回来的列表里没有了（那几件被删了或换了器型）：条件自动清掉，不然筛不出东西又没标签可去
    p.setData({ familyId: "f-gone" });
    p.onShow();
    await until(() => p.data.familyId === "");

    // 模板：搜索框即时过滤，右边「筛选」打开面板；条件一行一个都没有时不渲染；面板复用 app.wxss 的半屏样式
    assert.ok(/<input[^>]*placeholder="搜名字、编号或认领码"[^>]*bindinput="onKeyword"/.test(tpl), "搜索框 bindinput 即时过滤");
    assert.ok(/bindtap="openSheet">筛选<\/button>/.test(tpl), "「筛选」按钮打开面板");
    assert.ok(/wx:if="\{\{chips\.length\}\}" class="wx-conds"/.test(tpl), "一个条件都没有时标签行不渲染");
    assert.ok(/bindtap="removeChip" data-key="\{\{item.key\}\}"/.test(tpl), "标签可点，带 key");
    const sheet = tpl.slice(tpl.indexOf('class="wx-sheet-layer'));
    assert.ok(/wx-sheet-backdrop" bindtap="closeSheet"/.test(sheet) && (sheet.match(/<picker /g) || []).length === 2 && /bindtap="resetSheet">重置</.test(sheet) && /bindtap="confirmSheet">确定</.test(sheet), "面板：遮罩关、分类和器型两个选择器、重置和确定");
  });

  await test("商家 · 作品管理：认领中的行带认领人和时间，提示「点这一行处理」；编辑页撤销认领连点只做一次", async () => {
    // 挑一件在售的，以当前用户的身份认领
    const target = state().pieces.find((x) => !x.owner && !x.claimer && !x.orderId && !x.soldAt && x.onSale && x.priceFen > 0);
    await api.call("claimPiece", { pieceId: target._id });
    assert.strictEqual(pieceOf(target.no).claimer, "local-user");
    const pad = (n) => String(n).padStart(2, "0");
    const t = new Date(pieceOf(target.no).claimAt);
    const timeText = `${pad(t.getMonth() + 1)}.${pad(t.getDate())} ${pad(t.getHours())}:${pad(t.getMinutes())}`;
    const prevName = state().user.nickName;
    try {
      // 工作台「待确认认领」带 filter 进来：onLoad 一跑页签就在 data 里，不等列表回来
      const p = load("pages/work/pieces/pieces.js");
      p.onLoad({ filter: "pendingClaim" });
      assert.strictEqual(p.data.filter, "pendingClaim", "带进来的筛选第一帧就进了 data");
      p.onShow();
      await until(() => p.data.list.length === 1);
      let row = p.data.list[0];
      assert.strictEqual(row._id, target._id);
      assert.deepStrictEqual([row.statusText, row.claimerText, row.claimAtText], ["认领中，待确认", prevName, timeText], "状态、认领人、认领时间各一行");
      assert.strictEqual(row.claimerAvatar, state().user.avatarUrl, "头像跟着 listPieces 带回来");
      assert.deepStrictEqual(row.actions.map((a) => [a.act, a.label]), [["confirm", "同意认领"], ["revoke", "撤销认领"]], "认领中的行里是「同意认领」「撤销认领」两个操作");
      assert.strictEqual(row.subText, prevName, "认领人那一行还是 subText，头像在它左边");
      // 切到全部再切回来，页签计数跟着变
      p.setFilter(ev({ key: "all" }));
      assert.ok(p.data.list.length > 1);
      const counts = Object.fromEntries(p.data.tabs.map((x) => [x.key, x.count]));
      assert.strictEqual(counts.pendingClaim, 1);
      p.setFilter(ev({ key: "pendingClaim" }));
      assert.deepStrictEqual(p.data.list.map((x) => x._id), [target._id]);

      // 编辑页：撤销认领按钮上面一块认领人
      const e = load("pages/work/new/new.js");
      e.onLoad({ id: target._id });
      e.onShow();
      await until(() => e.data.id === target._id);
      assert.deepStrictEqual(e.data.claimInfo, { no: target.no, name: prevName, avatar: state().user.avatarUrl, timeText }, "编辑页 data 里有认领人");
      assert.strictEqual(e.data.canAgree, true, "认领中的作品在编辑页有「同意认领」");
      assert.deepStrictEqual([e.data.canRevoke, e.data.revokeAsk.title], [true, "撤销认领"]);
      // 再录一件：认领人清掉
      e.again();
      assert.strictEqual(e.data.claimInfo, null, "再录一件时不带上一个的认领人");

      // 没设昵称：「未设昵称 · openid 后 4 位」，列表和编辑页都一样。演示数据不让把昵称清空，直接改存储
      state().user.nickName = "";
      p.onShow();
      await until(() => p.data.list[0] && p.data.list[0].claimerText !== prevName);
      assert.strictEqual(p.data.list[0].claimerText, "未设昵称 · user");
      const e2 = load("pages/work/new/new.js");
      e2.onLoad({ id: target._id });
      e2.onShow();
      await until(() => e2.data.id === target._id);
      assert.strictEqual(e2.data.claimInfo.name, "未设昵称 · user");
      state().user.nickName = prevName;

      // 编辑页撤销认领：红色弹窗 → 处理中 → 回到在售 → 回列表。连点两下只做一次，只 toast 一次（在途守卫）
      const before = calls.length;
      e2.revoke();
      e2.revoke();
      await until(() => !e2.actBusy && !pieceOf(target.no).claimer, 4000);
      await sleep(200);
      const modal = calls.slice(before).find((c) => c.name === "showModal");
      assert.deepStrictEqual([modal.arg.title, modal.arg.confirmText, modal.arg.confirmColor], ["撤销认领", "撤销认领", "#B3261E"], "撤销是红色弹窗");
      assert.ok(calls.slice(before).some((c) => c.name === "showLoading"), "处理中整屏 loading");
      const toasts = calls.slice(before).filter((c) => c.name === "showToast").map((c) => c.arg.title);
      assert.deepStrictEqual(toasts, ["已撤销"], "连点只做一次，不会先成功再失败地各 toast 一次");
      assert.ok(calls.slice(before).some((c) => c.name === "redirectTo"), "回作品列表");
      assert.deepStrictEqual([pieceOf(target.no).claimer, pieceOf(target.no).claimAt], ["", ""], "撤销后回到在售");
      // 撤销以后编辑页重新读，认领人没了
      e2.ready = false;
      await e2.load();
      assert.strictEqual(e2.data.claimInfo, null);
      assert.strictEqual(e2.data.canRevoke, false);
    } finally {
      // 还原成在售、昵称放回去，不影响后面的用例
      await api.call("claimAdmin", { action: "revoke", id: target._id }).catch(() => {});
      state().user.nickName = prevName;
    }
  });

  await test("商家 · 作品管理：行内的一键操作（.wx-act → run）留在列表里刷新", async () => {
    const target = state().pieces.find((x) => !x.owner && !x.claimer && !x.orderId && !x.soldAt && x.onSale && x.priceFen > 0);
    try {
      const p = load("pages/work/pieces/pieces.js");
      p.onLoad({});
      p.onShow();
      await until(() => p.data.list.length > 0);

      // 标记已售：不弹窗、整屏处理中、列表原地刷新（不进编辑页），行里换成「撤销已售」
      let before = calls.length;
      p.run(ev({ id: target._id, act: "markSold" }));
      await until(() => !p.actBusy && pieceOf(target.no).soldAt, 4000);
      await sleep(100);
      assert.ok(!calls.slice(before).some((c) => c.name === "showModal"), "标记已售随时能撤，不弹窗");
      assert.ok(calls.slice(before).some((c) => c.name === "showLoading"), "处理中整屏 loading");
      assert.ok(["navigateTo", "redirectTo", "navigateBack"].every((n) => !calls.slice(before).some((c) => c.name === n)), "留在列表里");
      assert.deepStrictEqual(calls.slice(before).filter((c) => c.name === "showToast").map((c) => c.arg.title), ["已标记已售"]);
      let row = p.data.list.find((x) => x._id === target._id);
      assert.deepStrictEqual([row.statusText, row.subText.slice(0, 2), row.actions.map((a) => a.act)], ["已售出", "售出", ["unmarkSold"]]);
      // 撤销已售：同样不弹窗，回到在售
      p.run(ev({ id: target._id, act: "unmarkSold" }));
      await until(() => !p.actBusy && !pieceOf(target.no).soldAt, 4000);
      await sleep(100);
      assert.deepStrictEqual(p.data.list.find((x) => x._id === target._id).actions.map((a) => a.act), ["markSold"]);
      // 不认识的操作：什么都不做
      before = calls.length;
      p.run(ev({ id: target._id, act: "nope" }));
      await sleep(100);
      assert.ok(!calls.slice(before).some((c) => ["showModal", "showLoading", "showToast"].includes(c.name)));

      // 认领它，测行里的同意 / 撤销
      await api.call("claimPiece", { pieceId: target._id });
      p.onShow();
      await until(() => p.data.list.find((x) => x._id === target._id && x.status === "pendingClaim"));
      before = calls.length;
      modalAnswer.confirm = false;
      p.run(ev({ id: target._id, act: "confirm" }));
      await sleep(150);
      modalAnswer.confirm = true;
      let modal = calls.slice(before).find((c) => c.name === "showModal");
      assert.deepStrictEqual([modal.arg.title, modal.arg.confirmText, modal.arg.content.includes(`No. ${target.no}`)], ["同意认领", "同意认领", true], "同意认领先弹窗");
      assert.ok(!("confirmColor" in modal.arg), "同意认领不带 confirmColor 键：值为 undefined 的键传给 showModal，iOS 新基础库会静默失败");
      assert.ok(!calls.slice(before).some((c) => c.name === "showLoading"), "弹窗选取消，不发请求");
      assert.strictEqual(pieceOf(target.no).owner, "");
      before = calls.length;
      p.run(ev({ id: target._id, act: "confirm" }));
      await until(() => !p.actBusy && pieceOf(target.no).owner === "local-user", 4000);
      await sleep(100);
      assert.deepStrictEqual(calls.slice(before).filter((c) => c.name === "showToast").map((c) => c.arg.title), ["已同意，作品已入藏"]);
      assert.deepStrictEqual(p.data.list.find((x) => x._id === target._id).actions, [], "入藏后行里没有操作（撤销入藏在编辑页）");
      await api.call("claimAdmin", { action: "revoke", id: target._id });
      await api.call("claimPiece", { pieceId: target._id });
      p.onShow();
      await until(() => p.data.list.find((x) => x._id === target._id && x.status === "pendingClaim"));
      // 撤销认领：红色弹窗 → 处理中 → 回到在售
      before = calls.length;
      p.run(ev({ id: target._id, act: "revoke" }));
      await until(() => !p.actBusy && !pieceOf(target.no).claimer, 4000);
      await sleep(100);
      modal = calls.slice(before).find((c) => c.name === "showModal");
      assert.deepStrictEqual([modal.arg.title, modal.arg.confirmColor], ["撤销认领", "#B3261E"], "撤销是红色弹窗");
      assert.deepStrictEqual(calls.slice(before).filter((c) => c.name === "showToast").map((c) => c.arg.title), ["已撤销"]);
      assert.deepStrictEqual(p.data.list.find((x) => x._id === target._id).actions.map((a) => a.act), ["markSold"], "撤销后行里回到「标记已售」");
    } finally {
      await api.call("claimAdmin", { action: "unmarkSold", id: target._id }).catch(() => {});
      await api.call("claimAdmin", { action: "revoke", id: target._id }).catch(() => {});
    }
  });

  await test("商家 · 编辑页：认领中的作品能「同意认领」——弹窗、处理中、入藏、回列表；入藏后按钮消失", async () => {
    const target = state().pieces.find((x) => !x.owner && !x.claimer && !x.orderId && !x.soldAt && x.onSale && x.priceFen > 0);
    await api.call("claimPiece", { pieceId: target._id });
    try {
      const p = load("pages/work/new/new.js");
      p.onLoad({ id: target._id });
      p.onShow();
      await until(() => p.data.id === target._id && p.data.claimInfo);
      assert.deepStrictEqual([p.data.canAgree, p.data.canRevoke], [true, true]);
      const before = calls.length;
      p.agree();
      await until(() => pieceOf(target.no).owner === "local-user", 4000);
      await sleep(200);
      const modal = calls.slice(before).find((c) => c.name === "showModal");
      assert.deepStrictEqual([modal.arg.title, modal.arg.confirmText, modal.arg.content.includes(`No. ${target.no}`)], ["同意认领", "同意认领", true], "弹窗文案：同意认领，带编号");
      assert.ok(calls.slice(before).some((c) => c.name === "showLoading"), "处理中整屏 loading");
      const toasts = calls.slice(before).filter((c) => c.name === "showToast").map((c) => c.arg.title);
      assert.deepStrictEqual(toasts, ["已同意，作品已入藏"]);
      assert.deepStrictEqual([pieceOf(target.no).owner, pieceOf(target.no).claimer], ["local-user", ""], "认领人成为主人，认领中清空");
      assert.ok(calls.slice(before).some((c) => c.name === "redirectTo"), "回作品列表");
      // 已入藏以后再进编辑页：没有同意按钮，撤销变成「撤销入藏」
      const again = load("pages/work/new/new.js");
      again.onLoad({ id: target._id });
      again.onShow();
      await until(() => again.data.id === target._id);
      assert.deepStrictEqual([again.data.canAgree, again.data.canRevoke, again.data.revokeAsk.title], [false, true, "撤销入藏"]);
    } finally {
      // 撤销入藏，还原成在售
      await api.call("claimAdmin", { action: "revoke", id: target._id }).catch(() => {});
    }
  });

  await test("商家 · 编辑页：在售的「标记已售」、标记过的「撤销已售」——不弹窗、处理中、回列表；按钮跟着状态换", async () => {
    const target = state().pieces.find((x) => !x.owner && !x.claimer && !x.orderId && !x.soldAt && x.onSale && x.priceFen > 0);
    try {
      const p = load("pages/work/new/new.js");
      p.onLoad({ id: target._id });
      p.onShow();
      await until(() => p.data.id === target._id);
      assert.deepStrictEqual([p.data.canMarkSold, p.data.canUnmarkSold, p.data.canAgree, p.data.canRevoke], [true, false, false, false], "在售的只有「标记已售」");
      const before = calls.length;
      p.markSold();
      await until(() => pieceOf(target.no).soldAt, 4000);
      await sleep(200);
      assert.ok(!calls.slice(before).some((c) => c.name === "showModal"), "标记已售随时能撤，不弹窗");
      assert.ok(calls.slice(before).some((c) => c.name === "showLoading"), "处理中整屏 loading");
      assert.deepStrictEqual(calls.slice(before).filter((c) => c.name === "showToast").map((c) => c.arg.title), ["已标记已售"]);
      assert.ok(calls.slice(before).some((c) => c.name === "redirectTo"), "回作品列表");
      // 标记过已售的再进编辑页：「标记已售」换成「撤销已售」
      const again = load("pages/work/new/new.js");
      again.onLoad({ id: target._id });
      again.onShow();
      await until(() => again.data.id === target._id);
      assert.deepStrictEqual([again.data.canMarkSold, again.data.canUnmarkSold, again.data.canAgree, again.data.canRevoke], [false, true, false, false], "已售的只有「撤销已售」");
      const before2 = calls.length;
      again.unmarkSold();
      await until(() => !again.actBusy && !pieceOf(target.no).soldAt, 4000);
      await sleep(200);
      assert.deepStrictEqual(calls.slice(before2).filter((c) => c.name === "showToast").map((c) => c.arg.title), ["已撤销已售"]);
      assert.ok(calls.slice(before2).some((c) => c.name === "redirectTo"), "回作品列表");
    } finally {
      await api.call("claimAdmin", { action: "unmarkSold", id: target._id }).catch(() => {});
    }
  });

  await test("商家 · 新建档案：先选系列再选器型；正反面各一张；材质、日期、溯源码跟着带出来", async () => {
    const p = load("pages/work/new/new.js");
    p.onShow();
    await until(() => p.data.allSeries.length === 4 && p.data.traceCode);
    // 默认：第一个系列、它的第一个器型、第一种材质；生产日期是今天
    assert.deepStrictEqual([p.data.familyId, p.data.seriesId, p.data.materialId], ["f-wenwan", "s-chaze", "m-dhs"]);
    assert.deepStrictEqual([p.data.familyLabel, p.data.seriesLabel, p.data.form.material], ["红木×文玩", "茶则", "大红酸枝"]);
    assert.deepStrictEqual(p.data.seriesNames, ["茶则", "镇纸", "香插"], "器型列表里只有所选系列下的");
    assert.strictEqual(p.data.madeOn, todayText());
    assert.strictEqual(p.data.traceCode, `CZ-DHS-${todayCode()}-${seqOfToday()}`, "溯源码按规则自动生成");
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "请添加正面图");

    // 换系列：器型换成这个系列下的
    p.onFamily(ev({}, { value: 1 }));
    assert.deepStrictEqual([p.data.familyId, p.data.seriesId, p.data.seriesLabel, p.data.seriesNames], ["f-rezhi", "s-guibeizhu", "龟背竹杯垫", ["龟背竹杯垫"]]);
    p.onFamily(ev({}, { value: 0 }));
    p.onSeries(ev({}, { value: 1 }));
    assert.deepStrictEqual([p.data.seriesId, p.data.seriesLabel, p.data.seriesIndex], ["s-zhenzhi", "镇纸", 1]);
    // 物语：平时是一段文字，点一下才换成输入框，编辑完再换回去
    assert.strictEqual(p.data.editingStory, false, "页面上一开始不放多行输入框");
    p.editStory();
    assert.strictEqual(p.data.editingStory, true);
    p.onField(ev({ key: "story" }, { value: "一块老料，两道纹。\n留住了。" }));
    assert.strictEqual(p.data.form.story, "一块老料，两道纹。\n留住了。", "输入框里的内容进了表单");
    p.onAreaBlur();
    assert.strictEqual(p.data.editingStory, false, "编辑完换回文字");
    // 换材质、改日期：溯源码跟着变
    p.onMaterial(ev({}, { value: 1 }));
    assert.strictEqual(p.data.form.material, "微凹黄檀", "材质名称带进表单");
    await until(() => p.data.traceCode.startsWith("ZZ-WAH-"));
    p.onMadeOn(ev({}, { value: "2031-02-03" }));
    await until(() => p.data.traceCode === "ZZ-WAH-310203-01");
    assert.deepStrictEqual([p.data.madeOn, p.data.madeOnPicker], ["2031.02.03", "2031-02-03"]);
    // 手改溯源码：以后不再自动变；「按规则生成」能恢复
    p.onTrace(ev({}, { value: "My-Piece-9" }));
    assert.deepStrictEqual([p.data.traceCode, p.data.traceAuto], ["My-Piece-9", false]);
    p.onMaterial(ev({}, { value: 2 }));
    await sleep(200);
    assert.strictEqual(p.data.traceCode, "My-Piece-9", "手改过的不跟着变");
    p.resetTrace();
    await until(() => p.data.traceCode === "ZZ-JZH-310203-01");

    // 图片：正面、反面各一张。点格子可以拍照，也可以从相册选，一次只取一张
    global.wx.chooseMedia = () => Promise.resolve({ tempFiles: [{ tempFilePath: "wxfile://a.jpg" }] });
    await p.addImage(ev({ side: "front" }));
    delete global.wx.chooseMedia;
    assert.strictEqual(p.data.front, "wxfile://a.jpg");
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "请添加反面图");
    global.wx.chooseMedia = () => Promise.resolve({ tempFiles: [{ tempFilePath: "wxfile://b.jpg" }, { tempFilePath: "wxfile://c.jpg" }] });
    await p.addImage(ev({ side: "back" }));
    delete global.wx.chooseMedia;
    assert.strictEqual(p.data.back, "wxfile://b.jpg", "一次只取一张");
    p.removeImage(ev({ side: "back" }));
    assert.strictEqual(p.data.back, "");
    global.wx.chooseMedia = () => Promise.resolve({ tempFiles: [{ tempFilePath: "wxfile://d.jpg" }] });
    await p.addImage(ev({ side: "back" }));
    delete global.wx.chooseMedia;
    p.onField(ev({ key: "name" }, { value: "镇纸 · 小山" }));
    p.onField(ev({ key: "highlight" }, { value: "一道直纹" }));
    p.onField(ev({ key: "price" }, { value: "" }));
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "上架出售的作品请填写价格");
    p.onField(ev({ key: "price" }, { value: "88" }));
    await p.save();
    await until(() => p.data.saved);
    const saved = p.data.saved;
    assert.deepStrictEqual([saved.no, saved.seriesName, saved.statusText], ["0009", "镇纸", "在售"]);
    assert.deepStrictEqual([saved.material, saved.materialId, saved.images, saved.madeOn, saved.traceCode, saved.seqOfDay], ["交趾黄檀", "m-jzh", ["wxfile://a.jpg", "wxfile://d.jpg"], "2031.02.03", "ZZ-JZH-310203-01", 1]);
    // 再录一件：系列、器型、材质留着（一般是同一批），图和日期重来
    p.again();
    assert.deepStrictEqual([p.data.front, p.data.back, p.data.seriesId, p.data.materialId, p.data.madeOn], ["", "", "s-zhenzhi", "m-jzh", todayText()]);
    await until(() => p.data.traceCode === `ZZ-JZH-${todayCode()}-${seqOfToday()}`);

    // 编辑：系列、器型、材质、日期、溯源码和正反面都带出来
    const e = load("pages/work/new/new.js");
    e.onLoad({ id: "local-0003" });
    e.onShow();
    await until(() => e.data.id === "local-0003" && e.data.allSeries.length === 4);
    e.syncPickers();
    assert.deepStrictEqual([e.data.familyId, e.data.seriesId, e.data.seriesLabel, e.data.seriesIndex], ["f-wenwan", "s-zhenzhi", "镇纸", 1]);
    assert.deepStrictEqual([e.data.front, e.data.back, e.data.extra.length], ["/images/paperweight.jpg", "/images/grain-macro.jpg", 0]);
    assert.deepStrictEqual([e.data.materialId, e.data.madeOn, e.data.traceCode, e.data.traceAuto], ["m-jzh", "2026.10.05", "ZZ-JZH-261005-01", false], "有溯源码的原样带出来，不去改它");
    assert.strictEqual(e.data.canRevoke, true);
    // 旧作品多出来的第三张图不在页面上显示，保存时原样带回去
    const old = load("pages/work/new/new.js");
    old.onLoad({ id: "local-0007" });
    old.onShow();
    await until(() => old.data.id === "local-0007" && old.data.allSeries.length === 4);
    assert.deepStrictEqual([old.data.front, old.data.back, old.data.extra], ["/images/leaf-duo.jpg", "/images/grain-macro.jpg", ["/images/leaf-duo-daylight.jpg"]]);
  });

  await test("商家 · 新建档案：AI 写简介按正面、反面两张图填进亮点和物语；两栏里有字时先问一下", async () => {
    // 入口按 AI_INTRO_ENABLED 暂隐（下一条用例盯模板），处理函数留着，这里直接调它测逻辑
    const p = load("pages/work/new/new.js");
    p.onShow();
    await until(() => p.data.allSeries.length === 4);
    await p.writeIntro();
    assert.strictEqual(lastCall("showToast").arg.title, "请先添加正面图", "没有图时点不了");
    assert.strictEqual(p.data.aiBusy, false);

    global.wx.chooseMedia = () => Promise.resolve({ tempFiles: [{ tempFilePath: "wxfile://a.jpg" }, { tempFilePath: "wxfile://b.jpg" }] });
    await p.addImage(ev({ side: "front" }));
    await p.addImage(ev({ side: "back" }));
    delete global.wx.chooseMedia;
    p.onField(ev({ key: "name" }, { value: "茶针 · 一寸" }));
    p.onMaterial(ev({}, { value: 1 }));

    // 两栏是空的：不问，直接填
    const modals = () => calls.filter((c) => c.name === "showModal").length;
    const before = modals();
    const running = p.writeIntro();
    assert.strictEqual(p.data.aiBusy, true, "等模型的时候按钮显示在写");
    await running;
    assert.strictEqual(modals(), before, "两栏是空的不用问");
    assert.strictEqual(p.data.aiBusy, false);
    assert.deepStrictEqual(
      [p.data.form.highlight, p.data.form.story],
      ["演示草稿：微凹黄檀，顺着纹理下刀", "这是本地演示里 AI 写的物语：茶针 · 一寸以微凹黄檀为料，看了 2 张作品图。连上豆包之后，这里会是按图片写的草稿。"],
      "按选的材质和填的名称写，带正面、反面两张"
    );

    // 两栏里有字：先问；选了不替换，内容原样不动
    const kept = p.data.form.highlight;
    modalAnswer.confirm = false;
    await p.writeIntro();
    modalAnswer.confirm = true;
    const asked = lastCall("showModal").arg;
    assert.deepStrictEqual([asked.title, asked.confirmText], ["替换现在写的内容？", "替换"]);
    assert.strictEqual(p.data.form.highlight, kept, "不替换时内容不动");

    // 选了替换：新草稿盖上去
    p.onMaterial(ev({}, { value: 0 }));
    await p.writeIntro();
    assert.strictEqual(p.data.form.highlight, "演示草稿：大红酸枝，顺着纹理下刀");

    // 云函数报错（比如还没配密钥）：把原因告诉商家，按钮恢复
    const realCall = api.call;
    api.call = async () => {
      throw Object.assign(new Error("AI 写简介还没有配置"), { code: "AI_OFF" });
    };
    const q = load("pages/work/new/new.js");
    q.setData({ front: "wxfile://a.jpg" });
    await q.writeIntro();
    api.call = realCall;
    assert.strictEqual(lastCall("showToast").arg.title, "AI 写简介还没有配置");
    assert.strictEqual(q.data.aiBusy, false, "失败后按钮恢复");
    assert.strictEqual(q.data.form.highlight, "", "失败时不往表单里写东西");
  });

  await test("商家 · 新建档案：「AI 写简介」入口跟着 AI_INTRO_ENABLED 走——上线版默认不渲染，开关打开才出来；处理函数一直在", async () => {
    const config = require(path.join(MP, "utils", "config.js"));
    assert.strictEqual(config.AI_INTRO_ENABLED, false, "上线版默认关");
    const p = load("pages/work/new/new.js");
    assert.strictEqual(p.data.aiIntroEnabled, false, "开关交给了页面，模板据此不渲染");
    assert.strictEqual(typeof p.writeIntro, "function", "处理函数留着，没删");
    // 按钮和它下面那行说明是一整块，包在 wx:if 里；模板里也只有这一处入口，没有漏在开关外面的
    const tpl = wxmlText("pages/work/new/new.wxml");
    assert.ok(/<view wx:if="\{\{aiIntroEnabled\}\}" class="wx-ai">\s*<button[^>]*bindtap="writeIntro">/.test(tpl), "按钮整块包在 wx:if 里");
    assert.strictEqual((tpl.match(/writeIntro/g) || []).length, 1, "模板里只有这一处 writeIntro");

    // 把开关临时打开（和下面 SELL_IN_APP 那组同一个办法）：页面脚本每次 load() 都重新 require，开关是加载时读的
    const was = config.AI_INTRO_ENABLED;
    config.AI_INTRO_ENABLED = true;
    const on = load("pages/work/new/new.js");
    assert.strictEqual(on.data.aiIntroEnabled, true, "开关打开：入口就渲染");
    config.AI_INTRO_ENABLED = was;
  });

  await test("商家 · 订单管理：发货弹层", async () => {
    await api.call("createOrder", { pieceId: pieceOf("0009")._id, addressId: state().addresses[0]._id });
    await api.call("payOrder", { orderId: state().orders.find((o) => o.piece.no === "0009")._id });
    const p = load("pages/work/orders/orders.js");
    p.onShow();
    await until(() => p.data.tabs.length === 4 && p.data.list.length > 0);
    assert.deepStrictEqual(p.data.tabs.map((t) => t.count), [2, 0, 1, 1]);
    p.openShip(ev({ id: p.data.list[0]._id }));
    assert.strictEqual(p.data.form.carrier, "顺丰速运");
    p.onField(ev({ key: "trackingNo" }, { value: "SF 9" }));
    await p.saveShip();
    assert.strictEqual(lastCall("showToast").arg.title, "已发货");
    // 待退款页签：列出的是那笔已收款、作品没锁上的订单，点「查看」进详情页（退款说明和订单号都在那里）
    p.setFilter(ev({ key: "refund" }));
    assert.deepStrictEqual(p.data.list.map((o) => o._id), ["local-o3"]);
    const modalsBefore = calls.filter((c) => c.name === "showModal").length;
    p.view(ev({ id: "local-o3" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/order/order?id=local-o3", "点行、点「查看」都进商家订单详情页");
    assert.strictEqual(calls.filter((c) => c.name === "showModal").length, modalsBefore, "不再弹 showModal");
  });

  await test("商家 · 订单详情：各状态文案、待退款不给收货信息、发货弹层保存后变待收货、长按复制订单号", async () => {
    const fmt = require(path.join(MP, "utils", "format.js"));
    const open = async (id) => {
      const q = load("pages/work/order/order.js");
      q.onLoad({ id });
      q.onShow();
      await until(() => q.data.order || q.data.missing);
      return q;
    };

    // 待发货：金额、下单时间、收货信息都在；运费是 0 不单列，还没发货没有物流
    const toShip = state().orders.find((o) => o.state === "toShip");
    const p = await open(toShip._id);
    assert.deepStrictEqual([p.data.head.title, p.data.showAddress, p.data.canShip, p.data.shipLabel], ["待发货", true, true, "发货"]);
    assert.deepStrictEqual([p.data.order.no, p.data.amountText, p.data.freightText, p.data.placedText], [toShip.no, fmt.yuan(toShip.amountFen), "", fmt.dateTime(toShip.placedAt)]);
    assert.strictEqual(p.data.shipText, "");
    p.copyNo();
    assert.strictEqual(lastCall("setClipboardData").arg.data, toShip.no, "长按订单号：复制的是完整订单号");

    // 发货弹层：单号空着保存不了；填了保存，变成待收货、物流出现
    p.openShip();
    assert.deepStrictEqual([p.data.sheetVisible, p.data.form], [true, { carrier: "顺丰速运", trackingNo: "" }]);
    p.onField(ev({ key: "trackingNo" }, { value: "  " }));
    await p.saveShip();
    assert.strictEqual(lastCall("showToast").arg.title, "请填写快递公司和单号");
    assert.strictEqual(p.data.sheetVisible, true, "没保存成功弹层不关");
    p.onField(ev({ key: "trackingNo" }, { value: "SF 3062 4471" }));
    await p.saveShip();
    assert.strictEqual(lastCall("showToast").arg.title, "已发货");
    await until(() => p.data.order.state === "shipped");
    assert.deepStrictEqual([p.data.head.title, p.data.canShip, p.data.shipLabel, p.data.shipText], ["待收货", true, "填单号", "顺丰速运　SF 3062 4471"], "保存后重拉详情：状态、按钮、物流都换了");
    // 已发货的再点「填单号」：弹层带着原来的快递公司和单号
    p.openShip();
    assert.deepStrictEqual(p.data.form, { carrier: "顺丰速运", trackingNo: "SF 3062 4471" });
    p.closeSheet();
    await sleep(300);
    assert.strictEqual(p.data.sheetVisible, false);

    // 待退款：标「待退款」，不给收货信息，说明让商家去商户平台，完整订单号在页面上
    const r = await open("local-o3");
    assert.deepStrictEqual([r.data.head.title, r.data.showAddress, r.data.canShip], ["待退款", false, false]);
    assert.ok(r.data.head.text.includes("商户平台"), r.data.head.text);
    assert.strictEqual(r.data.order.no, state().orders.find((o) => o._id === "local-o3").no);

    // 待付款、已关闭、已完成。演示里那笔待付款的在「我的订单」里已经取消掉了，这里现下一单
    const onSale = state().pieces.find((x) => !x.owner && !x.orderId && x.onSale && x.priceFen > 0);
    const { order: unpaid } = await api.call("createOrder", { pieceId: onSale._id, addressId: state().addresses[0]._id });
    const u = await open(unpaid._id);
    assert.deepStrictEqual([u.data.head.title, u.data.showAddress, u.data.canShip], ["待付款", true, false]);
    await api.call("cancelOrder", { orderId: unpaid._id });
    assert.strictEqual((await open("local-o2")).data.head.title, "已关闭");
    const done = await open(orderId);
    assert.deepStrictEqual([done.data.head.title, done.data.showAddress, done.data.canShip], ["已完成", true, false]);

    // 以后新增了状态却没配文案：给一句提示，不让整页报错
    const raw = state().orders.find((o) => o._id === "local-o3");
    raw.state = "brandNew";
    raw.refundDue = false;
    await r.load();
    assert.deepStrictEqual([r.data.head.title, r.data.missing, r.data.showAddress], ["处理中", "", true]);
    raw.state = "closed";
    raw.refundDue = true;

    // 没有这笔订单：显示失败页；「回订单列表」在没有上一页时 redirectTo 到订单页
    const missing = await open("nope");
    assert.deepStrictEqual([missing.data.order, missing.data.missing !== ""], [null, true]);
    missing.back();
    assert.strictEqual(lastCall("redirectTo").arg.url, "/pages/work/orders/orders");
  });

  await test("商家 · 订单管理：工作台带 state 进来，落在那个页签", async () => {
    const p = load("pages/work/orders/orders.js");
    p.onLoad({ state: "refund" });
    p.onShow();
    await until(() => p.data.list.length > 0);
    assert.strictEqual(p.data.filter, "refund");
    assert.ok(p.data.list.every((o) => o.refundDue), "待退款页签里都是 refundDue 的单");
  });

  await test("商家 · 工作台：作品概况四格各进对应筛选、下面一颗新建档案主按钮；经营数字；待办落到订单页签；根页之间用 redirectTo", async () => {
    // 这一组连经营数字一起看，所以把站内交易的开关临时打开（和文件开头强制 USE_MOCK 是同一个办法），看完改回去。
    // home.js 每次load() 都重新 require，utils/page.js 却一直在缓存里，要清一下它的缓存，sellInApp 才会跟着变
    const config = require(path.join(MP, "utils", "config.js"));
    const sellWas = config.SELL_IN_APP;
    config.SELL_IN_APP = true;
    delete require.cache[require.resolve(path.join(MP, "utils", "page.js"))];
    // 经营数字要有付过款的单才算得出东西：跑整套时前面已经付过几笔（都是今天下的，也就是本月）；
    // 单独跑这一组时演示数据里付过款的一笔都没有，补一笔
    const DEALS = ["toShip", "shipped", "done"];
    if (!state().orders.some((o) => DEALS.includes(o.state) && !o.refundDue)) {
      const onSale = state().pieces.find((x) => !x.owner && !x.orderId && x.onSale && x.priceFen > 0);
      const { order } = await api.call("createOrder", { pieceId: onSale._id, addressId: state().addresses[0]._id });
      await api.call("payOrder", { orderId: order._id });
    }
    // 三笔专门造的单，让「按付款日归桶」「本月过滤」「待退款不算」各自都能被测出来：
    // tA 20 天前下单、3 天前付款；tB 上个月付款；tC 付了款但要退款
    const DAY = 86400000;
    const baseOrder = state().orders.find((o) => DEALS.includes(o.state)) || state().orders[0];
    const mk = (id, patch) => Object.assign({}, baseOrder, { _id: id, no: `WXTEST${id}`, ship: null, refundDue: false, state: "toShip" }, patch);
    state().orders.push(
      mk("local-tA", { placedAt: Date.now() - 20 * DAY, paidAt: Date.now() - 3 * DAY, amountFen: 10000 }),
      mk("local-tB", { placedAt: Date.now() - 41 * DAY, paidAt: Date.now() - 40 * DAY, amountFen: 5000 }),
      mk("local-tC", { placedAt: Date.now(), paidAt: Date.now(), amountFen: 7000, refundDue: true })
    );
    const p = load("pages/work/home/home.js");
    assert.strictEqual(p.data.loaded, false, "数字回来之前不显示");
    p.onShow();
    await until(() => p.data.loaded);
    assert.strictEqual(p.data.sellInApp, true, "开关交给了页面，模板据此显示待办、经营和最近订单");
    const { pieces } = await api.call("listPieces");
    const cnt = (k) => pieces.filter((x) => x.status === k).length;
    assert.deepStrictEqual(p.data.pieceCounts, { sale: cnt("sale"), pendingClaim: cnt("pendingClaim"), claimed: cnt("claimed"), total: pieces.length });
    const { orders } = await api.call("listOrders");
    const sorted = orders.slice().sort((a, b) => b.placedAt - a.placedAt);
    assert.strictEqual(p.data.counts.toShip, sorted.filter((o) => o.state === "toShip").length);
    assert.strictEqual(p.data.counts.refund, sorted.filter((o) => !!o.refundDue).length);
    assert.deepStrictEqual(p.data.recent.map((o) => o._id), sorted.slice(0, 3).map((o) => o._id), "最近订单按下单时间倒序取三笔");
    assert.strictEqual(p.data.recent[0].noShort, sorted[0].no.slice(-6));
    // 经营数字：成交 = 付过款、不是待退款的单。tC 付过款、状态是 toShip，只因为要退款才算不进——refundDue 这一条靠它才算测到
    const deals = orders.filter((o) => DEALS.includes(o.state) && !o.refundDue);
    assert.ok(deals.length >= 3, "到这一组时至少有几笔付过款的单");
    assert.ok(deals.some((o) => o._id === "local-tA") && deals.some((o) => o._id === "local-tB"), "付过款的单都算累计成交，哪怕是上个月付款的");
    assert.ok(!deals.some((o) => o._id === "local-tC"), "待退款的那单不算成交");
    const fen = deals.reduce((s, o) => s + o.amountFen, 0);
    const fmt = require(path.join(MP, "utils", "format.js"));
    const now = new Date();
    // 本月成交按付款日归期
    const thisMonth = deals.filter((o) => {
      const t = new Date(o.paidAt || o.placedAt);
      return t.getFullYear() === now.getFullYear() && t.getMonth() === now.getMonth();
    });
    const trade = p.data.trade;
    assert.strictEqual(trade.ordersCount, deals.length);
    assert.strictEqual(trade.revenueText, fmt.yuan(fen), "累计成交额：分加完再转元");
    assert.strictEqual(trade.avgText, fmt.yuan(Math.floor(fen / deals.length)), "客单价：整分除法后再转元");
    assert.strictEqual(trade.monthCount, thisMonth.length, "本月成交按付款日算：上个月付款的 tB 不算");
    assert.strictEqual(trade.monthRevenueText, fmt.yuan(thisMonth.reduce((s, o) => s + o.amountFen, 0)));
    assert.strictEqual(trade.days.length, 14, "柱状图 14 天");
    assert.strictEqual(trade.days[13], deals.length - 2, "除了 tA、tB，其余成交都是今天付的，落在今天这一根");
    assert.strictEqual(trade.days[10], 1, "tA 三天前付款，记在付款那天，不是 20 天前下单那天");
    assert.strictEqual(trade.days.reduce((s, n) => s + n, 0), deals.length - 1, "tB 40 天前付款，不在最近 14 天里");
    assert.strictEqual(trade.daysTotal, deals.length - 1);
    assert.strictEqual(trade.bars.length, 14);
    assert.ok(trade.bars[10].h > 0 && trade.bars[13].h > 0, "有成交的两天柱子都看得见");
    assert.strictEqual(trade.bars[13].today, true);
    assert.strictEqual(trade.bars[13].h, 96, "今天是最大值，柱子顶到容器高");
    assert.ok(trade.bars.filter((b, i) => i !== 10 && i !== 13).every((b) => b.h === 0), "其余 12 天没有成交，柱高为 0");

    // 一笔成交都没有的新商家：客单价是「—」，柱子全空
    const realCall = api.call;
    api.call = (name, data) => (name === "listOrders" ? Promise.resolve({ orders: [] }) : realCall(name, data));
    const fresh = load("pages/work/home/home.js");
    fresh.onShow();
    await until(() => fresh.data.loaded);
    api.call = realCall;
    assert.deepStrictEqual([fresh.data.trade.avgText, fresh.data.trade.revenueText, fresh.data.trade.ordersCount, fresh.data.trade.daysTotal], ["—", "0", 0, 0], "没有成交：客单价显示「—」");
    assert.ok(fresh.data.trade.bars.every((b) => b.h === 0), "没有成交：柱子全空");

    p.goTodo(ev({ state: "toShip" }));
    assert.strictEqual(lastCall("redirectTo").arg.url, "/pages/work/orders/orders?state=toShip", "待办卡片落到订单页的对应页签");
    p.viewOrder(ev({ id: "local-tA" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/order/order?id=local-tA", "最近订单的一行进这笔的订单详情");
    p.goOrders();
    assert.strictEqual(lastCall("redirectTo").arg.url, "/pages/work/orders/orders");
    // 作品概况四个数字格：各进作品页的对应筛选，根页之间用 redirectTo，栈不增长
    p.goPieces(ev({ filter: "sale" }));
    assert.strictEqual(lastCall("redirectTo").arg.url, "/pages/work/pieces/pieces?filter=sale", "在售 → 在售筛选");
    p.goPieces(ev({ filter: "pendingClaim" }));
    assert.strictEqual(lastCall("redirectTo").arg.url, "/pages/work/pieces/pieces?filter=pendingClaim", "待确认认领 → 认领中筛选");
    p.goPieces(ev({ filter: "claimed" }));
    assert.strictEqual(lastCall("redirectTo").arg.url, "/pages/work/pieces/pieces?filter=claimed", "已入藏 → 已入藏筛选");
    p.goPieces(ev({ filter: "all" }));
    assert.strictEqual(lastCall("redirectTo").arg.url, "/pages/work/pieces/pieces?filter=all", "全部作品 → 全部筛选");
    // 新建档案：数字格下面的整宽主按钮，还是 goNew
    p.goNew();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/new/new");
    // 入口去重：目录管理只在「更多」，工作台不再有这三行和它们的处理函数
    assert.deepStrictEqual([typeof p.goProducts, typeof p.goFamilies, typeof p.goMaterials], ["undefined", "undefined", "undefined"], "工作台不再有器型 / 系列 / 材质管理的入口");
    const homeTpl = wxmlText("pages/work/home/home.wxml");
    // 新建档案：数字格下面的整宽主按钮，跟着 loaded 显示（加载失败时只留「重试」一颗主按钮）
    assert.ok(/<view wx:if="\{\{loaded\}\}" class="wx-home-new">\s*<button class="wx-btn wx-btn-primary wx-btn-block"[^>]*bindtap="goNew">＋ 新建档案<\/button>/.test(homeTpl), "新建档案是整宽主按钮，文案「＋ 新建档案」");
    assert.ok(!/器型管理|系列管理|材质管理/.test(homeTpl), "模板里也没有目录管理的三行");
    // 格子 → 筛选的映射只存在模板里（上面的用例是直接调处理函数，盯不住它）：把四个数字格切开，每格同时查筛选值和文案。
    // 经营那组数字格没有 hover-class，待处理那组绑的是 goTodo，都不会被这个切分捞到
    const cells = homeTpl.split('class="wx-stat" hover-class="wx-press" bindtap="goPieces"').slice(1);
    assert.strictEqual(cells.length, 4, "四个数字格都绑 goPieces");
    [["sale", "在售"], ["pendingClaim", "待确认认领"], ["claimed", "已入藏"], ["all", "全部作品"]].forEach(([filter, text], i) => {
      // 每格从 bindtap 后面开始，到 caption 那行的闭合标签为止
      const end = cells[i].indexOf("</view>", cells[i].indexOf("wx-caption")) + "</view>".length;
      const cell = cells[i].slice(0, end);
      assert.ok(cell.includes(`data-filter="${filter}"`) && cell.includes(`<view class="wx-caption">${text}</view>`), `数字格「${text}」→ filter=${filter}`);
    });
    config.SELL_IN_APP = sellWas;
    delete require.cache[require.resolve(path.join(MP, "utils", "page.js"))];
    // 开关关着（仓库现在的展示模式）：再进一次，不取订单，没有待办、最近订单和经营数字
    if (!sellWas) {
      const off = load("pages/work/home/home.js");
      off.onShow();
      await until(() => off.data.loaded);
      assert.deepStrictEqual([off.data.sellInApp, off.data.recent, off.data.trade], [false, [], null], "展示模式没有订单，也就没有最近订单和经营数字");
    }
  });

  await test("商家 · 新建档案：保存后「返回」回到底下的根页，不再压一层", async () => {
    const p = load("pages/work/new/new.js");
    const savedPages = global.getCurrentPages;
    global.getCurrentPages = () => [{ route: "pages/profile/profile" }, { route: "pages/work/pieces/pieces" }, { route: "pages/work/new/new" }];
    p.goList();
    assert.ok(lastCall("navigateBack"), "底下是商家根页时直接返回，由它的 onShow 重拉列表");
    global.getCurrentPages = () => [];
    p.goList();
    assert.strictEqual(lastCall("redirectTo").arg.url, "/pages/work/pieces/pieces", "没有上一页（深链进来）才 redirectTo 到作品页");
    global.getCurrentPages = savedPages;
  });

  await test("商家底栏：nav.workTab 只认四个根页的 key", async () => {
    const go = require(path.join(MP, "utils", "nav.js"));
    const before = calls.length;
    go.workTab("home");
    assert.strictEqual(lastCall("redirectTo").arg.url, "/pages/work/home/home");
    go.workTab("more");
    assert.strictEqual(lastCall("redirectTo").arg.url, "/pages/work/more/more");
    go.workTab("new");
    assert.strictEqual(calls.length, before + 2, "不是根页的 key 不跳转");
  });

  await test("商家 · 更多：目录管理的入口（带可见的「管理」「设置」小节标题），界面风格，切回买家", async () => {
    const p = load("pages/work/more/more.js");
    // 两组入口各有一个看得见的小节标题（之前只有 aria-label）
    const moreTpl = wxmlText("pages/work/more/more.wxml");
    assert.deepStrictEqual(moreTpl.match(/<view class="wx-label">[^<]+<\/view>/g), ['<view class="wx-label">管理</view>', '<view class="wx-label">设置</view>'], "「管理」「设置」两个小节标题");
    p.goFamilies();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/families/families");
    p.goProducts();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/products/products");
    p.goMaterials();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/materials/materials");
    p.goBanners();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/banners/banners");
    p.pickTheme();
    lastCall("showActionSheet").arg.success({ tapIndex: 1 });
    assert.strictEqual(p.data.theme, "dark");
    store["wuxiang.theme"] = "light";
    p.leave();
    assert.strictEqual(lastCall("switchTab").arg.url, "/pages/home/home", "切回买家模式回到首页标签页");
  });

  await test("商家 · 系列管理：添加、改名、上下移、删除空系列；有器型的删不掉", async () => {
    const p = load("pages/work/families/families.js");
    p.onShow();
    await until(() => p.data.loaded);
    assert.deepStrictEqual(p.data.list.map((f) => [f.name, f.productCount]), [["红木×文玩", 3], ["红木×热植", 1]]);
    await p.add();
    assert.strictEqual(lastCall("showToast").arg.title, "请填写系列名称");
    p.onName(ev({}, { value: "红木×茶事" }));
    await p.add();
    assert.deepStrictEqual(p.data.list.map((f) => f.name), ["红木×文玩", "红木×热植", "红木×茶事"], "新加的排在最后");
    assert.strictEqual(p.data.name, "", "添加后输入框清空");
    const tea = p.data.list[2]._id;

    // 改名：在弹出来的框里改
    modalAnswer.content = "红木×茶器";
    p.rename(ev({ id: tea }));
    await until(() => p.data.list[2].name === "红木×茶器");
    delete modalAnswer.content;
    // 下移第一个、上移最后一个
    await p.move(ev({ id: "f-wenwan", step: 1 }));
    assert.deepStrictEqual(p.data.list.map((f) => f.name), ["红木×热植", "红木×文玩", "红木×茶器"]);
    await p.move(ev({ id: tea, step: -1 }));
    assert.deepStrictEqual(p.data.list.map((f) => f.name), ["红木×热植", "红木×茶器", "红木×文玩"]);
    // 买家的系列页跟着这个顺序
    const shop = load("pages/shop/shop.js");
    shop.onShow();
    await until(() => !shop.data.loading);
    assert.deepStrictEqual(shop.data.families.map((f) => f.name), ["红木×热植", "红木×茶器", "红木×文玩"]);

    // 有器型的删不掉；空的可以删
    p.remove(ev({ id: "f-wenwan" }));
    await until(() => (lastCall("showToast").arg.title || "").includes("先把器型移到别的系列"));
    p.remove(ev({ id: tea }));
    await until(() => p.data.list.length === 2);
    assert.deepStrictEqual(p.data.list.map((f) => f.name), ["红木×热植", "红木×文玩"]);
    // 恢复原来的顺序
    await p.move(ev({ id: "f-wenwan", step: -1 }));
    assert.deepStrictEqual(p.data.list.map((f) => f.name), ["红木×文玩", "红木×热植"]);
  });

  await test("商家 · 材质管理：添加、改名改码、删除没被用到的；在用的和可定制的删不掉", async () => {
    const p = load("pages/work/materials/materials.js");
    p.onShow();
    await until(() => p.data.loaded);
    assert.deepStrictEqual(p.data.list.map((m) => [m.name, m.code]), [["大红酸枝", "DHS"], ["微凹黄檀", "WAH"], ["交趾黄檀", "JZH"]]);
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "请填写材质名称");
    p.onField(ev({ key: "name" }, { value: "绿檀" }));
    p.onCode(ev({}, { value: "lt" }));
    assert.strictEqual(p.data.form.code, "LT", "材质码存成大写");
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "已添加");
    assert.deepStrictEqual(p.data.list.map((m) => m.name), ["大红酸枝", "微凹黄檀", "交趾黄檀", "绿檀"]);
    assert.strictEqual(p.data.form.name, "", "添加后表单清空");
    // 重名会被拦下
    p.onField(ev({ key: "name" }, { value: "大红酸枝" }));
    p.onCode(ev({}, { value: "LT2" }));
    await p.save();
    assert.ok(lastCall("showToast").arg.title.includes("已经有这个材质"), lastCall("showToast").arg.title);
    p.cancelEdit();
    assert.deepStrictEqual(p.data.form, { id: "", name: "", code: "" });

    // 改：点一行的「改」，表单带出来；保存后作品上的材质名称跟着改
    const jzh = p.data.list.find((m) => m.code === "JZH");
    p.edit(ev({ id: jzh._id }));
    assert.strictEqual(p.data.form.id, jzh._id);
    p.onField(ev({ key: "name" }, { value: "交趾黄檀（老料）" }));
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "已保存");
    assert.strictEqual(pieceOf("0003").material, "交趾黄檀（老料）");
    assert.strictEqual(pieceOf("0009").material, "交趾黄檀（老料）", "新建档案时选了这个材质的那件也跟着改");
    // 在用的删不掉
    p.remove(ev({ id: jzh._id }));
    await until(() => (lastCall("showToast").arg.title || "").includes("还有作品用着这个材质"));
    // 没被用到的可以删
    const lt = p.data.list.find((m) => m.code === "LT");
    p.remove(ev({ id: lt._id }));
    await until(() => p.data.list.length === 3);
    assert.deepStrictEqual(p.data.list.map((m) => m.name), ["大红酸枝", "微凹黄檀", "交趾黄檀（老料）"]);
  });

  await test("商家 · 轮播图管理：列表带跳转目标和开关；新建要传图，选了跳转就得选目标；上移下移、行上开关、编辑、删除；首页跟着变", async () => {
    const p = load("pages/work/banners/banners.js");
    p.onShow();
    await until(() => p.data.loaded);
    assert.deepStrictEqual(
      p.data.list.map((b) => [b.title, b.linkType, b.linkName, b.enabled]),
      [["龟背竹杯垫", "series", "龟背竹杯垫", true], ["双色 · No. 0007", "piece", "龟背竹杯垫 · 双色", true], ["茶则 · 一叶", "piece", "茶则 · 一叶", true]],
    );
    assert.ok(p.data.series.length >= 4 && p.data.pieces.length >= 6, "器型和作品的清单读进来了，给 picker 用");
    assert.deepStrictEqual(p.data.targets, [], "一开始是不跳转，没有可选的目标");

    // 没传图不能保存
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "请上传图片");
    // 选图：先压到质量 80 再传
    global.wx.chooseMedia = () => Promise.resolve({ tempFiles: [{ tempFilePath: "wxfile://banner.jpg" }] });
    let compressed = "";
    global.wx.compressImage = ({ src, quality, success }) => {
      compressed = `${src}@${quality}`;
      success({ tempFilePath: "wxfile://banner-small.jpg" });
    };
    await p.pickImage();
    delete global.wx.chooseMedia;
    delete global.wx.compressImage;
    assert.deepStrictEqual([compressed, p.data.form.image, p.data.uploading], ["wxfile://banner.jpg@80", "wxfile://banner-small.jpg", false]);

    p.onField(ev({ key: "title" }, { value: "流金新到" }));
    p.onField(ev({ key: "subtitle" }, { value: "金纹沿着叶缘流了一圈" }));
    // 选了「作品」就得选一件：清单是全部作品，按编号
    p.pickLinkType(ev({ key: "piece" }));
    assert.strictEqual(p.data.form.linkType, "piece");
    assert.deepStrictEqual([p.data.targets.length, p.data.targetNames[0]], [p.data.pieces.length, `No. ${p.data.pieces[0].no} · ${p.data.pieces[0].name}`]);
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "请选择跳转到的作品");
    p.onTarget(ev({}, { value: 2 }));
    const picked = p.data.pieces[2];
    assert.deepStrictEqual([p.data.form.linkId, p.data.targetLabel], [picked._id, `No. ${picked.no} · ${picked.name}`]);
    // 换了跳转类型：原来选的目标不再对，清掉重选；器型和作品各用各的清单
    p.pickLinkType(ev({ key: "series" }));
    assert.strictEqual(p.data.form.linkId, "");
    assert.deepStrictEqual(p.data.targetNames, p.data.series.map((s) => s.name));
    p.pickLinkType(ev({ key: "piece" }));
    p.onTarget(ev({}, { value: 2 }));
    p.toggleEnabled();
    assert.strictEqual(p.data.form.enabled, false);
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "已添加");
    assert.strictEqual(p.data.list.length, 4, "新加的排在最后");
    assert.strictEqual(p.data.form.image, "", "保存后表单清空");
    const added = p.data.list[3];
    assert.deepStrictEqual([added.title, added.linkType, added.linkId, added.linkName, added.enabled, added.image], ["流金新到", "piece", picked._id, picked.name, false, "wxfile://banner-small.jpg"]);
    assert.strictEqual(p.data.form.enabled, true, "表单清空后开关回到开");

    // 上移两次到第二：首页上启用的也按这个顺序
    await p.move(ev({ id: added._id, step: -1 }));
    await p.move(ev({ id: added._id, step: -1 }));
    assert.deepStrictEqual(p.data.list.map((b) => b.title), ["龟背竹杯垫", "流金新到", "双色 · No. 0007", "茶则 · 一叶"]);
    assert.deepStrictEqual(
      ["b1", "b2", "b3", added._id].map((id) => state().banners.find((b) => b._id === id).sort),
      [1, 3, 4, 2],
    );
    // 行上的开关：本地先翻，保存以后以后端为准
    await p.toggleRow(ev({ id: added._id }));
    assert.strictEqual(p.data.list.find((b) => b._id === added._id).enabled, true);
    assert.strictEqual(state().banners.find((b) => b._id === added._id).enabled, true);

    // 编辑：点「改」把这一张填进表单，目标跟着带出来；改标题保存
    p.edit(ev({ id: "b1" }));
    assert.deepStrictEqual([p.data.form.id, p.data.form.image, p.data.form.title, p.data.form.linkType, p.data.form.linkId, p.data.targetLabel], ["b1", "/images/leaf-duo.jpg", "龟背竹杯垫", "series", "s-guibeizhu", "龟背竹杯垫"]);
    p.onField(ev({ key: "title" }, { value: "龟背竹杯垫 · 新配色" }));
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "已保存");
    assert.strictEqual(state().banners.find((b) => b._id === "b1").title, "龟背竹杯垫 · 新配色");
    assert.strictEqual(p.data.form.id, "", "保存后表单清空");
    // 点了「改」再点「取消」
    p.edit(ev({ id: "b2" }));
    p.cancelEdit();
    assert.strictEqual(p.data.form.id, "");
    // 表单里正开着的那一张，行上的开关也带动表单
    p.edit(ev({ id: "b3" }));
    await p.toggleRow(ev({ id: "b3" }));
    assert.strictEqual(p.data.form.enabled, false);
    await p.toggleRow(ev({ id: "b3" }));
    assert.strictEqual(p.data.form.enabled, true);

    // 首页：只显示启用的，按排好的顺序
    const home = load("pages/home/home.js");
    home.onShow();
    await until(() => !home.data.loading);
    assert.deepStrictEqual(home.data.banners.map((b) => [b._id, b.title]), [["b1", "龟背竹杯垫 · 新配色"], [added._id, "流金新到"], ["b2", "双色 · No. 0007"], ["b3", "茶则 · 一叶"]]);

    // 删除：表单里正开着它的话也一起清掉
    p.edit(ev({ id: added._id }));
    p.remove(ev({ id: added._id }));
    await until(() => p.data.list.length === 3);
    assert.strictEqual(lastCall("showToast").arg.title, "已删除");
    assert.strictEqual(p.data.form.id, "");
    assert.ok(!state().banners.some((b) => b._id === added._id));
  });

  await test("商家 · 器型管理 → 器型编辑：新建、改所属系列和品类码、可定制的材质；下面有作品的删不掉", async () => {
    const list = load("pages/work/products/products.js");
    list.onShow();
    await until(() => list.data.loaded);
    assert.deepStrictEqual(list.data.list.map((s) => [s.name, s.familyName, s.code]), [["龟背竹杯垫", "红木×热植", "BJ"], ["茶则", "红木×文玩", "CZ"], ["镇纸", "红木×文玩", "ZZ"], ["香插", "红木×文玩", "XC"]]);
    list.add();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/product/product");
    list.open(ev({ id: "s-chaze" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/product/product?id=s-chaze");

    // 新建：默认归到第一个系列；名称必填
    const p = load("pages/work/product/product.js");
    p.onLoad({});
    p.onShow();
    await until(() => p.data.loaded);
    assert.strictEqual(p.data.familyId, "f-wenwan");
    // 来历：平时是一段文字，点一下才换成输入框，编辑完再换回去
    assert.strictEqual(p.data.editingStory, false, "页面上一开始不放多行输入框");
    p.editStory();
    p.onField(ev({ key: "story" }, { value: "从一片叶子开始。" }));
    p.onAreaBlur();
    assert.deepStrictEqual([p.data.editingStory, p.data.form.story], [false, "从一片叶子开始。"]);
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "请填写器型名称");
    p.onField(ev({ key: "name" }, { value: "杯托" }));
    p.onCode(ev({}, { value: "bt" }));
    p.onField(ev({ key: "intro" }, { value: "托住杯子" }));
    p.toggleListed();
    p.toggleCustom();
    assert.ok(p.data.materials.length >= 3, "开了可定制才出现材质清单");
    p.toggleMaterial(ev({ id: "m-wah" }));
    p.onFamily(ev({}, { value: 1 }));
    await p.save();
    await until(() => lastCall("navigateBack"));
    const made = state().series.find((s) => s.name === "杯托");
    assert.deepStrictEqual([made.code, made.familyId, made.listed, made.custom, made.customMaterialIds], ["BT", "f-rezhi", false, true, ["m-wah"]], "品类码存成大写，可定制的材质记下来");

    // 再进这个器型：填过的都在；品类码不对会被拦下
    const e = load("pages/work/product/product.js");
    e.onLoad({ id: made._id });
    e.onShow();
    await until(() => e.data.loaded);
    assert.deepStrictEqual(
      [e.data.form.name, e.data.code, e.data.familyId, e.data.listed, e.data.custom, e.data.materials.filter((m) => m.on).map((m) => m.name)],
      ["杯托", "BT", "f-rezhi", false, true, ["微凹黄檀"]]
    );
    e.onCode(ev({}, { value: "TOOLONG" }));
    await e.save();
    assert.strictEqual(lastCall("showToast").arg.title, "品类码是 1 到 4 位字母或数字");
    // 改成在系列页显示：买家的系列页上看得到它和它能做的材质
    e.onCode(ev({}, { value: "bt" }));
    e.toggleListed();
    await e.save();
    const shop = load("pages/shop/shop.js");
    shop.onShow();
    await until(() => !shop.data.loading);
    const shown = shop.data.series.find((s) => s._id === made._id);
    assert.deepStrictEqual([shown.name, shown.familyName, shown.customMaterials], ["杯托", "红木×热植", ["微凹黄檀"]]);
    // 关掉「可以定制」再保存：之前勾过的材质不再跟着这个器型
    e.toggleCustom();
    await e.save();
    await until(() => state().series.find((s) => s._id === made._id).custom === false);
    assert.deepStrictEqual(state().series.find((s) => s._id === made._id).customMaterialIds, []);

    // 删除：下面有作品的删不掉，空的可以
    const busy = load("pages/work/product/product.js");
    busy.onLoad({ id: "s-chaze" });
    busy.onShow();
    await until(() => busy.data.loaded);
    busy.remove();
    await until(() => (lastCall("showToast").arg.title || "").includes("还有作品"));
    e.remove();
    await until(() => !state().series.some((s) => s._id === made._id));
    assert.strictEqual(lastCall("showToast").arg.title, "已删除");
  });

  await test("订单：自己取消的和超时关闭的，页头的说法不一样", async () => {
    // 演示数据里有一单是超时关闭的
    const timedOut = load("pages/order/order.js");
    timedOut.onLoad({ id: "local-o2" });
    timedOut.onShow();
    await until(() => timedOut.data.order);
    assert.strictEqual(timedOut.data.head.title, "订单已关闭");
    assert.ok(timedOut.data.head.text.includes("超时未付款"), timedOut.data.head.text);
    // 自己取消的：还没到期就关了
    const onSale = state().pieces.find((x) => !x.owner && !x.orderId && x.onSale && x.priceFen > 0);
    const { order } = await api.call("createOrder", { pieceId: onSale._id, addressId: state().addresses[0]._id });
    await api.call("cancelOrder", { orderId: order._id });
    const mine = load("pages/order/order.js");
    mine.onLoad({ id: order._id });
    mine.onShow();
    await until(() => mine.data.order);
    assert.deepStrictEqual(mine.data.head, { title: "订单已取消", text: "你取消了这笔订单，作品已回到展厅。" });
  });

  await test("作品详情 · 认领此件：确认半屏、署名存成昵称、认领后进展馆「认领中」；再打开是「你已认领」", async () => {
    const target = state().pieces.find((x) => x.status === undefined && !x.owner && !x.claimer && !x.orderId && !x.soldAt && x.onSale && x.priceFen > 0) || state().pieces.find((x) => !x.owner && !x.claimer && !x.orderId && !x.soldAt && x.onSale && x.priceFen > 0);
    const p = load("pages/detail/detail.js");
    p.onLoad({ id: target._id });
    p.onShow();
    await until(() => p.data.piece);
    assert.strictEqual(p.data.piece.status, "sale");
    assert.strictEqual(p.data.note, "每件只有一个。认领后为您保留，商家会与您联系完成购买。");
    p.openClaim();
    assert.deepStrictEqual([p.data.sheetVisible, p.data.leaving, p.data.claimName], [true, false, ""]);
    p.onClaimName(ev({}, { value: "阿相" }));
    assert.strictEqual(p.data.claimName, "阿相");
    const before = calls.length;
    await p.confirmClaim();
    await until(() => calls.slice(before).some((c) => c.name === "redirectTo"), 4000);
    assert.strictEqual(lastCall("redirectTo").arg.url, `/pages/claimed/claimed?id=${target._id}&via=claim`);
    assert.deepStrictEqual([pieceOf(target.no).claimer, pieceOf(target.no).claimAt > 0], ["local-user", true]);
    assert.strictEqual(state().user.nickName, "阿相", "署名存成昵称");
    // 再打开这件：已认领、我是认领人，底栏是「你已认领 · 待商家确认」
    const again = load("pages/detail/detail.js");
    again.onLoad({ id: target._id });
    again.onShow();
    await until(() => again.data.piece);
    assert.deepStrictEqual([again.data.piece.status, again.data.piece.myClaim], ["pendingClaim", true]);
    assert.strictEqual(again.data.note, "这件作品已为您保留。商家确认后，它会入藏到你的展馆。");
    // 展馆顶部有「认领中」：认领人本人看到的卡片标签是「待商家确认」（外人看到的是「已认领」）；确认之前不算正式藏品
    const g = load("pages/pavilion/pavilion.js");
    g.onShow();
    await until(() => g.data.claiming.length === 1);
    assert.deepStrictEqual([g.data.claiming[0].no, g.data.claiming[0].tail], [target.no, "待商家确认"]);
    assert.strictEqual(g.data.ownerName, "阿相", "展馆标题用昵称：「阿相 的展馆」");
    assert.ok(!g.data.pieces.some((x) => x.no === target.no));
    // 认领成功页：via=claim 是「已为您保留」
    const ok = load("pages/claimed/claimed.js");
    ok.onLoad({ id: target._id, via: "claim" });
    ok.onShow();
    await until(() => ok.data.piece);
    assert.strictEqual(ok.data.via, "claim");
  });

  await test("作品详情 · 认领被拦：标记已售 / 下架后确认认领，半屏收起、页面跟着变", async () => {
    // 前面的用例把种子里在售的都用完了，新建一件在售的，三段共用（每段测完都还原）
    const { piece: made } = await api.call("createPiece", {
      name: "认领被拦", seriesId: "s-chaze", materialId: "m-dhs", highlight: "测试用",
      images: ["/images/tea-scoop.jpg"], onSale: true, priceFen: 9900,
    });
    const target = state().pieces.find((x) => x._id === made._id);
    assert.deepStrictEqual([mock.statusOf(target), target.onSale, target.priceFen], ["sale", true, 9900]);

    // 页面开着的时候商家标记了已售：确认认领报 SOLD，半屏收起，页面变成「已售出」（没有价格和认领按钮）
    const p = load("pages/detail/detail.js");
    p.onLoad({ id: made._id });
    p.onShow();
    await until(() => p.data.piece);
    assert.strictEqual(p.data.piece.status, "sale");
    await api.call("claimAdmin", { action: "markSold", id: made._id });
    p.openClaim();
    assert.strictEqual(p.data.sheetVisible, true);
    const before = calls.length;
    await p.confirmClaim();
    await until(() => !p.data.sheetVisible);
    await until(() => p.data.piece && p.data.piece.status === "sold");
    assert.deepStrictEqual([p.data.leaving, p.data.claiming, p.data.notFound], [false, false, false]);
    assert.strictEqual(p.data.note, "这件作品已经售出。");
    assert.strictEqual(lastCall("showToast").arg.title, "这件作品已售出");
    assert.ok(!calls.slice(before).some((c) => c.name === "redirectTo"), "认领没成功，不跳认领成功页");
    await api.call("claimAdmin", { action: "unmarkSold", id: made._id });

    // 页面开着的时候作品被下架：确认认领报 NOT_FOUND，半屏收起，页面切成「没有找到」
    const q = load("pages/detail/detail.js");
    q.onLoad({ id: made._id });
    q.onShow();
    await until(() => q.data.piece);
    assert.strictEqual(q.data.piece.status, "sale");
    await api.call("updatePiece", { id: made._id, patch: { onSale: false } });
    q.openClaim();
    await q.confirmClaim();
    await until(() => !q.data.sheetVisible);
    assert.deepStrictEqual([q.data.leaving, q.data.claiming], [false, false]);
    assert.deepStrictEqual([q.data.notFound, q.data.piece], [true, null]);
    assert.strictEqual(lastCall("showToast").arg.title, "没有找到这件作品");
    await api.call("updatePiece", { id: made._id, patch: { onSale: true } });

    // 下架发生在另一台设备上：本机读取的缓存没被清，还是这件在售时的样子。认领被拦后缓存也要清掉，
    // 不然再打开这件会先按旧缓存画成在售，请求失败又被 read 吞掉，页面一直停在售
    const r = load("pages/detail/detail.js");
    r.onLoad({ id: made._id });
    r.onShow();
    await until(() => r.data.piece);
    await mock.callMock("updatePiece", { id: made._id, patch: { onSale: false } }); // 绕开 api.call，缓存留着
    r.openClaim();
    await r.confirmClaim();
    await until(() => !r.data.sheetVisible);
    assert.deepStrictEqual([r.data.notFound, r.data.piece], [true, null]);
    const again = load("pages/detail/detail.js");
    again.onLoad({ id: made._id });
    again.onShow();
    await until(() => again.data.notFound);
    assert.strictEqual(again.data.piece, null, "没有先按旧缓存画成在售");
    await api.call("updatePiece", { id: made._id, patch: { onSale: true } });
  });

  await test("首页长按招牌可以重置演示数据", async () => {
    const p = load("pages/home/home.js");
    p.resetDemo();
    assert.strictEqual(lastCall("showModal").arg.title, "重置演示数据");
    await sleep(250);
    assert.strictEqual(pieceOf("0007").owner, "");
    assert.strictEqual(state().banners.find((b) => b._id === "b1").title, "龟背竹杯垫", "改过的轮播图也回到种子");
    assert.deepStrictEqual(Object.keys(state()).sort(), ["addresses", "banners", "families", "favorites", "materials", "orders", "pieces", "seq", "series", "user"]);
  });

  console.log(`\n${passed} 组通过${failed ? `，${failed} 组失败` : ""}`);
  process.exit(failed ? 1 : 0);
})();
