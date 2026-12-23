const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];
const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");

// 作品详情：公开信息任何人可见；认领码仅主理人可见，认领人（claimer）只回给认领人本人和主理人。
// 下架的作品（隐藏）按没找到返回。顺带告诉前端：属于哪个系列、是否已收藏、同系列还有哪些作品。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const { data: p } = await db.collection("pieces").doc(event.id).get().catch(() => ({ data: null }));
  if (!p || statusOf(p) === "hidden") return { ok: false, code: "NOT_FOUND", msg: "没有找到这件作品" };
  const isAdmin = ADMIN_OPENIDS.includes(OPENID);

  const [{ data: seriesDoc }, { data: same }, { data: fav }] = await Promise.all([
    db.collection("series").doc(p.seriesId).field({ name: true, family: true, intro: true }).get().catch(() => ({ data: null })),
    db.collection("pieces").where({ seriesId: p.seriesId, _id: _.neq(p._id) }).orderBy("no", "asc").limit(20).get(),
    db.collection("favorites").where({ user: OPENID, pieceId: p._id }).limit(1).get(),
  ]);
  const seriesName = seriesDoc ? seriesDoc.name : "";
  const pub = (x) => {
    const { claimCode, owner, orderId, claimer, claimAt, ...rest } = x;
    return { ...rest, image: (x.images && x.images[0]) || "", seriesName, status: statusOf(x), mine: owner === OPENID, myClaim: claimer === OPENID };
  };

  const piece = pub(p);
  // 认领人的 openid 和认领时间：认领人本人看自己的没关系，商家要靠它处理认领；其他人看不到
  if (isAdmin || p.claimer === OPENID) {
    piece.claimer = p.claimer || "";
    piece.claimAt = p.claimAt || "";
  }
  if (isAdmin) piece.claimCode = p.claimCode;
  // 已入藏的展签带「藏家署名 · 入藏日期」：署名是主人的昵称，公开可见，不带微信身份。主人没设昵称就是空串
  if (p.owner) {
    const { data: ownerDoc } = await db.collection("users").doc(p.owner).field({ nickName: true }).get().catch(() => ({ data: null }));
    piece.ownerName = (ownerDoc && ownerDoc.nickName) || "";
  }

  // 同款的其他单件里不摆下架的。多取几件再筛，免得下架的把名额占了
  return {
    ok: true,
    piece,
    favorited: fav.length > 0,
    sameSeries: same.filter((x) => statusOf(x) !== "hidden").slice(0, 4).map(pub),
  };
};
