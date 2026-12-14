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

(async () => {
  await test("首页：轮播图 + 在售作品，镇馆的排最前", async () => {
    const { banners, pieces } = await call("getHome");
    assert.strictEqual(banners.length, 3);
    assert.deepStrictEqual(pieces.map((p) => p.no), ["0007", "0005", "0008"]);
    assert.strictEqual(pieces[0].seriesName, "龟背竹杯垫");
    assert.ok(pieces[0].images.length === 3 && pieces[0].image === pieces[0].images[0]);
    assert.ok(pieces.every((p) => !("claimCode" in p) && !("owner" in p)), "买家接口不返回认领码和主人");
  });

  await test("商品：系列列表带件数和价格区间", async () => {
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
      seriesId: "s-chaze", name: "茶针 · 一寸", material: "微凹黄檀", highlight: "细", images: ["/images/tea-scoop.jpg", "/images/grain-macro.jpg"], onSale: true, priceFen: 8800, featured: true,
    });
    assert.strictEqual(created.no, "0009");
    assert.strictEqual(created.seriesName, "茶则");
    assert.strictEqual(created.image, "/images/tea-scoop.jpg");
    assert.strictEqual(piece("0007").featured, false, "首页首位只有一件");
    await failsWith(call("updatePiece", { id: created._id, patch: { onSale: true, priceFen: 0 } }), "INVALID");
    await failsWith(call("updatePiece", { id: created._id, patch: { images: [] } }), "INVALID");
    const { piece: updated } = await call("updatePiece", { id: created._id, patch: { priceFen: 9900, images: ["/images/incense.jpg"] } });
    assert.deepStrictEqual([updated.priceFen, updated.images.length], [9900, 1]);
    const { piece: claimedEdit } = await call("updatePiece", { id: "local-0003", patch: { onSale: true, priceFen: 100 } });
    assert.strictEqual(claimedEdit.onSale, false, "已入藏的作品不能改上架");
    await call("revokeClaim", { id: "local-0003" });
    const { pieces } = await call("listPieces");
    assert.strictEqual(pieces.find((p) => p.no === "0003").status, "pendingClaim");
    assert.ok("claimCode" in pieces[0], "商家接口带认领码");
    assert.ok(pieces.every((p) => p.seriesName), "商家接口带系列名");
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

  await test("未知接口会报错", async () => {
    await failsWith(call("nope"), "UNKNOWN");
  });

  console.log(`\n${passed} 组通过`);
})();
