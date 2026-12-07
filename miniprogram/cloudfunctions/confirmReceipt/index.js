const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 确认收货：订单完成，作品归到买家名下（入藏）。只能确认自己的、已发货的订单。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const { data: o } = await db.collection("orders").doc(event.orderId).get().catch(() => ({ data: null }));
  if (!o || o.user !== OPENID) return { ok: false, code: "NOT_FOUND", msg: "没有找到这笔订单" };
  if (o.state !== "shipped") return { ok: false, code: "STATE", msg: "订单还没有发货" };

  const now = Date.now();
  const { stats } = await db.collection("orders").where({ _id: o._id, state: "shipped" }).update({ data: { state: "done", doneAt: now } });
  if (stats.updated !== 1) return { ok: false, code: "STATE", msg: "订单状态刚发生变化，请刷新" };
  const claimedAt = new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ".");
  await db.collection("pieces").where({ _id: o.pieceId, owner: "" }).update({ data: { owner: OPENID, claimedAt } });

  const { user, ...order } = o;
  return { ok: true, order: { ...order, state: "done", doneAt: now } };
};
