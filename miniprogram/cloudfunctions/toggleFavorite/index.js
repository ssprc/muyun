const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 收藏 / 取消收藏一件作品。已经收藏就取消，没收藏就收藏。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const found = await db.collection("favorites").where({ user: OPENID, pieceId: event.pieceId }).limit(1).get();
  if (found.data.length) {
    await db.collection("favorites").doc(found.data[0]._id).remove();
    return { ok: true, favorited: false };
  }
  await db.collection("favorites").add({ data: { user: OPENID, pieceId: event.pieceId, createdAt: Date.now() } });
  return { ok: true, favorited: true };
};
