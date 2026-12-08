const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];
const statusOf = (p) => (p.owner ? "claimed" : p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "pendingClaim");

// 商家作品列表：全量字段（含认领码）加推算出的状态、系列名，仅主理人可调
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  if (!ADMIN_OPENIDS.includes(OPENID)) {
    return { ok: false, code: "NO_AUTH", msg: "此微信账号无商家权限" };
  }
  const [{ data }, { data: series }] = await Promise.all([
    db.collection("pieces").orderBy("no", "asc").limit(1000).get(),
    db.collection("series").field({ name: true }).limit(200).get(),
  ]);
  const names = {};
  series.forEach((s) => {
    names[s._id] = s.name;
  });
  return {
    ok: true,
    pieces: data.map((p) => ({ ...p, image: (p.images && p.images[0]) || "", seriesName: names[p.seriesId] || "", status: statusOf(p) })),
  };
};
