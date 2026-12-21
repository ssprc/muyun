const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");
const fail = (code, msg) => ({ ok: false, code, msg });
const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ".");
const digits = (v) => String(v || "").replace(/\D/g, "");
const CLAIM_MAX_PENDING = 0; // 每人同时待确认的认领上限，0 表示不限；出现滥用再开

// 认领有两条路，按参数区分：
//   { pieceId, name? }  在售作品详情页点「认领此件」：只登记认领人（claimer），付款和发货在线下完成，商家确认后才入藏。
//                       name 是可选的署名，填了就存成认领人的昵称，商家在待确认列表里靠它对上人。
//   { no, code }        凭档案卡上的编号和认领码直接入藏。入口暂时隐藏，代码保留。
// 两条路都先扫先得：条件更新保证同一件不会被两个人同时认领成功。
// 「认领此件」按人限数（CLAIM_MAX_PENDING）：商家确认或撤销后名额释放。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const d = event || {};

  if (d.pieceId) {
    const name = String(d.name || "").trim().slice(0, 20);
    const { data: p } = await db.collection("pieces").doc(d.pieceId).get().catch(() => ({ data: null }));
    if (!p || statusOf(p) === "hidden") return fail("NOT_FOUND", "没有找到这件作品");
    if (p.owner === OPENID) return fail("ALREADY_CLAIMED", `No. ${p.no} 已在你的展馆中，无需重复认领`);
    if (p.owner) return fail("ALREADY_CLAIMED", "这件作品已经入藏了。如果它是你的，请联系客服。");
    if (p.claimer === OPENID) return fail("ALREADY_CLAIMED", "你已认领这件作品，等商家确认就好");
    if (p.claimer) return fail("ALREADY_CLAIMED", "这件作品已被认领，只能查看");
    if (p.soldAt || p.orderId) return fail("SOLD", "这件作品已售出");

    // 这一件能认领，再看这个人手里的待确认认领有没有到上限（常量为 0 时不查）
    if (CLAIM_MAX_PENDING > 0) {
      const { total } = await db.collection("pieces").where({ claimer: OPENID, owner: "" }).count();
      if (total >= CLAIM_MAX_PENDING) return fail("LIMIT", `你同时最多认领 ${CLAIM_MAX_PENDING} 件，等商家确认后再认领别的`);
    }

    // 只写在售、没人认领、没有主人的那一件：两个人同时点，只有一个人写得进去
    const { stats } = await db
      .collection("pieces")
      .where({ _id: p._id, owner: "", claimer: "", onSale: true })
      .update({ data: { claimer: OPENID, claimAt: Date.now() } });
    if (stats.updated !== 1) return fail("ALREADY_CLAIMED", "这件作品刚刚被认领，只能查看。");

    // 署名存成认领人的昵称；用户还没有档案时先建一条
    if (name) {
      const { data: u } = await db.collection("users").doc(OPENID).get().catch(() => ({ data: null }));
      if (u) await db.collection("users").doc(OPENID).update({ data: { nickName: name } });
      else await db.collection("users").add({ data: { _id: OPENID, nickName: name, avatarUrl: "", phone: "", createdAt: Date.now() } });
    }

    const { claimCode, owner, orderId, ...pub } = p;
    return { ok: true, piece: { ...pub, status: "pendingClaim", mine: false, myClaim: true, claimer: OPENID, claimAt: Date.now() } };
  }

  // 凭档案卡认领：直接入藏
  const no = digits(d.no);
  const code = digits(d.code);
  if (!no || !code) return fail("INVALID", "请输入编号与认领码");

  const { data } = await db.collection("pieces").where({ no }).limit(1).get();
  const piece = data[0];
  if (!piece) return fail("NOT_FOUND", "没有找到这个编号。请核对卡片正面的 4 位数字。");
  if (piece.owner === OPENID) return fail("ALREADY_CLAIMED", `No. ${no} 已在你的展馆中，无需重复认领`);
  if (piece.owner) return fail("ALREADY_CLAIMED", "这件作品已经入藏了。如果它是你的，请联系客服。");
  if (piece.claimer) return fail("ALREADY_CLAIMED", "这件作品已被认领，只能查看公开档案。");
  if (piece.orderId) return fail("SOLD", "这件作品已售出，确认收货后会自动入藏。");
  if (piece.claimCode !== code) return fail("WRONG_CODE", "认领码不对，请核对卡片背面的 4 位数字。");

  const { stats } = await db
    .collection("pieces")
    .where({ _id: piece._id, owner: "", orderId: "", claimer: "" })
    .update({ data: { owner: OPENID, claimedAt: today() } });
  if (stats.updated !== 1) return fail("ALREADY_CLAIMED", "这件作品刚刚被认领，只能查看公开档案");

  const { claimCode, owner, orderId, ...pub } = piece;
  return { ok: true, piece: { ...pub, status: "claimed", mine: true, myClaim: false, claimedAt: today() } };
};
