const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 绑定到本小程序的微信支付商户号。开通并授权后填在这里（见 README「接入支付」）
const SUB_MCH_ID = "";
// 收支付结果的云函数名
const CALLBACK = "payCallback";
const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");
const fail = (code, msg) => ({ ok: false, code, msg });

// 发起支付：向微信支付统一下单，把 wx.requestPayment 需要的参数返回给小程序端。
// 订单在这里不改状态，付款成功以 payCallback 收到的微信通知为准。
exports.main = async (event) => {
  const { OPENID, ENV } = cloud.getWXContext();
  const { data: o } = await db.collection("orders").doc(event.orderId).get().catch(() => ({ data: null }));
  if (!o || o.user !== OPENID) return fail("NOT_FOUND", "没有找到这笔订单");
  if (o.state === "cancelled") return fail("CLOSED", "订单已关闭，请重新下单");
  if (o.state !== "unpaid") return fail("STATE", "这笔订单已经支付过了");
  const now = Date.now();
  if (o.expireAt < now) {
    await db.collection("orders").doc(o._id).update({ data: { state: "cancelled", closedAt: now } });
    return fail("EXPIRED", "订单超时已关闭，请重新下单");
  }
  const { data: p } = await db.collection("pieces").doc(o.pieceId).get().catch(() => ({ data: null }));
  if (!p || statusOf(p) !== "sale") {
    await db.collection("orders").doc(o._id).update({ data: { state: "cancelled", closedAt: now } });
    return fail("SOLD", "这件作品刚刚售出，订单已关闭");
  }
  if (!SUB_MCH_ID) return fail("PAY_OFF", "支付还没有开通，请稍后再试");

  const res = await cloud.cloudPay.unifiedOrder({
    body: `物相 No.${o.piece.no} ${o.piece.name}`.slice(0, 128),
    outTradeNo: o.no,
    spbillCreateIp: "127.0.0.1",
    subMchId: SUB_MCH_ID,
    totalFee: o.amountFen,
    envId: ENV,
    functionName: CALLBACK,
    nonceStr: Math.random().toString(36).slice(2, 18),
    tradeType: "JSAPI",
    attach: o._id,
  });
  if (!res || res.returnCode !== "SUCCESS" || res.resultCode !== "SUCCESS") {
    const msg = (res && (res.errCodeDes || res.err_code_des || res.returnMsg)) || "微信支付下单失败，请稍后重试";
    console.error("[payOrder] 统一下单失败", o.no, res);
    return fail("PAY_FAIL", msg);
  }
  return { ok: true, payment: res.payment };
};
