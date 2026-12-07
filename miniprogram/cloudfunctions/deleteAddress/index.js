const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 删除一条地址，只能删自己的。删掉的是默认地址时，把剩下的第一条设为默认。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const col = db.collection("addresses");
  const { data } = await col.doc(event.id).get().catch(() => ({ data: null }));
  if (!data || data.user !== OPENID) return { ok: false, code: "NOT_FOUND", msg: "没有找到这个地址" };

  await col.doc(event.id).remove();
  const { data: rest } = await col.where({ user: OPENID }).orderBy("createdAt", "desc").limit(50).get();
  if (data.isDefault && rest.length) {
    await col.doc(rest[0]._id).update({ data: { isDefault: true } });
    rest[0].isDefault = true;
  }
  return { ok: true, addresses: rest };
};
