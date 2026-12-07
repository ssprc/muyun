const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 取消订单：只有未付款的订单能取消；取消不锁作品，所以没有别的要处理
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const { stats } = await db
    .collection("orders")
    .where({ _id: event.orderId, user: OPENID, state: "unpaid" })
    .update({ data: { state: "cancelled", closedAt: Date.now() } });
  if (stats.updated !== 1) return { ok: false, code: "STATE", msg: "这笔订单不能取消" };
  const { data } = await db.collection("orders").doc(event.orderId).get();
  const { user, ...order } = data;
  return { ok: true, order };
};
