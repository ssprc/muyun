const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const fail = (code, msg) => ({ ok: false, code, msg });

// 改自己的资料：昵称、头像（头像先由小程序端传到云存储，这里只存 fileID）。没有记录就建一条。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const patch = { updatedAt: Date.now() };
  if (event.nickName !== undefined) {
    const name = String(event.nickName).trim().slice(0, 20);
    if (!name) return fail("INVALID", "昵称不能为空");
    patch.nickName = name;
  }
  if (event.avatarUrl) patch.avatarUrl = String(event.avatarUrl);
  if (Object.keys(patch).length === 1) return fail("INVALID", "没有要改的内容");

  const ref = db.collection("users").doc(OPENID);
  const { data } = await ref.get().catch(() => ({ data: null }));
  // 读回来的文档带着 _id，写入的内容里不要带它
  const { _id, ...prev } = data || {};
  const next = { nickName: "", avatarUrl: "", phone: "", phoneBoundAt: 0, createdAt: Date.now(), ...prev, ...patch };
  await ref.set({ data: next });
  return { ok: true, user: next };
};
