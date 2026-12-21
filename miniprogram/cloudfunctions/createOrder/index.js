const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const PAY_LIMIT = 15 * 60 * 1000; // 未付款订单保留 15 分钟，超时关闭
const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");
const fail = (code, msg) => ({ ok: false, code, msg });
const pad = (n) => String(n).padStart(2, "0");
// 订单里不暴露买家标识
const orderView = ({ user, ...o }) => o;

// 下单：只建订单，不占作品；付款成功时才占（见 payCallback）。地址从买家的地址簿里取，并存一份快照。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const [{ data: p }, { data: a }] = await Promise.all([
    db.collection("pieces").doc(event.pieceId).get().catch(() => ({ data: null })),
    db.collection("addresses").doc(event.addressId).get().catch(() => ({ data: null })),
  ]);
  if (!p) return fail("NOT_FOUND", "没有找到这件作品");
  if (statusOf(p) !== "sale") return fail("SOLD", "这件作品刚刚售出，看看别的吧");
  if (!a || a.user !== OPENID) return fail("INVALID", "请先选择收货地址");

  // 同一件已有未付款的订单时直接复用，不重复下单
  const open = await db
    .collection("orders")
    .where({ user: OPENID, pieceId: p._id, state: "unpaid", expireAt: _.gt(Date.now()) })
    .limit(1)
    .get();
  if (open.data.length) return { ok: true, order: orderView(open.data[0]) };

  // 订单号：WX + 北京时间到秒 + 3 位随机，19 位，微信支付的商户订单号要求 32 位以内
  const ts = Date.now();
  const t = new Date(ts + 8 * 3600 * 1000);
  const no = `WX${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}${pad(Math.floor(Math.random() * 1000)).padStart(3, "0")}`;
  const order = {
    no,
    pieceId: p._id,
    piece: { no: p.no, name: p.name, image: (p.images && p.images[0]) || "", priceFen: p.priceFen },
    amountFen: p.priceFen,
    freightFen: 0,
    addressId: a._id,
    address: { name: a.name, phone: a.phone, region: a.region.join(" "), detail: a.detail },
    state: "unpaid",
    user: OPENID,
    placedAt: ts,
    expireAt: ts + PAY_LIMIT,
    paidAt: 0,
    shippedAt: 0,
    doneAt: 0,
    closedAt: 0,
    ship: null,
  };
  const { _id } = await db.collection("orders").add({ data: order });
  return { ok: true, order: orderView({ _id, ...order }) };
};
