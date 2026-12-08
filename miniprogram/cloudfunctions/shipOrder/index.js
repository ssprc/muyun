const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];

// 发货 / 修改快递单号：仅主理人可调。待发货的订单发货后进入待收货。
// TODO 接入「小程序发货信息管理服务」：发货后要把快递信息录入微信，否则订单款项不能结算
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!ADMIN_OPENIDS.includes(OPENID)) {
    return { ok: false, code: "NO_AUTH", msg: "此微信账号无商家权限" };
  }
  const { data: o } = await db.collection("orders").doc(event.orderId).get().catch(() => ({ data: null }));
  if (!o) return { ok: false, code: "NOT_FOUND", msg: "没有找到这笔订单" };
  if (o.state !== "toShip" && o.state !== "shipped") return { ok: false, code: "STATE", msg: "这笔订单不在待发货状态" };

  const carrier = String(event.carrier || "").trim();
  const no = String(event.trackingNo || "").trim();
  if (!carrier || !no) return { ok: false, code: "INVALID", msg: "请填写快递公司和单号" };

  const now = Date.now();
  const patch = { state: "shipped", ship: { carrier, no } };
  if (o.state === "toShip") patch.shippedAt = now;
  await db.collection("orders").doc(o._id).update({ data: patch });

  const { user, ...order } = o;
  return { ok: true, order: { ...order, ...patch } };
};
