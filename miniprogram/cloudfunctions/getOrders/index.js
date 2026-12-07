const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const AUTO_RECEIPT = 10 * 24 * 3600 * 1000;  // 发货后 10 天自动确认收货

// 到点该发生的状态变化，读订单时顺手做掉：未付款超时关闭；发货满 10 天自动确认收货并入藏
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

// 我的订单：当前微信用户的全部订单，不带买家标识
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  await sweep();
  const { data } = await db.collection("orders").where({ user: OPENID }).orderBy("placedAt", "desc").limit(100).get();
  return { ok: true, orders: data.map(({ user, ...o }) => o) };
};
