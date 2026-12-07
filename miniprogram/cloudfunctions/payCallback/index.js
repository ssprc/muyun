const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 微信支付成功后的回调。必须返回 { errcode: 0 }，否则微信会在两天内反复通知。
// 订单是否付款以这里为准，不相信小程序端。
// 回调入参的字段名官方按 XML 命名列出，这里同时兼容驼峰和下划线两种写法。
const field = (event, camel, snake) => (event[camel] !== undefined ? event[camel] : event[snake]);
const ok = { errcode: 0, errmsg: "" };

exports.main = async (event) => {
  try {
    const returnCode = field(event, "returnCode", "return_code");
    const resultCode = field(event, "resultCode", "result_code");
    if (returnCode !== "SUCCESS" || resultCode !== "SUCCESS") return ok;

    const outTradeNo = field(event, "outTradeNo", "out_trade_no");
    const totalFee = Number(field(event, "totalFee", "total_fee"));
    const transactionId = String(field(event, "transactionId", "transaction_id") || "");
    const { data } = await db.collection("orders").where({ no: outTradeNo }).limit(1).get();
    const o = data[0];
    if (!o) {
      console.error("[payCallback] 找不到订单", outTradeNo);
      return ok;
    }
    // 已经处理过的重复通知，直接回成功
    if (o.state !== "unpaid" && o.state !== "cancelled") return ok;

    const now = Date.now();
    if (totalFee !== o.amountFen) {
      await db.collection("orders").doc(o._id).update({ data: { state: "closed", closedAt: now, transactionId, refundDue: true } });
      console.error("[payCallback] 金额不符，需要退款", o.no, totalFee, o.amountFen);
      return ok;
    }

    // 先锁作品：同一件只能卖给一个人。条件更新保证并发下也只有一个订单能锁上。
    const { stats } = await db
      .collection("pieces")
      .where({ _id: o.pieceId, owner: "", orderId: "" })
      .update({ data: { orderId: o._id } });
    if (stats.updated === 1) {
      await db.collection("orders").doc(o._id).update({ data: { state: "toShip", paidAt: now, transactionId } });
    } else {
      // 钱收了但作品已经不在（被认领等）：关单，等人工退款
      await db.collection("orders").doc(o._id).update({ data: { state: "closed", closedAt: now, transactionId, refundDue: true } });
      console.error("[payCallback] 作品已不可售，需要退款", o.no);
    }
    return ok;
  } catch (err) {
    // 出错时回非 0，让微信稍后再通知
    console.error("[payCallback]", err);
    return { errcode: -1, errmsg: String((err && err.message) || err) };
  }
};
