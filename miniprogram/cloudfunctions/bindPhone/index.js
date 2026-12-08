const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const fail = (code, msg) => ({ ok: false, code, msg });

// 绑定手机号：小程序端「手机号快速验证」按钮拿到 code，这里拿 code 去微信换号码。
// 这个能力要求已认证的非个人主体，每个小程序有 1000 次免费额度，之后每次成功 0.03 元。
// 换号码的接口需要在云开发控制台给这个云函数配置权限（见同目录的 config.json）。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!event.code) return fail("INVALID", "没有拿到授权，请重新点击");

  let phone = "";
  try {
    const res = await cloud.openapi.phonenumber.getPhoneNumber({ code: event.code });
    phone = res && res.phoneInfo ? res.phoneInfo.phoneNumber : "";
  } catch (err) {
    console.error("[bindPhone] 换取手机号失败", err);
    return fail("PHONE", (err && err.errMsg) || "微信没有返回手机号，请稍后再试");
  }
  if (!phone) return fail("PHONE", "微信没有返回手机号，请稍后再试");

  const ref = db.collection("users").doc(OPENID);
  const { data } = await ref.get().catch(() => ({ data: null }));
  // 读回来的文档带着 _id，写入的内容里不要带它
  const { _id, ...prev } = data || {};
  const next = {
    nickName: "",
    avatarUrl: "",
    createdAt: Date.now(),
    ...prev,
    phone,
    phoneBoundAt: Date.now(),
    updatedAt: Date.now(),
  };
  await ref.set({ data: next });
  return { ok: true, user: next };
};
