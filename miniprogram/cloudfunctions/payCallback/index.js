const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 绑定到本小程序的微信支付商户号，和 payOrder 里填的是同一个。没填之前，这里不会把任何订单改成已付款
const SUB_MCH_ID = "";

// 微信支付成功后的回调。必须返回 { errcode: 0 }，否则微信会在两天内反复通知。
// 订单是否付款以这里为准，不相信小程序端。
// 入参也不能信：小程序端同样能直接调这个函数，字段可以随便填。所以入参只用来取订单号，
// 付没付款、付了多少，拿订单号去微信支付查单，以查到的为准。
// 回调入参的字段名官方按 XML 命名列出，这里同时兼容驼峰和下划线两种写法。
const field = (event, camel, snake) => (event[camel] !== undefined ? event[camel] : event[snake]);
const ok = { errcode: 0, errmsg: "" };

// 向微信支付查这笔订单。查不到「已付款」时返回 null，原因写进日志
async function paidOrder(no) {
  if (!SUB_MCH_ID) {
    console.error("[payCallback] 没有配置商户号，忽略", no);
    return null;
  }
  try {
    const q = await cloud.cloudPay.queryOrder({
      subMchId: SUB_MCH_ID,
      outTradeNo: no,
      nonceStr: Math.random().toString(36).slice(2, 18),
    });
    if (q && q.returnCode === "SUCCESS" && q.resultCode === "SUCCESS" && q.tradeState === "SUCCESS") return q;
    console.error("[payCallback] 微信支付没有确认这笔付款，忽略", no, q && q.tradeState);
  } catch (err) {
    console.error("[payCallback] 查单失败，忽略", no, err);
  }
  return null;
}

exports.main = async (event = {}) => {
  try {
    const returnCode = field(event, "returnCode", "return_code");
    const resultCode = field(event, "resultCode", "result_code");
    if (returnCode !== "SUCCESS" || resultCode !== "SUCCESS") return ok;

    const outTradeNo = String(field(event, "outTradeNo", "out_trade_no") || "");
    const { data } = await db.collection("orders").where({ no: outTradeNo }).limit(1).get();
    const o = data[0];
    if (!o) {
      console.error("[payCallback] 找不到订单", outTradeNo);
      return ok;
    }
    // 已经处理过的重复通知，直接回成功
    if (o.state !== "unpaid" && o.state !== "cancelled") return ok;

    // 微信那边查不到已付款：不动订单。回非 0，真的通知微信会再发一次，伪造的调用什么也得不到
    const paid = await paidOrder(o.no);
    if (!paid) return { errcode: -1, errmsg: "not paid" };
    const transactionId = String(paid.transactionId || "");
    const now = Date.now();
    const paidFen = Number(paid.totalFee);

    // 金额以微信查到的为准，对不上说明钱不对：关单，等人工退款
    if (Number.isFinite(paidFen) && paidFen !== o.amountFen) {
      await db.collection("orders").doc(o._id).update({ data: { state: "closed", closedAt: now, transactionId, refundDue: true } });
      console.error("[payCallback] 金额不符，需要退款", o.no, paidFen, o.amountFen);
      return ok;
    }

    // 先锁作品：同一件只能卖给一个人。条件更新保证并发下也只有一个订单能锁上。
    const { stats } = await db
      .collection("pieces")
      .where({ _id: o.pieceId, owner: "", orderId: "" })
      .update({ data: { orderId: o._id } });
    let locked = stats.updated === 1;
    if (!locked) {
      // 上一次通知可能已经替这一单锁过作品，只是没来得及改订单（微信会重发通知）。这里出错就抛出去，让微信再发
      const { data: piece } = await db.collection("pieces").where({ _id: o.pieceId }).limit(1).get();
      locked = piece.length > 0 && piece[0].orderId === o._id;
    }
    if (locked) {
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
