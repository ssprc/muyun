const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 我的资料：头像、昵称、手机号。_id 直接用 openid，一个用户一条。
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const { data } = await db.collection("users").doc(OPENID).get().catch(() => ({ data: null }));
  const user = {
    nickName: "",
    avatarUrl: "",
    phone: "",
    phoneBoundAt: 0,
    createdAt: Date.now(),
    ...(data || {}),
  };
  return { ok: true, user };
};
