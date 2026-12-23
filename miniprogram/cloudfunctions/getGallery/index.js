const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");

// 我的展馆：当前微信用户已入藏的全部作品，外加「认领中」——已经认领、等商家确认的那几件
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const [{ data }, { data: claiming }, { data: series }] = await Promise.all([
    db.collection("pieces").where({ owner: OPENID }).orderBy("no", "asc").limit(500).get(),
    db.collection("pieces").where({ claimer: OPENID, owner: "" }).orderBy("claimAt", "desc").limit(100).get().catch(() => ({ data: [] })),
    db.collection("series").field({ name: true }).limit(200).get(),
  ]);
  const names = {};
  series.forEach((s) => {
    names[s._id] = s.name;
  });
  // 买家视角不返回认领码、主人、订单号、认领人 openid。myClaim 给卡片用：自己认领的显示「待商家确认」
  const view = (p) => {
    const { claimCode, owner, orderId, claimer, claimAt, ...pub } = p;
    return { ...pub, image: (p.images && p.images[0]) || "", seriesName: names[p.seriesId] || "", status: statusOf(p), mine: true, myClaim: claimer === OPENID };
  };
  return { ok: true, pieces: data.map(view), claiming: claiming.map(view) };
};
