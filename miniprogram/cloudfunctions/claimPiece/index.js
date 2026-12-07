const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const statusOf = (p) => (p.owner ? "claimed" : p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "pendingClaim");
const fail = (code, msg) => ({ ok: false, code, msg });
const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ".");
const digits = (v) => String(v || "").replace(/\D/g, "");

// 认领：先扫先得。条件更新保证同一件不会被两个人同时认领成功
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const no = digits(event.no);
  const code = digits(event.code);
  if (!no || !code) return fail("INVALID", "请输入编号与认领码");

  const { data } = await db.collection("pieces").where({ no }).limit(1).get();
  const piece = data[0];
  if (!piece) return fail("NOT_FOUND", "没有找到这个编号。请核对卡片正面的 4 位数字。");
  if (piece.owner === OPENID) return fail("ALREADY_CLAIMED", `No. ${no} 已在你的展馆中，无需重复认领`);
  if (piece.owner) return fail("ALREADY_CLAIMED", "这件作品已经入藏了。如果它是你的，请联系客服。");
  if (piece.orderId) return fail("SOLD", "这件作品已售出，确认收货后会自动入藏。");
  if (piece.claimCode !== code) return fail("WRONG_CODE", "认领码不对，请核对卡片背面的 4 位数字。");

  const { stats } = await db
    .collection("pieces")
    .where({ _id: piece._id, owner: "", orderId: "" })
    .update({ data: { owner: OPENID, claimedAt: today() } });
  if (stats.updated !== 1) return fail("ALREADY_CLAIMED", "这件作品刚刚被认领，只能查看公开档案");

  const { claimCode, owner, orderId, ...pub } = piece;
  return { ok: true, piece: { ...pub, status: "claimed", mine: true, claimedAt: today() } };
};
