const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 我的资料：头像、昵称、手机号。_id 直接用 openid，一个用户一条。
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const { data } = await db.collection("users").doc(OPENID).get().catch(() => ({ data: null }));
  // 读回来的文档带着 _id（就是 openid），买家不需要看到它
  const { _id, ...saved } = data || {};
  const user = {
    nickName: "",
    avatarUrl: "",
    phone: "",
    phoneBoundAt: 0,
    createdAt: Date.now(),
    ...saved,
  };
  return { ok: true, user };
};
