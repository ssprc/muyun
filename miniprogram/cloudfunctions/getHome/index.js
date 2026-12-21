const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 作品状态由数据推出来：claimed 已入藏 → pendingClaim 已认领等商家确认 → sold 已售出 → sale 在售 → hidden 隐藏（下架）
const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");

// 首页：启用的轮播图 + 在售作品。所有人看到的一样。
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const [banners, pieces, series] = await Promise.all([
    db.collection("banners").where({ enabled: true }).orderBy("sort", "asc").limit(20).get(),
    db.collection("pieces").orderBy("no", "asc").limit(1000).get(),
    db.collection("series").field({ name: true }).limit(200).get(),
  ]);
  const names = {};
  series.data.forEach((s) => {
    names[s._id] = s.name;
  });

  const list = pieces.data
    .map((p) => {
      const { claimCode, owner, orderId, claimer, claimAt, ...pub } = p;
      return { ...pub, image: (p.images && p.images[0]) || "", seriesName: names[p.seriesId] || "", status: statusOf(p), mine: owner === OPENID };
    })
    .filter((p) => p.status === "sale");
  // 放到首页首位的那件排最前，其余按编号
  list.sort((a, b) => (Number(!!b.featured) - Number(!!a.featured)) || a.no.localeCompare(b.no));

  return { ok: true, banners: banners.data, pieces: list };
};
