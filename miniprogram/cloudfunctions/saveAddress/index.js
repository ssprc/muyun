const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const fail = (code, msg) => ({ ok: false, code, msg });

// 新建（不带 id）或编辑（带 id）一条地址，只能动自己的。设为默认时把其余的默认去掉。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  const a = event.address || {};
  const name = String(a.name || "").trim();
  const phone = String(a.phone || "").replace(/\D/g, "");
  const region = Array.isArray(a.region) ? a.region.slice(0, 3).map(String) : [];
  const detail = String(a.detail || "").trim();
  if (!name) return fail("INVALID", "请填写收件人");
  if (!/^1\d{10}$/.test(phone)) return fail("INVALID", "请填写 11 位手机号");
  if (region.length !== 3) return fail("INVALID", "请填写省、市、区");
  if (!detail) return fail("INVALID", "请填写街道和门牌号");

  const col = db.collection("addresses");
  const now = Date.now();
  const record = { name, phone, region, detail, isDefault: !!a.isDefault, updatedAt: now };
  let id = event.id;

  if (id) {
    const { data: old } = await col.doc(id).get().catch(() => ({ data: null }));
    if (!old || old.user !== OPENID) return fail("NOT_FOUND", "没有找到这个地址");
    await col.doc(id).update({ data: record });
  } else {
    // 第一条地址自动成为默认
    const { total } = await col.where({ user: OPENID }).count();
    if (total === 0) record.isDefault = true;
    id = (await col.add({ data: Object.assign({ user: OPENID, createdAt: now }, record) }))._id;
  }

  if (record.isDefault) {
    await col.where({ user: OPENID, _id: db.command.neq(id), isDefault: true }).update({ data: { isDefault: false } });
  }
  const { data: addresses } = await col.where({ user: OPENID }).orderBy("createdAt", "desc").limit(50).get();
  return { ok: true, id, addresses };
};
