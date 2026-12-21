const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");

// 商品收藏列表：最近收藏的在前
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const { data: favs } = await db.collection("favorites").where({ user: OPENID }).orderBy("createdAt", "desc").limit(200).get();
  if (!favs.length) return { ok: true, pieces: [] };
  const { data: pieces } = await db.collection("pieces").where({ _id: _.in(favs.map((f) => f.pieceId)) }).limit(200).get();
  const byId = {};
  pieces.forEach((p) => {
    byId[p._id] = p;
  });
  const list = favs
    .map((f) => byId[f.pieceId])
    .filter(Boolean)
    .map((p) => {
      const { claimCode, owner, orderId, claimer, claimAt, ...pub } = p;
      return { ...pub, image: (p.images && p.images[0]) || "", status: statusOf(p), mine: owner === OPENID };
    });
  return { ok: true, pieces: list };
};
