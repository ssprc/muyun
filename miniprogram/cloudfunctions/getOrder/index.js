const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];

const AUTO_RECEIPT = 10 * 24 * 3600 * 1000;  // 发货后 10 天自动确认收货

// 订单详情：买家只能看自己的，主理人（商家订单详情页）能看任何订单。
// 顺手处理这一单到期的状态变化（超时关闭、自动确认收货）
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const isAdmin = ADMIN_OPENIDS.includes(OPENID);
  const { data: o } = await db.collection("orders").doc(event.orderId).get().catch(() => ({ data: null }));
  if (!o || (o.user !== OPENID && !isAdmin)) return { ok: false, code: "NOT_FOUND", msg: "没有找到这笔订单" };

  const now = Date.now();
  if (o.state === "unpaid" && o.expireAt < now) {
    await db.collection("orders").doc(o._id).update({ data: { state: "cancelled", closedAt: now } });
    o.state = "cancelled";
    o.closedAt = now;
  } else if (o.state === "shipped" && o.shippedAt + AUTO_RECEIPT < now) {
    await db.collection("orders").doc(o._id).update({ data: { state: "done", doneAt: now } });
    // 作品归到买家（o.user）名下，不是调用者：这一步主理人打开详情时也会走到
    await db.collection("pieces").where({ _id: o.pieceId, owner: "" }).update({ data: { owner: o.user, claimedAt: new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ".") } });
    o.state = "done";
    o.doneAt = now;
  }

  const { user, ...order } = o;
  return { ok: true, order, logistics: null };
};
