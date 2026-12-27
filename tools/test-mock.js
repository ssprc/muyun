// 本地演示后端（utils/mock.js）的业务逻辑测试：在 Node 里用一个内存版 wx 跑完整条交易流程。
// 用法：node tools/test-mock.js
const path = require("path");
const assert = require("assert");

const store = {};
global.wx = {
  getStorageSync: (k) => (k in store ? JSON.parse(JSON.stringify(store[k])) : ""),
  setStorageSync: (k, v) => {
    store[k] = JSON.parse(JSON.stringify(v));
  },
  removeStorageSync: (k) => {
    delete store[k];
  },
};

const realNow = Date.now;
let offset = 0;
Date.now = () => realNow() + offset;

const mock = require(path.join(__dirname, "..", "miniprogram", "utils", "mock.js"));
const call = mock.callMock;
const ADDR = { name: "林晚舟", phone: "13800002061", region: ["浙江省", "杭州市", "西湖区"], detail: "满觉陇路 12 号" };
const piece = (no) => JSON.parse(JSON.stringify(store[mock.KEY].pieces.find((p) => p.no === no)));
const order = (id) => JSON.parse(JSON.stringify(store[mock.KEY].orders.find((o) => o._id === id)));

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log("✓", name);
  } catch (e) {
    console.log("✗", name, "\n   ", (e && e.stack) || e);
    process.exitCode = 1;
  }
}
const failsWith = (promise, code) =>
  promise.then(
    () => {
      throw new Error(`应当失败（${code}）`);
    },
    (e) => {
      assert.strictEqual(e.code, code, `错误码应为 ${code}，实际 ${e.code}：${e.message}`);
      return e;
    }
  );
// 今天的日期写成溯源码里的样子：年月日各两位，2026.12.16 → 261216。按本地时间算，和 mock 里的今天一致
const todayCode = () => {
  const t = new Date();
  return `${String(t.getFullYear()).slice(2)}${String(t.getMonth() + 1).padStart(2, "0")}${String(t.getDate()).padStart(2, "0")}`;
};

