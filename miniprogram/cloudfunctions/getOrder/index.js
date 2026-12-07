const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const AUTO_RECEIPT = 10 * 24 * 3600 * 1000;  // 发货后 10 天自动确认收货

// 订单详情：只能看自己的。顺手处理这一单到期的状态变化（超时关闭、自动确认收货）
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const { data: o } = await db.collection("orders").doc(event.orderId).get().catch(() => ({ data: null }));
  if (!o || o.user !== OPENID) return { ok: false, code: "NOT_FOUND", msg: "没有找到这笔订单" };

  const now = Date.now();
  if (o.state === "unpaid" && o.expireAt < now) {
    await db.collection("orders").doc(o._id).update({ data: { state: "cancelled", closedAt: now } });
    o.state = "cancelled";
    o.closedAt = now;
  } else if (o.state === "shipped" && o.shippedAt + AUTO_RECEIPT < now) {
    await db.collection("orders").doc(o._id).update({ data: { state: "done", doneAt: now } });
    await db.collection("pieces").where({ _id: o.pieceId, owner: "" }).update({ data: { owner: OPENID, claimedAt: new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ".") } });
    o.state = "done";
    o.doneAt = now;
  }

  const { user, ...order } = o;
  return { ok: true, order, logistics: null };
};
