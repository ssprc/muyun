// 付款流程：页面只调 pay(orderId)，不关心是演示模式还是真实支付。
const { call } = require("./api");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function requestPayment(params) {
  return new Promise((resolve, reject) => {
    wx.requestPayment({
      ...params,
      success: resolve,
      fail: (err) => {
        const cancelled = /cancel/i.test((err && err.errMsg) || "");
        const e = new Error(cancelled ? "支付已取消" : "支付没有完成");
        e.code = cancelled ? "CANCEL" : "PAY_FAIL";
        reject(e);
      },
    });
  });
}

// 真实支付下，订单状态由微信的支付回调改写，可能比支付界面晚到一两秒，这里轮询等待
async function waitPaid(orderId, tries = 6) {
  for (let i = 0; i < tries; i++) {
    const { order } = await call("getOrder", { orderId });
    if (order.state !== "unpaid") return order;
    await sleep(800);
  }
  const e = new Error("支付结果还在确认，请稍后在订单里查看");
  e.code = "PENDING";
  throw e;
}

/** 付一笔订单，返回付款后的订单。
 * 演示模式下 payOrder 直接把订单置为已付款；真实模式下拉起微信支付，再等支付回调。 */
async function pay(orderId) {
  const res = await call("payOrder", { orderId });
  if (!res.payment) return res.order;
  await requestPayment(res.payment);
  return waitPaid(orderId);
}

module.exports = { pay };