(async () => {
  await test("首页：轮播图 + 在售作品，镇馆的排最前", async () => {
    const { banners, pieces } = await call("getHome");
    assert.strictEqual(banners.length, 3);
    assert.deepStrictEqual(pieces.map((p) => p.no), ["0007", "0005", "0008"]);
    assert.strictEqual(pieces[0].seriesName, "龟背竹杯垫");
    assert.ok(pieces[0].images.length === 3 && pieces[0].image === pieces[0].images[0]);
    assert.ok(pieces.every((p) => !("claimCode" in p) && !("owner" in p)), "买家接口不返回认领码和主人");
  });

  await test("系列：列表带件数和价格区间", async () => {
    const { series } = await call("getSeries");
    assert.deepStrictEqual(series.map((s) => s.name), ["龟背竹杯垫", "茶则", "镇纸", "香插"]);
    const leaf = series[0];
    assert.deepStrictEqual([leaf.pieceCount, leaf.onSaleCount, leaf.collectedCount], [3, 2, 1]);
    assert.strictEqual(leaf.priceText, "¥148–168");
    assert.strictEqual(series[1].priceText, "¥128");
    assert.strictEqual(series[2].priceText, "", "镇纸没有在售的，不显示价格");
  });

  await test("系列详情：在售的排前面", async () => {
    const { series, pieces } = await call("getSeriesDetail", { id: "s-guibeizhu" });
    assert.strictEqual(series.name, "龟背竹杯垫");
    assert.deepStrictEqual(pieces.map((p) => p.status), ["sale", "sale", "claimed"]);
    await failsWith(call("getSeriesDetail", { id: "nope" }), "NOT_FOUND");
  });

  await test("系列页的材质筛选数据：各材质有多少件，材质库里的排前面；分类列表带着系列数", async () => {
    const { families, materials, series } = await call("getSeriesDetail", { id: "s-guibeizhu" });
    assert.deepStrictEqual(materials.map((m) => [m.name, m.count]), [["大红酸枝", 2], ["微凹黄檀", 1]]);
    assert.deepStrictEqual([series.familyName, series.customMaterials], ["红木×热植", ["大红酸枝", "微凹黄檀"]]);
    assert.deepStrictEqual((await call("getSeries")).families.map((f) => [f.name, f.productCount]), [["红木×文玩", 3], ["红木×热植", 1]]);
  });

  await test("商家：目录管理——系列的增改删和排序，材质的增改删，器型的增改删；重名的和被占用的会被拦下", async () => {
    const first = await call("catalog", { action: "list" });
    assert.deepStrictEqual(first.families.map((f) => [f.name, f.productCount]), [["红木×文玩", 3], ["红木×热植", 1]]);
    assert.deepStrictEqual(first.materials.map((m) => [m.name, m.code, m.pieceCount, m.customCount]), [["大红酸枝", "DHS", 3, 1], ["微凹黄檀", "WAH", 2, 1], ["交趾黄檀", "JZH", 1, 0]]);
    assert.deepStrictEqual(first.series.map((s) => [s.name, s.familyName]), [["龟背竹杯垫", "红木×热植"], ["茶则", "红木×文玩"], ["镇纸", "红木×文玩"], ["香插", "红木×文玩"]]);
    assert.deepStrictEqual([first.series[0].code, first.series[0].custom, first.series[0].customMaterials], ["BJ", true, ["大红酸枝", "微凹黄檀"]]);

    // 系列：重名不行，下面还有器型的不能删
    await failsWith(call("catalog", { action: "saveFamily", name: "红木×文玩" }), "INVALID");
    await failsWith(call("catalog", { action: "saveFamily", name: " " }), "INVALID");
    const added = await call("catalog", { action: "saveFamily", name: "红木×茶事" });
    const tea = added.id;
    assert.deepStrictEqual(added.families.map((f) => [f.name, f.productCount]), [["红木×文玩", 3], ["红木×热植", 1], ["红木×茶事", 0]]);
    await failsWith(call("catalog", { action: "removeFamily", id: "f-wenwan" }), "INVALID");
    await call("catalog", { action: "saveFamily", id: tea, name: "红木×茶器" });
    const sorted = await call("catalog", { action: "sortFamilies", ids: [tea, "f-rezhi", "f-wenwan"] });
    assert.deepStrictEqual(sorted.families.map((f) => f.name), ["红木×茶器", "红木×热植", "红木×文玩"]);
    await call("catalog", { action: "removeFamily", id: tea });
    await failsWith(call("catalog", { action: "removeFamily", id: tea }), "NOT_FOUND");
    await call("catalog", { action: "sortFamilies", ids: ["f-wenwan", "f-rezhi"] });

    // 材质：名称和材质码都不能重复，材质码不分大小写；改名后作品上的材质名称跟着改
    await failsWith(call("catalog", { action: "saveMaterial", name: "绿檀" }), "INVALID");
    await failsWith(call("catalog", { action: "saveMaterial", name: "绿檀", code: "TOOLONG" }), "INVALID");
    await failsWith(call("catalog", { action: "saveMaterial", name: "大红酸枝", code: "LT" }), "INVALID");
    await failsWith(call("catalog", { action: "saveMaterial", name: "绿檀", code: "dhs" }), "INVALID");
    const green = await call("catalog", { action: "saveMaterial", name: "绿檀", code: "lt" });
    const greenId = green.id;
    assert.deepStrictEqual(green.materials.map((m) => [m.name, m.code]), [["大红酸枝", "DHS"], ["微凹黄檀", "WAH"], ["交趾黄檀", "JZH"], ["绿檀", "LT"]]);
    await call("catalog", { action: "saveMaterial", id: "m-jzh", name: "交趾黄檀（老料）", code: "JZH" });
    assert.strictEqual(piece("0003").material, "交趾黄檀（老料）", "作品上的材质名称同步了");
    await failsWith(call("catalog", { action: "removeMaterial", id: "m-jzh" }), "INVALID");
    // 有器型把它列为可定制的材质时也不能删
    await call("catalog", { action: "saveSeries", id: "s-chaze", name: "茶则", familyId: "f-wenwan", code: "CZ", custom: true, customMaterialIds: [greenId] });
    assert.deepStrictEqual((await call("getSeriesDetail", { id: "s-chaze" })).series.customMaterials, ["绿檀"]);
    await failsWith(call("catalog", { action: "removeMaterial", id: greenId }), "INVALID");
    // 关掉「可以定制」再保存：页面可能还带着原来勾的材质，这里不能记下来
    const off = await call("catalog", { action: "saveSeries", id: "s-chaze", name: "茶则", familyId: "f-wenwan", code: "CZ", customMaterialIds: [greenId] });
    assert.deepStrictEqual([off.series.custom, off.series.customMaterialIds, off.series.customMaterials], [false, [], []], "关掉可定制以后，勾过的材质不再跟着器型");
    await call("catalog", { action: "removeMaterial", id: greenId });

    // 器型：可定制的材质只认材质库里有的；下面还有作品的不能删
    const base = { action: "saveSeries", name: "杯托", familyId: "f-wenwan", code: "bt", intro: "托住杯子，也托住一滴水", custom: true, customMaterialIds: ["m-wah", "nope"], listed: false };
    await failsWith(call("catalog", { ...base, familyId: "nope" }), "INVALID");
    await failsWith(call("catalog", { ...base, code: "五个字的码" }), "INVALID");
    const made = await call("catalog", base);
    assert.deepStrictEqual([made.series.name, made.series.code, made.series.listed, made.series.customMaterials, made.series.familyName, made.series.sort], ["杯托", "BT", false, ["微凹黄檀"], "红木×文玩", 5]);
    assert.deepStrictEqual((await call("getSeries")).series.map((s) => s.name), ["龟背竹杯垫", "茶则", "镇纸", "香插"], "没显示的器型买家看不到");
    await call("catalog", { ...base, id: made.id, listed: true });
    assert.strictEqual((await call("getSeries")).series[4].name, "杯托");
    await failsWith(call("catalog", { action: "removeSeries", id: "s-chaze" }), "INVALID");
    await call("catalog", { action: "removeSeries", id: made.id });
    await failsWith(call("catalog", { action: "removeSeries", id: made.id }), "NOT_FOUND");
    await failsWith(call("catalog", { action: "nope" }), "UNKNOWN");
  });

  await test("商家：轮播图——列表按 sort 排并带跳转目标的名字；新建要传图、排到末尾；改、排序、删；首页只显示启用的，按这个顺序", async () => {
    const banner = (id) => JSON.parse(JSON.stringify(store[mock.KEY].banners.find((b) => b._id === id)));
    const first = await call("catalog", { action: "listBanners" });
    assert.deepStrictEqual(
      first.banners.map((b) => [b._id, b.title, b.linkType, b.linkId, b.linkName, b.enabled]),
      [["b1", "龟背竹杯垫", "series", "s-guibeizhu", "龟背竹杯垫", true], ["b2", "双色 · No. 0007", "piece", "local-0007", "龟背竹杯垫 · 双色", true], ["b3", "茶则 · 一叶", "piece", "local-0005", "茶则 · 一叶", true]],
    );
    // 目标已经删了的，名字是空的
    store[mock.KEY].banners[0].linkId = "nope";
    assert.strictEqual((await call("catalog", { action: "listBanners" })).banners[0].linkName, "");
    store[mock.KEY].banners[0].linkId = "s-guibeizhu";

    // 新建：必须有图；跳转类型只认三种；要跳转就得选目标，目标要真的存在
    await failsWith(call("catalog", { action: "saveBanner", title: "没有图" }), "INVALID");
    await failsWith(call("catalog", { action: "saveBanner", image: "/images/leaf-duo.jpg", linkType: "nope" }), "INVALID");
    await failsWith(call("catalog", { action: "saveBanner", image: "/images/leaf-duo.jpg", linkType: "piece" }), "INVALID");
    await failsWith(call("catalog", { action: "saveBanner", image: "/images/leaf-duo.jpg", linkType: "piece", linkId: "nope" }), "INVALID");
    // 器型的 id 不是作品的 id：拿作品的 id 当器型会被拦下
    await failsWith(call("catalog", { action: "saveBanner", image: "/images/leaf-duo.jpg", linkType: "series", linkId: "local-0008" }), "INVALID");
    const made = await call("catalog", { action: "saveBanner", image: "/images/leaf-amber.jpg", title: "流金新到", subtitle: "金纹沿着叶缘流了一圈", linkType: "piece", linkId: "local-0008", enabled: false });
    const id = made.id;
    assert.deepStrictEqual(
      made.banners.map((b) => [b._id, b.sort]),
      [["b1", 1], ["b2", 2], ["b3", 3], [id, 4]],
      "新加的排到末尾"
    );
    assert.deepStrictEqual([made.banners[3].linkName, made.banners[3].enabled], ["龟背竹杯垫 · 流金", false]);
    assert.deepStrictEqual([banner(id).image, banner(id).title, banner(id).subtitle, banner(id).linkId, typeof banner(id).createdAt], ["/images/leaf-amber.jpg", "流金新到", "金纹沿着叶缘流了一圈", "local-0008", "number"]);
    // 停用的首页不显示；启用以后才出现，排在最后
    assert.deepStrictEqual((await call("getHome")).banners.map((b) => b._id), ["b1", "b2", "b3"]);
    await call("catalog", { action: "saveBanner", id, image: "/images/leaf-amber.jpg", title: "流金新到", subtitle: "", linkType: "piece", linkId: "local-0008", enabled: true });
    assert.deepStrictEqual((await call("getHome")).banners.map((b) => b._id), ["b1", "b2", "b3", id]);

    // 编辑：改成跳器型；标题超长被截到 20 字、副标题截到 30 字；没传 enabled 就保持原样
    const edited = await call("catalog", { action: "saveBanner", id, image: "/images/leaf-amber.jpg", title: "一二三四五六七八九十一二三四五六七八九十廿一", subtitle: "一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十壹", linkType: "series", linkId: "s-guibeizhu" });
    assert.deepStrictEqual([banner(id).title, banner(id).subtitle.length, banner(id).linkType, banner(id).linkId, banner(id).enabled], ["一二三四五六七八九十一二三四五六七八九十", 30, "series", "s-guibeizhu", true]);
    assert.deepStrictEqual([edited.banners[3].linkName, edited.banners[3].sort], ["龟背竹杯垫", 4]);
    await failsWith(call("catalog", { action: "saveBanner", id: "nope", image: "/images/leaf-amber.jpg" }), "NOT_FOUND");
    // 改成不存在的目标会被拦下，原来的不动
    await failsWith(call("catalog", { action: "saveBanner", id, image: "/images/leaf-amber.jpg", linkType: "series", linkId: "nope" }), "INVALID");
    assert.strictEqual(banner(id).linkId, "s-guibeizhu");
    // 改成不跳转：linkId 清掉
    await call("catalog", { action: "saveBanner", id, image: "/images/leaf-amber.jpg", title: "流金新到", linkType: "none", linkId: "s-guibeizhu" });
    assert.deepStrictEqual([banner(id).linkType, banner(id).linkId, banner(id).enabled, banner(id).subtitle], ["none", "", true, ""], "没传 enabled 保持原样，没传副标题就是空");

    // 排序：整个顺序一起交上去，首页跟着变
    const sorted = await call("catalog", { action: "sortBanners", ids: [id, "b2", "b1", "b3"] });
    assert.deepStrictEqual(sorted.banners.map((b) => [b._id, b.sort]), [[id, 1], ["b2", 2], ["b1", 3], ["b3", 4]]);
    assert.deepStrictEqual((await call("getHome")).banners.map((b) => b._id), [id, "b2", "b1", "b3"]);

    // 删除
    await failsWith(call("catalog", { action: "removeBanner", id: "nope" }), "NOT_FOUND");
    const removed = await call("catalog", { action: "removeBanner", id });
    assert.deepStrictEqual(removed.banners.map((b) => b._id), ["b2", "b1", "b3"]);
    assert.ok(!store[mock.KEY].banners.some((b) => b._id === id));
    assert.strictEqual((await call("getHome")).banners.length, 3);
    await call("catalog", { action: "sortBanners", ids: ["b1", "b2", "b3"] });
  });

  await test("作品详情：带系列、收藏状态、同系列", async () => {
    const r = await call("getPiece", { id: "local-0007" });
    assert.strictEqual(r.piece.status, "sale");
    assert.strictEqual(r.favorited, false);
    assert.deepStrictEqual(r.sameSeries.map((p) => p.no), ["0001", "0008"]);
    await failsWith(call("getPiece", { id: "nope" }), "NOT_FOUND");
  });

  await test("收藏：加、列表、取消", async () => {
    assert.deepStrictEqual((await call("getFavorites")).pieces.map((p) => p.no), ["0005"]);
    assert.strictEqual((await call("toggleFavorite", { pieceId: "local-0007" })).favorited, true);
    assert.deepStrictEqual((await call("getFavorites")).pieces.map((p) => p.no), ["0007", "0005"]);
    assert.strictEqual((await call("toggleFavorite", { pieceId: "local-0007" })).favorited, false);
    assert.deepStrictEqual((await call("getFavorites")).pieces.map((p) => p.no), ["0005"]);
    await failsWith(call("toggleFavorite", { pieceId: "nope" }), "NOT_FOUND");
  });

  await test("收藏列表：下架的作品不摆在里面，重新上架又回来；收藏的作品没了也不报错", async () => {
    // 上一个测试结束时只收藏着 0005。先收藏在售的 0007，再下架它
    await call("toggleFavorite", { pieceId: "local-0007" });
    assert.deepStrictEqual((await call("getFavorites")).pieces.map((p) => p.no), ["0007", "0005"]);
    const { piece: off } = await call("updatePiece", { id: "local-0007", patch: { onSale: false } });
    assert.strictEqual(off.status, "hidden");
    assert.deepStrictEqual((await call("getFavorites")).pieces.map((p) => p.no), ["0005"], "下架的不摆在收藏列表里");
    await call("updatePiece", { id: "local-0007", patch: { onSale: true } });
    assert.deepStrictEqual((await call("getFavorites")).pieces.map((p) => p.no), ["0007", "0005"], "重新上架又回来");
    // 收藏记录指向的作品没了：跳过，不报错
    store[mock.KEY].favorites.push("local-gone");
    assert.deepStrictEqual((await call("getFavorites")).pieces.map((p) => p.no), ["0007", "0005"]);
    store[mock.KEY].favorites = store[mock.KEY].favorites.filter((id) => id !== "local-gone");
    // 收尾：取消 0007 的收藏，后面的测试从「只收藏 0005」开始
    await call("toggleFavorite", { pieceId: "local-0007" });
    assert.deepStrictEqual((await call("getFavorites")).pieces.map((p) => p.no), ["0005"]);
  });

  let orderId;
  let pieceId = "local-0007";
  await test("下单：建了未付款订单，带地址快照，作品不占", async () => {
    const { order: o } = await call("createOrder", { pieceId, addressId: "a1" });
    orderId = o._id;
    assert.strictEqual(o.state, "unpaid");
    assert.strictEqual(o.amountFen, 16800);
    assert.strictEqual(o.freightFen, 0);
    assert.deepStrictEqual(o.address.region, "浙江省 杭州市 西湖区");
    assert.strictEqual(piece("0007").orderId, "", "未付款不占作品");
    const { pieces } = await call("getHome");
    assert.ok(pieces.some((p) => p.no === "0007"));
    assert.ok(!("user" in o), "订单不暴露买家标识");
  });

  await test("下单：同一件的未付款订单直接复用；缺地址或不在售会被拒", async () => {
    const { order: o } = await call("createOrder", { pieceId, addressId: "a1" });
    assert.strictEqual(o._id, orderId);
    await failsWith(call("createOrder", { pieceId: "local-0008", addressId: "nope" }), "INVALID");
    await failsWith(call("createOrder", { pieceId: "local-0003", addressId: "a1" }), "SOLD");
  });

  await test("付款：订单变待发货，作品锁定", async () => {
    const { order: o } = await call("payOrder", { orderId });
    assert.strictEqual(o.state, "toShip");
    assert.strictEqual(piece("0007").orderId, orderId);
    assert.ok(!(await call("getHome")).pieces.some((p) => p.no === "0007"), "卖掉的从首页下来");
    const { pieces } = await call("getSeriesDetail", { id: "s-guibeizhu" });
    assert.strictEqual(pieces.find((p) => p.no === "0007").status, "sold");
    await failsWith(call("payOrder", { orderId }), "STATE");
    await failsWith(call("cancelOrder", { orderId }), "STATE");
  });

  await test("商家发货 → 确认收货 → 入藏", async () => {
    await failsWith(call("shipOrder", { orderId, carrier: "", trackingNo: "SF1" }), "INVALID");
    const { order: s } = await call("shipOrder", { orderId, carrier: "顺丰速运", trackingNo: "SF 3062 4471 8205" });
    assert.deepStrictEqual(s.ship, { carrier: "顺丰速运", no: "SF 3062 4471 8205" });
    const { order: d } = await call("confirmReceipt", { orderId });
    assert.strictEqual(d.state, "done");
    assert.strictEqual(piece("0007").owner, "local-user");
    assert.deepStrictEqual((await call("getGallery")).pieces.map((p) => p.no), ["0001", "0006", "0007"]);
    await failsWith(call("createOrder", { pieceId, addressId: "a1" }), "SOLD");
  });

  await test("取消未付款订单：作品一直在售", async () => {
    const { order: o } = await call("createOrder", { pieceId: "local-0008", addressId: "a1" });
    assert.strictEqual(piece("0008").orderId, "");
    await call("cancelOrder", { orderId: o._id });
    assert.strictEqual(order(o._id).state, "cancelled");
    assert.ok((await call("getHome")).pieces.some((p) => p.no === "0008"));
  });

  await test("未付款超时自动关闭", async () => {
    const before = (await call("getOrders")).orders.find((o) => o.pieceId === "local-0005");
    assert.strictEqual(before.state, "unpaid");
    offset = 16 * 60 * 1000;
    const after = (await call("getOrders")).orders.find((o) => o.pieceId === "local-0005");
    offset = 0;
    assert.strictEqual(after.state, "cancelled");
    await failsWith(call("payOrder", { orderId: before._id }), "CLOSED");
  });

  await test("作品刚被别人买走：付款失败，订单关闭", async () => {
    const { order: o } = await call("createOrder", { pieceId: "local-0008", addressId: "a1" });
    store[mock.KEY].pieces.find((p) => p.no === "0008").orderId = "someone-else";
    await failsWith(call("payOrder", { orderId: o._id }), "SOLD");
    assert.strictEqual(order(o._id).state, "cancelled");
    store[mock.KEY].pieces.find((p) => p.no === "0008").orderId = "";
  });

  await test("付款后作品被占的订单：买家和商家都看得到它在等退款", async () => {
    const { orders } = await call("getOrders");
    const o = orders.find((x) => x.state === "closed");
    assert.ok(o, "演示数据里有一笔已收款、等退款的订单");
    assert.strictEqual(o.refundDue, true);
    assert.strictEqual(o.amountFen, 8800);
    assert.ok(!("user" in o), "买家接口不暴露买家标识");
    const mine = await call("getOrder", { orderId: o._id });
    assert.deepStrictEqual([mine.order.state, mine.order.refundDue], ["closed", true]);
    // 已经关掉的单不能再付，也不能再取消
    await failsWith(call("payOrder", { orderId: o._id }), "STATE");
    await failsWith(call("cancelOrder", { orderId: o._id }), "STATE");
    const { orders: all } = await call("listOrders");
    assert.strictEqual(all.filter((x) => x.refundDue).length, 1, "商家列表里能按 refundDue 认出它");
  });

  await test("发货满 10 天自动确认收货", async () => {
    const { order: o } = await call("createOrder", { pieceId: "local-0008", addressId: "a1" });
    await call("payOrder", { orderId: o._id });
    await call("shipOrder", { orderId: o._id, carrier: "顺丰", trackingNo: "SF 9" });
    offset = 11 * 24 * 3600 * 1000;
    const { orders } = await call("getOrders");
    offset = 0;
    assert.strictEqual(orders.find((x) => x._id === o._id).state, "done");
    assert.strictEqual(piece("0008").owner, "local-user");
  });

  await test("认领：错的码、不存在的编号、正确的码、重复认领", async () => {
    await failsWith(call("claimPiece", { no: "0003", code: "9999" }), "WRONG_CODE");
    await failsWith(call("claimPiece", { no: "9999", code: "3303" }), "NOT_FOUND");
    const { piece: p } = await call("claimPiece", { no: "0003", code: "3303" });
    assert.strictEqual(p.status, "claimed");
    await failsWith(call("claimPiece", { no: "0003", code: "3303" }), "ALREADY_CLAIMED");
  });

  await test("用户资料：昵称、头像、绑定手机号", async () => {
    const { user } = await call("getUser");
    assert.strictEqual(user.nickName, "林晚舟");
    await failsWith(call("updateProfile", { nickName: "   " }), "INVALID");
    await failsWith(call("updateProfile", {}), "INVALID");
    const a = await call("updateProfile", { nickName: " 晚舟 ", avatarUrl: "wxfile://a.jpg" });
    assert.deepStrictEqual([a.user.nickName, a.user.avatarUrl], ["晚舟", "wxfile://a.jpg"]);
    const b = await call("bindPhone", { code: "mock" });
    assert.ok(/^\d{11}$/.test(b.user.phone));
    assert.ok(b.user.phoneBoundAt > 0);
    assert.strictEqual((await call("getUser")).user.nickName, "晚舟");
  });

  await test("地址簿：校验、默认地址唯一、编辑、删除", async () => {
    const { addresses } = await call("getAddresses");
    assert.strictEqual(addresses.length, 1);
    assert.strictEqual(addresses[0].isDefault, true);
    await failsWith(call("saveAddress", { id: "", address: { ...ADDR, phone: "123" } }), "INVALID");
    await failsWith(call("saveAddress", { id: "", address: { ...ADDR, region: [] } }), "INVALID");
    await failsWith(call("saveAddress", { id: "", address: { ...ADDR, detail: " " } }), "INVALID");
    const second = await call("saveAddress", { id: "", address: { ...ADDR, name: "阿相", isDefault: false } });
    const id2 = second.id;
    assert.strictEqual(second.addresses.length, 2);
    assert.strictEqual(second.addresses.filter((a) => a.isDefault).length, 1, "新地址不是默认");
    const third = await call("saveAddress", { id: id2, address: { ...ADDR, name: "阿相", isDefault: true } });
    assert.deepStrictEqual(third.addresses.filter((a) => a.isDefault).map((a) => a.name), ["阿相"], "默认地址只有一个");
    await failsWith(call("saveAddress", { id: "nope", address: ADDR }), "NOT_FOUND");
    const removed = await call("deleteAddress", { id: id2 });
    assert.deepStrictEqual(removed.addresses.map((a) => a.name), ["林晚舟"]);
    assert.strictEqual(removed.addresses[0].isDefault, true, "删掉默认后剩下的那条成为默认");
    await failsWith(call("deleteAddress", { id: "nope" }), "NOT_FOUND");
    // 地址簿清空后不能下单
    await call("deleteAddress", { id: "a1" });
    await failsWith(call("createOrder", { pieceId: "local-0005", addressId: "a1" }), "INVALID");
    await call("saveAddress", { id: "", address: ADDR });
  });

  await test("商家：新建档案要选系列和图片；改价；撤销认领", async () => {
    await failsWith(call("createPiece", { name: "x" }), "INVALID");
    await failsWith(call("createPiece", { name: "茶针", seriesId: "nope", material: "木", highlight: "细", images: ["/images/tea-scoop.jpg"] }), "INVALID");
    await failsWith(call("createPiece", { name: "茶针", seriesId: "s-chaze", material: "木", highlight: "细", images: [] }), "INVALID");
    const { piece: created } = await call("createPiece", {
      seriesId: "s-chaze", name: "茶针 · 一寸", materialId: "m-wah", highlight: "细", images: ["/images/tea-scoop.jpg", "/images/grain-macro.jpg"], onSale: true, priceFen: 8800, featured: true,
    });
    assert.strictEqual(created.no, "0009");
    assert.strictEqual(created.seriesName, "茶则");
    assert.deepStrictEqual([created.material, created.materialId, created.traceCode], ["微凹黄檀", "m-wah", `CZ-WAH-${todayCode()}-01`], "材质名称从材质库同步过来，溯源码按规则生成");
    assert.strictEqual(created.image, "/images/tea-scoop.jpg");
    assert.strictEqual(piece("0007").featured, false, "首页首位只有一件");
    await failsWith(call("updatePiece", { id: created._id, patch: { onSale: true, priceFen: 0 } }), "INVALID");
    await failsWith(call("updatePiece", { id: created._id, patch: { images: [] } }), "INVALID");
    const { piece: updated } = await call("updatePiece", { id: created._id, patch: { priceFen: 9900, images: ["/images/incense.jpg"] } });
    assert.deepStrictEqual([updated.priceFen, updated.images.length], [9900, 1]);
    const { piece: claimedEdit } = await call("updatePiece", { id: "local-0001", patch: { onSale: true, priceFen: 100 } });
    assert.strictEqual(claimedEdit.onSale, false, "已入藏的作品不能改上架");
    // 撤销入藏（认错了人、买家退货）：这件没上架，回到隐藏；下架的可以再改价上架，变成在售
    // 站内交易的作品订单号也锁着（0007 走完流程后就是这样）：撤销时连订单号一起清，不然卡在已售
    store[mock.KEY].pieces.find((p) => p.no === "0003").orderId = "local-old-order";
    await call("claimAdmin", { action: "revoke", id: "local-0003" });
    assert.strictEqual(piece("0003").orderId, "", "撤销入藏连订单号一起清");
    let { pieces } = await call("listPieces");
    assert.strictEqual(pieces.find((p) => p.no === "0003").status, "hidden");
    const { piece: relisted } = await call("updatePiece", { id: "local-0003", patch: { onSale: true, priceFen: 100 } });
    assert.deepStrictEqual([relisted.onSale, relisted.status], [true, "sale"]);
    await failsWith(call("claimAdmin", { action: "revoke", id: "local-0003" }), "STATE");
    ({ pieces } = await call("listPieces"));
    assert.ok("claimCode" in pieces[0], "商家接口带认领码");
    assert.ok(pieces.every((p) => p.seriesName), "商家接口带系列名");
    assert.deepStrictEqual(pieces.filter((p) => p.no === "0005" || p.no === "0007").map((p) => [p.familyId, p.familyName]), [["f-wenwan", "红木×文玩"], ["f-rezhi", "红木×热植"]], "商家接口带分类（器型的 familyId → families），和云函数拼的一样");
  });

  await test("商家：AI 写简介的演示接口要有图，按填了的内容给草稿，图只看前 3 张", async () => {
    await failsWith(call("writeIntro", {}), "INVALID");
    await failsWith(call("writeIntro", { images: [] }), "INVALID");
    const draft = await call("writeIntro", { images: ["a.jpg", "b.jpg", "c.jpg", "d.jpg"], name: "茶针", material: "微凹黄檀" });
    assert.deepStrictEqual([draft.ok, draft.highlight, draft.story.includes("茶针"), draft.story.includes("3 张")], [true, "演示草稿：微凹黄檀，顺着纹理下刀", true, true]);
  });

  await test("商家订单列表：所有订单都带作品快照", async () => {
    const { orders } = await call("listOrders");
    assert.ok(orders.length >= 6);
    assert.ok(orders.every((o) => o.piece && o.piece.no && o.amountFen > 0 && !("user" in o)));
  });

  await test("商家订单详情：买家看自己的；本地演示里当前用户就是主理人，别人下的订单也看得到；返回里不带买家标识", async () => {
    // 买家看自己的
    const mine = await call("getOrder", { orderId: "local-o1" });
    assert.deepStrictEqual([mine.order._id, "user" in mine.order, mine.logistics.carrier], ["local-o1", false, "顺丰速运"]);
    // 另一个买家的订单。真实云环境里主理人靠 ADMIN_OPENIDS 白名单看得了它（见 test-cloud）；本地演示的
    // adminCheck 恒为 true、当前用户就是主理人，所以和 listOrders 一样不校验 user。「买家看不了别人的」在演示模式里模拟不出来
    const stranger = { ...order("local-o1"), _id: "local-o-other", user: "other-buyer" };
    store[mock.KEY].orders.push(stranger);
    try {
      const seen = await call("getOrder", { orderId: "local-o-other" });
      assert.deepStrictEqual([seen.order._id, seen.order.piece.no, "user" in seen.order], ["local-o-other", "0005", false], "主理人能看任何订单，不带买家标识");
      assert.ok(!(await call("getOrders")).orders.some((o) => o._id === "local-o-other"), "买家这头的订单列表里仍然没有它");
    } finally {
      store[mock.KEY].orders = store[mock.KEY].orders.filter((o) => o._id !== "local-o-other");
    }
    await failsWith(call("getOrder", { orderId: "nope" }), "NOT_FOUND");
  });

  await test("商家：溯源码——预览按规则算，没填就自动生成，手填的查格式和重复；材质和日期不对会被拦下", async () => {
    // 用一个肯定没用过的日期：前面的测试今天已经建过作品，当天的序号不是从 01 开始
    const day = "2031.02.03";
    const preview = await call("catalog", { action: "trace", seriesId: "s-chaze", materialId: "m-wah", madeOn: day });
    assert.deepStrictEqual([preview.code, preview.seq], ["CZ-WAH-310203-01", 1]);
    assert.deepStrictEqual(await call("catalog", { action: "trace", seriesId: "s-guibeizhu", materialId: "m-wah", madeOn: "2026.10.12" }), { ok: true, code: "BJ-WAH-261012-02", seq: 2 }, "那天已经有一件，接着数");
    assert.strictEqual((await call("catalog", { action: "trace", seriesId: "s-chaze", materialId: "m-wah", madeOn: "2026.10.16", excludeId: "local-0005" })).seq, 1, "正在编辑的那件不算进当天的数");

    const base = { seriesId: "s-chaze", name: "茶则 · 素", highlight: "素面", images: ["/images/tea-scoop.jpg", "/images/grain-macro.jpg"] };
    const { piece: one } = await call("createPiece", { ...base, materialId: "m-wah", madeOn: day });
    assert.deepStrictEqual([one.traceCode, one.seqOfDay, one.material, one.materialId], ["CZ-WAH-310203-01", 1, "微凹黄檀", "m-wah"]);
    const { piece: two } = await call("createPiece", { ...base, seriesId: "s-guibeizhu", materialId: "m-dhs", madeOn: day, onSale: true, priceFen: 6800 });
    assert.strictEqual(two.traceCode, "BJ-DHS-310203-02", "同一天再来一件，序号接着数，不分品类");
    assert.strictEqual((await call("getPiece", { id: two._id })).piece.traceCode, "BJ-DHS-310203-02", "买家看得到溯源码");
    await failsWith(call("createPiece", { ...base, materialId: "m-wah", traceCode: "BJ-DHS-310203-02" }), "INVALID");
    await failsWith(call("createPiece", { ...base, materialId: "m-wah", traceCode: "有 空格" }), "INVALID");
    await failsWith(call("createPiece", { ...base, materialId: "m-wah", traceCode: "ab" }), "INVALID");
    await failsWith(call("createPiece", { ...base, materialId: "m-wah", madeOn: "2026-12-16" }), "INVALID");
    await failsWith(call("createPiece", { ...base, materialId: "nope" }), "INVALID");
    await failsWith(call("createPiece", { ...base }), "INVALID");

    const { piece: edited } = await call("updatePiece", { id: two._id, patch: { materialId: "m-jzh", madeOn: "2026.12.17", traceCode: "BJ-JZH-261217-01" } });
    assert.deepStrictEqual([edited.material, edited.traceCode, edited.seqOfDay], ["交趾黄檀（老料）", "BJ-JZH-261217-01", 1]);
    await failsWith(call("updatePiece", { id: two._id, patch: { traceCode: "CZ-WAH-310203-01" } }), "INVALID");
    await call("updatePiece", { id: two._id, patch: { traceCode: "BJ-JZH-261217-01" } });
    const { piece: cleared } = await call("updatePiece", { id: two._id, patch: { traceCode: "" } });
    assert.deepStrictEqual([cleared.traceCode, cleared.seqOfDay], ["", 0], "溯源码可以清空");
  });

  await test("认领此件：在售的才能认领；认领中进展馆、不能改价；商家确认入藏、撤销认领、标记/撤销已售", async () => {
    // 已入藏的不能再认领；不存在的按没找到
    await failsWith(call("claimPiece", { pieceId: "local-0007" }), "ALREADY_CLAIMED");
    await failsWith(call("claimPiece", { pieceId: "nope" }), "NOT_FOUND");
    // 标记已售后不能认领；撤销已售回到在售
    await call("claimAdmin", { action: "markSold", id: "local-0005" });
    assert.deepStrictEqual((await call("getSeriesDetail", { id: "s-chaze" })).pieces.map((p) => [p.no, p.status]), [["0009", "sale"], ["0005", "sold"]]);
    await failsWith(call("claimPiece", { pieceId: "local-0005" }), "SOLD");
    await failsWith(call("claimAdmin", { action: "markSold", id: "local-0005" }), "STATE");
    await call("claimAdmin", { action: "unmarkSold", id: "local-0005" });
    await failsWith(call("claimAdmin", { action: "unmarkSold", id: "local-0005" }), "STATE");
    // 认领：署名存成昵称；进展馆的「认领中」，从首页下来；重复认领被拒
    const { piece: claimed } = await call("claimPiece", { pieceId: "local-0005", name: "晚舟" });
    assert.deepStrictEqual([claimed.status, claimed.myClaim, claimed.claimer], ["pendingClaim", true, "local-user"]);
    await failsWith(call("claimPiece", { pieceId: "local-0005" }), "ALREADY_CLAIMED");
    const gallery = await call("getGallery");
    assert.deepStrictEqual(gallery.claiming.map((p) => p.no), ["0005"]);
    assert.ok(!gallery.pieces.some((p) => p.no === "0005"), "确认之前不算正式藏品");
    assert.ok(!(await call("getHome")).pieces.some((p) => p.no === "0005"), "首页在售里没有它");
    // 认领中的不能改价下架；商家列表带认领人昵称
    const { piece: locked } = await call("updatePiece", { id: "local-0005", patch: { onSale: false, priceFen: 1 } });
    assert.deepStrictEqual([locked.onSale, locked.priceFen], [true, 12800]);
    const row = (await call("listPieces")).pieces.find((p) => p.no === "0005");
    assert.deepStrictEqual([row.status, row.claimerName], ["pendingClaim", "晚舟"]);
    // 没人认领的不能确认；确认入藏后主人是认领人，认领中清空
    await failsWith(call("claimAdmin", { action: "confirm", id: "local-0003" }), "STATE");
    await call("claimAdmin", { action: "confirm", id: "local-0005" });
    assert.deepStrictEqual([piece("0005").owner, piece("0005").claimer], ["local-user", ""]);
    // 入藏后详情展签带藏家署名（主人的昵称）
    assert.strictEqual((await call("getPiece", { id: "local-0005" })).piece.ownerName, "晚舟");
    await failsWith(call("claimAdmin", { action: "confirm", id: "local-0005" }), "STATE");
    const after = await call("getGallery");
    assert.deepStrictEqual(after.claiming, []);
    assert.ok(after.pieces.some((p) => p.no === "0005"));
    // 撤销认领：回到在售。先认领再撤销
    await call("claimPiece", { pieceId: "local-0003" });
    await call("claimAdmin", { action: "revoke", id: "local-0003" });
    assert.strictEqual((await call("listPieces")).pieces.find((p) => p.no === "0003").status, "sale");
    // 撤销入藏：移出展馆，这件上着架，回到在售
    await call("claimAdmin", { action: "revoke", id: "local-0005" });
    assert.strictEqual(piece("0005").owner, "");
    assert.strictEqual((await call("listPieces")).pieces.find((p) => p.no === "0005").status, "sale");
    await failsWith(call("claimAdmin", { action: "nope", id: "local-0005" }), "UNKNOWN");
  });

  await test("删作品：没人碰过的直接删；有主人 / 认领 / 订单 / 已售的要 force，拒绝时说明原因", async () => {
    // 自己建三件在售的，不依赖前面各组留下的状态
    const make = async (name) => (await call("createPiece", { seriesId: "s-chaze", name, materialId: "m-wah", highlight: "细", images: ["/images/tea-scoop.jpg"], onSale: true, priceFen: 8800 })).piece;
    const [a, b, c] = [await make("茶针 · 甲"), await make("茶针 · 乙"), await make("茶针 · 丙")];
    const before = store[mock.KEY].pieces.map((p) => p._id).sort();
    await failsWith(call("claimAdmin", { action: "remove", id: "nope" }), "NOT_FOUND");
    await failsWith(call("claimAdmin", { action: "remove" }), "INVALID");
    // 没人碰过的：直接删，had 四样都是无，列表里没了
    const gone = await call("claimAdmin", { action: "remove", id: a._id });
    assert.deepStrictEqual([gone.ok, gone.removed, gone.had, gone.reasons], [true, a._id, { owner: false, claimer: false, orderId: false, soldAt: false }, []]);
    assert.strictEqual(store[mock.KEY].pieces.find((p) => p._id === a._id), undefined);
    await failsWith(call("claimAdmin", { action: "remove", id: a._id }), "NOT_FOUND");
    assert.ok(!(await call("listPieces")).pieces.some((p) => p._id === a._id));
    // 有认领人的：不传 force 拒绝并说明原因；force 只认 true；传了才删
    await call("claimPiece", { pieceId: b._id });
    const refused = await failsWith(call("claimAdmin", { action: "remove", id: b._id }), "FORCE_REQUIRED");
    assert.ok(/有人认领/.test(refused.message), "拒绝时说明原因：" + refused.message);
    assert.ok(store[mock.KEY].pieces.find((p) => p._id === b._id), "没传 force 没删");
    await failsWith(call("claimAdmin", { action: "remove", id: b._id, force: "yes" }), "FORCE_REQUIRED");
    const forced = await call("claimAdmin", { action: "remove", id: b._id, force: true });
    assert.deepStrictEqual([forced.removed, forced.had.claimer, forced.reasons], [b._id, true, ["有人认领"]]);
    assert.strictEqual(store[mock.KEY].pieces.find((p) => p._id === b._id), undefined);
    await failsWith(call("getPiece", { id: b._id }), "NOT_FOUND");
    // 已入藏的（0001 一开始就在展馆里）
    const owned = await failsWith(call("claimAdmin", { action: "remove", id: "local-0001" }), "FORCE_REQUIRED");
    assert.ok(/已入藏/.test(owned.message));
    assert.ok(piece("0001"), "没 force 没删");
    // 标过已售的；撤销已售后买下锁订单，锁着订单的也要 force
    await call("claimAdmin", { action: "markSold", id: c._id });
    const sold = await failsWith(call("claimAdmin", { action: "remove", id: c._id }), "FORCE_REQUIRED");
    assert.ok(/标记过已售/.test(sold.message));
    await call("claimAdmin", { action: "unmarkSold", id: c._id });
    // 前面的地址簿那组把地址删了，自己建一个
    const { id: addressId } = await call("saveAddress", { address: ADDR });
    const { order } = await call("createOrder", { pieceId: c._id, addressId });
    await call("payOrder", { orderId: order._id });
    const locked = await failsWith(call("claimAdmin", { action: "remove", id: c._id }), "FORCE_REQUIRED");
    assert.ok(/锁着订单/.test(locked.message), "锁着订单的要 force：" + locked.message);
    const last = await call("claimAdmin", { action: "remove", id: c._id, force: true });
    assert.deepStrictEqual([last.had, last.reasons], [{ owner: false, claimer: false, orderId: true, soldAt: false }, ["锁着订单"]]);
    assert.deepStrictEqual(store[mock.KEY].pieces.map((p) => p._id).sort(), before.filter((id) => ![a, b, c].some((x) => x._id === id)), "建的三件都删了，别的没动");
  });

  await test("未知接口会报错", async () => {
    await failsWith(call("nope"), "UNKNOWN");
  });

  console.log(`\n${passed} 组通过`);
})();
