// 页面脚本测试：在 Node 里用内存版 wx / Page / App 把每个页面的逻辑跑一遍。
// 只测页面脚本和数据流，不渲染界面（渲染靠 tools/preview）。
// 用法：node tools/test-pages.js
const path = require("path");
const assert = require("assert");

const MP = path.join(__dirname, "..", "miniprogram");
const clone = (v) => JSON.parse(JSON.stringify(v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, screenHeight: 844, screenWidth: 390, statusBarHeight: 47, pixelRatio: 3, safeArea: { top: 47, bottom: 810, left: 0, right: 390, width: 390, height: 763 } }),
  getMenuButtonBoundingClientRect: () => ({ width: 87, height: 32, top: 51, bottom: 83, left: 296, right: 383 }),
  navigateTo: record("navigateTo"),
  redirectTo: record("redirectTo"),
  switchTab: record("switchTab"),
  reLaunch: record("reLaunch"),
  navigateBack: record("navigateBack"),
  showToast: record("showToast"),
  showActionSheet: record("showActionSheet"),
  scanCode: record("scanCode"),
  previewImage: record("previewImage"),
  setNavigationBarColor: record("setNavigationBarColor"),
  setBackgroundColor: record("setBackgroundColor"),
  requestPayment: record("requestPayment"),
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

