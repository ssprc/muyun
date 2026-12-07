const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const ADMIN_OPENIDS = ["在此填入主理人的openid"];

// 商家订单列表：全部买家的订单，仅主理人可调
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  if (!ADMIN_OPENIDS.includes(OPENID)) {
    return { ok: false, code: "NO_AUTH", msg: "此微信账号无商家权限" };
  }
  const { data } = await db.collection("orders").orderBy("placedAt", "desc").limit(500).get();
  return { ok: true, orders: data.map(({ user, ...o }) => o) };
};
