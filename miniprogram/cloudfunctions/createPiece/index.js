const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];
const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ".");
const fail = (code, msg) => ({ ok: false, code, msg });
const code4 = () => String(Math.floor(1000 + Math.random() * 9000));
const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
// 生产日期的写法和入档日期一样：2026.12.15
const MADE_ON = /^\d{4}\.\d{2}\.\d{2}$/;
// 溯源码：品类码-材质码-年月日-当天第几件，各段是字母或数字。手填的也按这个格式查
const TRACE = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
// 品类码、材质码：1 到 4 位字母或数字
const SHORT_CODE = /^[A-Za-z0-9]{1,4}$/;

// 溯源码最后一段是数字的话，它就是当天的序号
const seqOf = (code) => {
  const m = /-(\d+)$/.exec(code || "");
  return m ? Number(m[1]) : 0;
};

// 新建档案：编号自增、认领码随机，仅主理人可调。
// images 是云存储 fileID 数组，第 1 张是正面，第 2 张是反面。
// 材质从材质库里选（materialId），名称同步写到 material 上。
// 溯源码：商家填了就查格式和重复，没填就按规则生成「品类码-材质码-年月日-当天第几件」，第几件是这天全部作品一起数。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!ADMIN_OPENIDS.includes(OPENID)) {
    return fail("NO_AUTH", "此微信账号无商家权限");
  }
  for (const key of ["name", "seriesId", "highlight"]) {
    if (!event[key]) return fail("INVALID", `缺少必填字段 ${key}`);
  }
  const images = Array.isArray(event.images) ? event.images.filter(Boolean) : [];
  if (!images.length) return fail("INVALID", "请至少上传一张作品图");
  const { data: series } = await db.collection("series").doc(event.seriesId).get().catch(() => ({ data: null }));
  if (!series) return fail("INVALID", "请选择器型");

  // 旧版本的小程序只传材质名称，也认
  const { data: material } = event.materialId ? await db.collection("materials").doc(event.materialId).get().catch(() => ({ data: null })) : { data: null };
  if (event.materialId && !material) return fail("INVALID", "请选择材质");
  const materialName = material ? material.name : text(event.material, 12);
  if (!materialName) return fail("INVALID", "请选择材质");

  if (event.madeOn && !MADE_ON.test(event.madeOn)) return fail("INVALID", "生产日期的格式不对");
  const madeOn = event.madeOn || today();

  let traceCode = text(event.traceCode, 32);
  let seqOfDay = 0;
  if (traceCode) {
    if (!TRACE.test(traceCode) || traceCode.length < 4) return fail("INVALID", "溯源码只能是字母、数字和短横线，4 到 32 位");
    const used = await db.collection("pieces").where({ traceCode }).limit(1).get();
    if (used.data.length) return fail("INVALID", `这个溯源码已经被 No. ${used.data[0].no} 用了`);
    seqOfDay = seqOf(traceCode);
  } else {
    // 当天已有几件，再加一
    const day = madeOn.replace(/\D/g, "").slice(2);
    const { total } = await db.collection("pieces").where({ madeOn }).count().catch(() => ({ total: 0 }));
    if (day.length === 6 && SHORT_CODE.test(series.code || "") && SHORT_CODE.test(material ? material.code || "" : "")) {
      traceCode = `${series.code}-${material.code}-${day}-${String(total + 1).padStart(2, "0")}`;
      seqOfDay = total + 1;
    }
  }

  const onSale = !!event.onSale;
  const priceFen = onSale ? Math.round(Number(event.priceFen) || 0) : 0;
  if (onSale && priceFen <= 0) return fail("INVALID", "上架出售的作品请填写价格");

  const latest = await db.collection("pieces").orderBy("no", "desc").limit(1).get();
  const maxNo = latest.data.length ? parseInt(latest.data[0].no, 10) || 0 : 0;

  // 首页首位同一时间只有一件
  if (event.featured) {
    await db.collection("pieces").where({ featured: true }).update({ data: { featured: false } });
  }

  const piece = {
    no: String(maxNo + 1).padStart(4, "0"),
    seriesId: event.seriesId,
    name: event.name,
    materialId: material ? material._id : "",
    material: materialName,
    size: event.size || "—",
    weight: event.weight || "—",
    craft: event.craft || "手工制作",
    highlight: event.highlight,
    story: event.story || event.highlight,
    images,
    featured: !!event.featured,
    onSale,
    priceFen,
    archivedAt: today(),
    madeOn,
    traceCode,
    seqOfDay,
    claimCode: code4(),
    owner: "",
    claimedAt: "",
    orderId: "",
    claimer: "",
    claimAt: "",
    soldAt: "",
  };

  const { _id } = await db.collection("pieces").add({ data: piece });
  return { ok: true, piece: { _id, ...piece, image: images[0], seriesName: series.name, status: onSale ? "sale" : "hidden" } };
};