const api = require(path.join(MP, "utils", "api.js"));
const mock = require(path.join(MP, "utils", "mock.js"));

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
    assert.strictEqual(p.data.trackLeft, 700);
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

  await test("商品：系列列表 → 系列页", async () => {
    const shop = load("pages/shop/shop.js");
    shop.onShow();
    await until(() => !shop.data.loading);
    assert.deepStrictEqual(shop.data.series.map((s) => s.name), ["龟背竹杯垫", "茶则", "镇纸", "香插"]);
    assert.strictEqual(shop.data.series[0].priceText, "¥148–168");
    shop.openSeries(ev({ id: "s-guibeizhu" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/series/series?id=s-guibeizhu");

    const s = load("pages/series/series.js");
    s.onLoad({ id: "s-guibeizhu" });
    s.onShow();
    await until(() => s.data.series);
    assert.strictEqual(s.data.series.name, "龟背竹杯垫");
    assert.deepStrictEqual(s.data.pieces.map((x) => x.status), ["sale", "sale", "claimed"]);
    assert.strictEqual(s.data.pieces[2].tail, "已入藏");
    s.openDetail(ev({}, { id: "local-0007" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/detail/detail?id=local-0007");
  });

  await test("作品详情：图片、收藏、同系列、系列入口", async () => {
    const p = load("pages/detail/detail.js");
    p.onLoad({ id: "local-0007" });
    p.onShow();
    await until(() => p.data.piece);
    assert.deepStrictEqual(p.data.piece.images.length, 3);
    assert.strictEqual(p.data.favorited, false);
    assert.deepStrictEqual(p.data.sameSeries.map((x) => x.no), ["0001", "0008"]);
    assert.strictEqual(p.data.specs[0].v, "龟背竹杯垫");
    p.setView(ev({ index: 2 }));
    assert.strictEqual(p.data.src, "/images/leaf-duo-daylight.jpg");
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

  await test("商品收藏页", async () => {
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
    assert.strictEqual(lastCall("navigateTo").arg.url, SELL_IN_APP ? "/pages/work/orders/orders" : "/pages/work/pieces/pieces", "站内交易关着时工作台直接进作品管理");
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
    assert.strictEqual(lastCall("redirectTo").arg.url, "/pages/claimed/claimed?id=local-0003&via=claim");
    assert.strictEqual(pieceOf("0003").owner, "local-user");
    const again = load("pages/claim/claim.js");
    again.onField(ev({ key: "no" }, { value: "0003" }));
    again.onField(ev({ key: "code" }, { value: "3303" }));
    await again.submit();
    assert.ok(again.data.formError.includes("已在你的展馆中"), again.data.formError);
  });

  await test("商家 · 作品管理：系列名和状态", async () => {
    const p = load("pages/work/pieces/pieces.js");
    p.onShow();
    await until(() => p.data.list.length === 6);
    const counts = Object.fromEntries(p.data.tabs.map((t) => [t.key, t.count]));
    assert.deepStrictEqual(counts, { all: 6, sale: 1, pendingClaim: 0, claimed: 4 });
    const row = p.data.list.find((x) => x.no === "0008");
    assert.strictEqual(row.seriesName, "龟背竹杯垫");
    assert.strictEqual(row.statusText, "在售");
    assert.strictEqual(row.priceText, "¥148");
    assert.strictEqual(p.data.list.find((x) => x.no === "0007").priceText, "", "已入藏的不写「线下售出」");
    p.edit(ev({ id: "local-0001" }));
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/new/new?id=local-0001");
  });

  await test("商家 · 新建档案：选系列、图片、保存", async () => {
    const p = load("pages/work/new/new.js");
    p.onShow();
    await until(() => p.data.series.length === 4);
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "请选择系列");
    p.onSeries(ev({}, { value: 1 }));
    assert.deepStrictEqual([p.data.seriesId, p.data.seriesLabel, p.data.seriesIndex], ["s-chaze", "茶则", 1]);
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "请至少上传一张作品图");
    global.wx.chooseMedia = () => Promise.resolve({ tempFiles: [{ tempFilePath: "wxfile://a.jpg" }, { tempFilePath: "wxfile://b.jpg" }] });
    await p.addImage();
    delete global.wx.chooseMedia;
    assert.deepStrictEqual(p.data.images, ["wxfile://a.jpg", "wxfile://b.jpg"]);
    p.removeImage(ev({ index: 1 }));
    assert.deepStrictEqual(p.data.images, ["wxfile://a.jpg"]);
    p.onField(ev({ key: "name" }, { value: "茶针 · 一寸" }));
    p.onField(ev({ key: "material" }, { value: "微凹黄檀" }));
    p.onField(ev({ key: "highlight" }, { value: "细" }));
    p.onField(ev({ key: "price" }, { value: "" }));
    await p.save();
    assert.strictEqual(lastCall("showToast").arg.title, "上架出售的作品请填写价格");
    p.onField(ev({ key: "price" }, { value: "88" }));
    await p.save();
    await until(() => p.data.saved);
    assert.deepStrictEqual([p.data.saved.no, p.data.saved.seriesName, p.data.saved.statusText], ["0009", "茶则", "在售"]);
    p.again();
    assert.strictEqual(p.data.images.length, 0);
    assert.strictEqual(p.data.seriesId, "s-chaze");

    // 编辑：系列和图片带出来
    const e = load("pages/work/new/new.js");
    e.onLoad({ id: "local-0003" });
    e.onShow();
    await until(() => e.data.series.length === 4 && e.data.id === "local-0003");
    e.syncSeriesLabel();
    assert.deepStrictEqual([e.data.seriesId, e.data.seriesLabel, e.data.seriesIndex], ["s-zhenzhi", "镇纸", 2]);
    assert.strictEqual(e.data.images.length, 2);
    assert.strictEqual(e.data.canRevoke, true);
  });

  await test("商家 · 新建档案：AI 写简介按前 3 张图填进亮点和物语；两栏里有字时先问一下", async () => {
    const p = load("pages/work/new/new.js");
    p.onShow();
    await until(() => p.data.series.length === 4);
    p.onSeries(ev({}, { value: 1 }));
    await p.writeIntro();
    assert.strictEqual(lastCall("showToast").arg.title, "请先添加作品图", "没有图时点不了");
    assert.strictEqual(p.data.aiBusy, false);

    global.wx.chooseMedia = () =>
      Promise.resolve({ tempFiles: [{ tempFilePath: "wxfile://a.jpg" }, { tempFilePath: "wxfile://b.jpg" }, { tempFilePath: "wxfile://c.jpg" }, { tempFilePath: "wxfile://d.jpg" }] });
    await p.addImage();
    delete global.wx.chooseMedia;
    p.onField(ev({ key: "name" }, { value: "茶针 · 一寸" }));
    p.onField(ev({ key: "material" }, { value: "微凹黄檀" }));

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
      ["演示草稿：微凹黄檀，顺着纹理下刀", "这是本地演示里 AI 写的物语：茶针 · 一寸以微凹黄檀为料，看了 3 张作品图。连上豆包之后，这里会是按图片写的草稿。"],
      "按填了的木种和名称写，图只带前 3 张"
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
    p.onField(ev({ key: "material" }, { value: "大红酸枝" }));
    await p.writeIntro();
    assert.strictEqual(p.data.form.highlight, "演示草稿：大红酸枝，顺着纹理下刀");

    // 云函数报错（比如还没配密钥）：把原因告诉商家，按钮恢复
    const realCall = api.call;
    api.call = async () => {
      throw Object.assign(new Error("AI 写简介还没有配置"), { code: "AI_OFF" });
    };
    const q = load("pages/work/new/new.js");
    q.setData({ images: ["wxfile://a.jpg"] });
    await q.writeIntro();
    api.call = realCall;
    assert.strictEqual(lastCall("showToast").arg.title, "AI 写简介还没有配置");
    assert.strictEqual(q.data.aiBusy, false, "失败后按钮恢复");
    assert.strictEqual(q.data.form.highlight, "", "失败时不往表单里写东西");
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
    // 待退款页签：列出的是那笔已收款、作品没锁上的订单，点开告诉商家去哪退
    p.setFilter(ev({ key: "refund" }));
    assert.deepStrictEqual(p.data.list.map((o) => o._id), ["local-o3"]);
    p.view(ev({ id: "local-o3" }));
    const modal = lastCall("showModal").arg;
    assert.ok(modal.content.includes("商户平台"), modal.content);
    assert.ok(!modal.content.includes("13800002061"), "退款不需要收货信息");
    p.goPieces();
    assert.strictEqual(lastCall("navigateTo").arg.url, "/pages/work/pieces/pieces");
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

  await test("首页长按招牌可以重置演示数据", async () => {
    const p = load("pages/home/home.js");
    p.resetDemo();
    assert.strictEqual(lastCall("showModal").arg.title, "重置演示数据");
    await sleep(250);
    assert.strictEqual(pieceOf("0007").owner, "");
    assert.deepStrictEqual(Object.keys(state()).sort(), ["addresses", "favorites", "orders", "pieces", "seq", "user"]);
  });

  console.log(`\n${passed} 组通过${failed ? `，${failed} 组失败` : ""}`);
  process.exit(failed ? 1 : 0);
})();
