const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 作品状态由数据推出来：claimed 已入藏 → sold 已售出待发货 → sale 在售 → pendingClaim 线下已售等待认领
const statusOf = (p) => (p.owner ? "claimed" : p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "pendingClaim");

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
      const { claimCode, owner, orderId, ...pub } = p;
      return { ...pub, image: (p.images && p.images[0]) || "", seriesName: names[p.seriesId] || "", status: statusOf(p), mine: owner === OPENID };
    })
    .filter((p) => p.status === "sale");
  // 放到首页首位的那件排最前，其余按编号
  list.sort((a, b) => (Number(!!b.featured) - Number(!!a.featured)) || a.no.localeCompare(b.no));

  return { ok: true, banners: banners.data, pieces: list };
};
