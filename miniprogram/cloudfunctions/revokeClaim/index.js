const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];

// 撤销认领：档案回到等待认领，仅主理人可调
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!ADMIN_OPENIDS.includes(OPENID)) {
    return { ok: false, code: "NO_AUTH", msg: "此微信账号无商家权限" };
  }
  const { stats } = await db
    .collection("pieces")
    .doc(event.id)
    .update({ data: { owner: "", claimedAt: "", orderId: "" } });
  if (stats.updated !== 1) return { ok: false, code: "NOT_FOUND", msg: "撤销失败，请刷新后重试" };
  return { ok: true };
};
