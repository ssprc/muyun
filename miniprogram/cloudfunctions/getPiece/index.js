const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];
const statusOf = (p) => (p.owner ? "claimed" : p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "pendingClaim");

// 作品详情：公开信息任何人可见，认领码仅主理人可见。
// 顺带告诉前端：属于哪个系列、是否已收藏、同系列还有哪些作品。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const { data: p } = await db.collection("pieces").doc(event.id).get().catch(() => ({ data: null }));
  if (!p) return { ok: false, code: "NOT_FOUND", msg: "没有找到这件作品" };

  const [{ data: seriesDoc }, { data: same }, { data: fav }] = await Promise.all([
    db.collection("series").doc(p.seriesId).field({ name: true, family: true, intro: true }).get().catch(() => ({ data: null })),
    db.collection("pieces").where({ seriesId: p.seriesId, _id: _.neq(p._id) }).orderBy("no", "asc").limit(4).get(),
    db.collection("favorites").where({ user: OPENID, pieceId: p._id }).limit(1).get(),
  ]);
  const seriesName = seriesDoc ? seriesDoc.name : "";
  const pub = (x) => {
    const { claimCode, owner, orderId, ...rest } = x;
    return { ...rest, image: (x.images && x.images[0]) || "", seriesName, status: statusOf(x), mine: owner === OPENID };
  };

  return {
    ok: true,
    piece: ADMIN_OPENIDS.includes(OPENID) ? { ...pub(p), claimCode: p.claimCode } : pub(p),
    favorited: fav.length > 0,
    sameSeries: same.map(pub),
  };
};
