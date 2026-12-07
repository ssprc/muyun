const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 我的地址簿：默认地址排最前，其余按新建时间倒序
exports.main = async () => {
  const { OPENID } = cloud.getWXContext();
  const { data } = await db.collection("addresses").where({ user: OPENID }).orderBy("createdAt", "desc").limit(50).get();
  const addresses = data.slice().sort((a, b) => Number(!!b.isDefault) - Number(!!a.isDefault));
  return { ok: true, addresses };
};
