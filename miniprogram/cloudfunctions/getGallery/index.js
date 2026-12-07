const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const statusOf = (p) => (p.owner ? "claimed" : p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "pendingClaim");

// 我的展馆：当前微信用户已入藏的全部作品
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const [{ data }, { data: series }] = await Promise.all([
    db.collection("pieces").where({ owner: OPENID }).orderBy("no", "asc").limit(500).get(),
    db.collection("series").field({ name: true }).limit(200).get(),
  ]);
  const names = {};
  series.forEach((s) => {
    names[s._id] = s.name;
  });
  // 买家视角不返回认领码、主人、订单号
  const pieces = data.map((p) => {
    const { claimCode, owner, orderId, ...pub } = p;
    return { ...pub, image: (p.images && p.images[0]) || "", seriesName: names[p.seriesId] || "", status: statusOf(p), mine: true };
  });
  return { ok: true, pieces };
};
