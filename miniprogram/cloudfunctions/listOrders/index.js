const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const _ = db.command;
const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];

const AUTO_RECEIPT = 10 * 24 * 3600 * 1000;  // 发货后 10 天自动确认收货

// 和 getOrders 一样，读订单时顺手做掉到期的状态变化：未付款超时关闭；发货满 10 天自动确认收货并入藏
async function sweep() {
  const now = Date.now();
  await db.collection("orders").where({ state: "unpaid", expireAt: _.lt(now) }).update({ data: { state: "cancelled", closedAt: now } });
  const { data: overdue } = await db.collection("orders").where({ state: "shipped", shippedAt: _.lt(now - AUTO_RECEIPT) }).limit(100).get();
  for (const o of overdue) {
    const { stats } = await db.collection("orders").where({ _id: o._id, state: "shipped" }).update({ data: { state: "done", doneAt: now } });
    if (stats.updated === 1) {
      await db.collection("pieces").where({ _id: o.pieceId, owner: "" }).update({ data: { owner: o.user, claimedAt: new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ".") } });
    }
  }
}

// 商家订单列表：全部买家的订单，仅主理人可调
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  if (!ADMIN_OPENIDS.includes(OPENID)) {
    return { ok: false, code: "NO_AUTH", msg: "此微信账号无商家权限" };
  }
  await sweep();
  const { data } = await db.collection("orders").orderBy("placedAt", "desc").limit(500).get();
  return { ok: true, orders: data.map(({ user, ...o }) => o) };
};
