// 商家的目录管理：系列（families）、材质（materials）、器型（series）的增改删和排序，首页轮播图（banners）的管理，外加溯源码预览。仅主理人可调。
// 界面上的叫法分三层：系列是最上面的分组（红木×文玩），器型是一个款（龟背竹杯垫，数据里的 series，买家端叫「系列」），再往下是作品（pieces）。
// 一个函数管这几样，action 区分做哪件事：
//   list           全部读出来，工作台的几个页面和新建档案的选择器都用它
//   saveFamily     { id?, name }          新建或改名
//   sortFamilies   { ids }                按这个顺序排
//   removeFamily   { id }                 系列下还有器型时不能删
//   saveMaterial   { id?, name, code }    新建，或改名、改材质码
//   removeMaterial { id }                 有作品在用、或有器型把它列为可定制时不能删
//   saveSeries     { id?, name, familyId, code, intro, story, cover, listed, custom, customMaterialIds }
//   removeSeries   { id }                 器型下还有作品时不能删
//   listBanners    首页轮播图全部读出来，按 sort 排，带上跳转目标的名字（linkName）
//   saveBanner     { id?, image, title, subtitle, linkType, linkId, enabled }   新建或编辑，新加的排到末尾
//   sortBanners    { ids }                按这个顺序排
//   removeBanner   { id }                 删掉这一张，顺手把云存储里的图也删了
//   trace          { seriesId, materialId, madeOn, excludeId? }   按规则算出下一个溯源码
// 溯源码的规则是「品类码-材质码-年月日-当天第几件」，第几件是这天全部作品一起数。
//
// list 会顺手把新结构补齐（可以重复跑，已有的不动）：建 families、materials 两个集合；
// 材质库是空的，就把已有作品用到的材质录进去；给没有品类码的器型补一个占位码。系列要商家自己建。
const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];
const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");
const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ".");
const fail = (code, msg) => ({ ok: false, code, msg });
// 生产日期的写法和入档日期一样：2026.12.15
const MADE_ON = /^\d{4}\.\d{2}\.\d{2}$/;
// 品类码、材质码：1 到 4 位字母或数字
const SHORT_CODE = /^[A-Za-z0-9]{1,4}$/;
// 轮播图点进去的去处：器型（series）、某件作品（piece），或者不跳
const LINK_TYPES = ["none", "series", "piece"];
const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const bySort = (a, b) => (a.sort || 0) - (b.sort || 0);
const yuan = (fen) => {
  const n = Math.round(fen);
  return n % 100 ? `${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0").replace(/0$/, "")}` : String(Math.floor(n / 100));
};

// 读一个集合。集合还没建时数据库会报错，这里当成空的
async function all(collection) {
  try {
    const { data } = await db.collection(collection).limit(1000).get();
    return data;
  } catch (e) {
    return [];
  }
}

const familyList = (families, series) =>
  families.slice().sort(bySort).map((f) => ({ ...f, productCount: series.filter((s) => s.familyId === f._id).length }));

const materialList = (materials, series, pieces) =>
  materials.slice().sort(bySort).map((m) => ({
    ...m,
    pieceCount: pieces.filter((p) => (p.materialId || "") === m._id).length,
    customCount: series.filter((s) => (s.customMaterialIds || []).includes(m._id)).length,
  }));

// 器型给页面用的附加字段：所属系列、可定制的材质名。件数和价格区间从作品里算，件数不含下架的（和 getSeries、getSeriesDetail 一个口径）
function publicSeries(families, materials, pieces, s) {
  const mine = pieces.filter((p) => p.seriesId === s._id).map((p) => ({ ...p, status: statusOf(p) }));
  const sale = mine.filter((p) => p.status === "sale");
  const prices = sale.map((p) => p.priceFen);
  const low = prices.length ? Math.min(...prices) : 0;
  const high = prices.length ? Math.max(...prices) : 0;
  const family = families.find((f) => f._id === s.familyId);
  const ids = s.customMaterialIds || [];
  return {
    ...s,
    familyName: family ? family.name : "",
    customMaterials: ids.map((id) => (materials.find((m) => m._id === id) || {}).name).filter(Boolean),
    pieceCount: mine.filter((p) => p.status !== "hidden").length,
    onSaleCount: sale.length,
    collectedCount: mine.filter((p) => p.status === "claimed").length,
    priceText: prices.length ? (low === high ? `¥${yuan(low)}` : `¥${yuan(low)}–¥${yuan(high)}`) : "",
  };
}

// 按规则算下一个溯源码。器型没有品类码、材质没有材质码时算不出来，返回空串
function nextTrace(series, material, madeOn, count) {
  const day = String(madeOn || "").replace(/\D/g, "").slice(2);
  if (!series || !material || !SHORT_CODE.test(series.code || "") || !SHORT_CODE.test(material.code || "") || day.length !== 6) return "";
  return `${series.code}-${material.code}-${day}-${String(count + 1).padStart(2, "0")}`;
}

// 轮播图给页面用的附加字段：跳转目标的名字。目标已经删了就是空串，页面上提示重新选
const bannerList = (banners, series, pieces) =>
  banners.slice().sort(bySort).map((b) => ({
    ...b,
    linkName: b.linkType === "series" ? (series.find((s) => s._id === b.linkId) || {}).name || "" : b.linkType === "piece" ? (pieces.find((p) => p._id === b.linkId) || {}).name || "" : "",
  }));

// 云存储里的图顺手删掉。不是云存储的路径（包里的演示图）、或者文件已经不在了，都不算错
const dropFile = (fileID) => (fileID && fileID.indexOf("cloud://") === 0 ? cloud.deleteFile({ fileList: [fileID] }).catch(() => null) : null);

// 把新结构补齐。可以重复跑：已有的不动
async function ensureCatalog() {
  for (const name of ["families", "materials"]) {
    try {
      await db.createCollection(name);
    } catch (e) {
      // 已经有了
    }
  }
  const [materials, pieces, series] = await Promise.all([all("materials"), all("pieces"), all("series")]);
  if (!materials.length) {
    // 已有作品用到的材质，按第一次出现的顺序录进材质库。材质码先给 M1、M2…，商家以后可以改
    const names = [];
    pieces.forEach((p) => {
      if (p.material && !names.includes(p.material)) names.push(p.material);
    });
    for (let i = 0; i < names.length; i += 1) {
      const { _id } = await db.collection("materials").add({ data: { name: names[i], code: `M${i + 1}`, sort: i + 1, createdAt: Date.now(), updatedAt: Date.now() } });
      await db.collection("pieces").where({ material: names[i] }).update({ data: { materialId: _id } });
    }
  }
  // 没有品类码的器型补一个占位码 P1、P2…，避开已经在用的（包括这一次刚补出去的）
  const used = new Set(series.map((s) => s.code).filter(Boolean));
  let n = 0;
  for (const s of series) {
    if (s.code) continue;
    let code = `P${(n += 1)}`;
    while (used.has(code)) code = `P${(n += 1)}`;
    used.add(code);
    await db.collection("series").doc(s._id).update({ data: { code } });
  }
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!ADMIN_OPENIDS.includes(OPENID)) return fail("NO_AUTH", "此微信账号无商家权限");
  const d = event || {};
  const now = Date.now();

  switch (d.action) {
    case "list": {
      await ensureCatalog();
      const [families, materials, series, pieces] = await Promise.all([all("families"), all("materials"), all("series"), all("pieces")]);
      return {
        ok: true,
        families: familyList(families, series),
        materials: materialList(materials, series, pieces),
        series: series.slice().sort(bySort).map((s) => publicSeries(families, materials, pieces, s)),
      };
    }

    case "saveFamily": {
      const name = text(d.name, 20);
      if (!name) return fail("INVALID", "请填写系列名称");
      const families = await all("families");
      if (families.some((f) => f._id !== d.id && f.name === name)) return fail("INVALID", "已经有这个系列了");
    if (d.id) {
      const { data: old } = await db.collection("families").doc(d.id).get().catch(() => ({ data: null }));
      if (!old) return fail("NOT_FOUND", "没有找到这个系列");
      await db.collection("families").doc(d.id).update({ data: { name, updatedAt: now } });
      const series = await all("series");
      return { ok: true, families: familyList(families.map((f) => (f._id === d.id ? { ...f, name } : f)), series), id: d.id };
    }
    const series = await all("series");
    const sort = Math.max(0, ...families.map((f) => f.sort || 0)) + 1;
    const { _id } = await db.collection("families").add({ data: { name, sort, createdAt: now, updatedAt: now } });
    return { ok: true, families: familyList(families.concat([{ _id, name, sort }]), series), id: _id };
    }

    case "sortFamilies": {
      const ids = Array.isArray(d.ids) ? d.ids : [];
      for (let i = 0; i < ids.length; i += 1) {
        await db.collection("families").doc(ids[i]).update({ data: { sort: i + 1 } }).catch(() => null);
      }
      const [families, series] = await Promise.all([all("families"), all("series")]);
      return { ok: true, families: familyList(families, series) };
    }

    case "removeFamily": {
      const used = await db.collection("series").where({ familyId: d.id }).count().catch(() => ({ total: 0 }));
      if (used.total) return fail("INVALID", "这个系列下还有器型，先把器型移到别的系列");
      const res = await db.collection("families").doc(d.id).remove().catch(() => ({ stats: { removed: 0 } }));
      if (!res.stats || !res.stats.removed) return fail("NOT_FOUND", "没有找到这个系列");
      const [families, series] = await Promise.all([all("families"), all("series")]);
      return { ok: true, families: familyList(families, series) };
    }

    case "saveMaterial": {
      const name = text(d.name, 12);
      const code = text(d.code, 8).toUpperCase();
      if (!name) return fail("INVALID", "请填写材质名称");
      if (!SHORT_CODE.test(code)) return fail("INVALID", "材质码是 1 到 4 位字母或数字");
      const [materials, series, pieces] = await Promise.all([all("materials"), all("series"), all("pieces")]);
      const sameName = materials.find((m) => m._id !== d.id && m.name === name);
      if (sameName) return fail("INVALID", "材质库里已经有这个材质了");
      const sameCode = materials.find((m) => m._id !== d.id && m.code === code);
      if (sameCode) return fail("INVALID", `材质码 ${code} 已经给「${sameCode.name}」用了`);
      if (d.id) {
        const { data: old } = await db.collection("materials").doc(d.id).get().catch(() => ({ data: null }));
        if (!old) return fail("NOT_FOUND", "没有找到这个材质");
        await db.collection("materials").doc(d.id).update({ data: { name, code, updatedAt: now } });
        // 作品上的材质名称是同步过来的，这里跟着改
        await db.collection("pieces").where({ materialId: d.id }).update({ data: { material: name } });
        const saved = materials.map((m) => (m._id === d.id ? { ...m, name, code } : m));
        return { ok: true, materials: materialList(saved, series, pieces.map((p) => (p.materialId === d.id ? { ...p, material: name } : p))), id: d.id };
      }
      const sort = Math.max(0, ...materials.map((m) => m.sort || 0)) + 1;
      const { _id } = await db.collection("materials").add({ data: { name, code, sort, createdAt: now, updatedAt: now } });
      return { ok: true, materials: materialList(materials.concat([{ _id, name, code, sort }]), series, pieces), id: _id };
    }

    case "removeMaterial": {
      // 器型数量不多，可定制的清单直接读出来在函数里查
      const [used, series] = await Promise.all([db.collection("pieces").where({ materialId: d.id }).count().catch(() => ({ total: 0 })), all("series")]);
      if (used.total) return fail("INVALID", "还有作品用着这个材质，不能删");
      if (series.some((s) => (s.customMaterialIds || []).includes(d.id))) return fail("INVALID", "有器型把它列为可定制的材质，先取消再删");
      const res = await db.collection("materials").doc(d.id).remove().catch(() => ({ stats: { removed: 0 } }));
      if (!res.stats || !res.stats.removed) return fail("NOT_FOUND", "没有找到这个材质");
      const [materials, pieces] = await Promise.all([all("materials"), all("pieces")]);
      return { ok: true, materials: materialList(materials, series, pieces) };
    }

    case "saveSeries": {
      const name = text(d.name, 20);
      if (!name) return fail("INVALID", "请填写器型名称");
      const code = text(d.code, 8).toUpperCase();
      if (code && !SHORT_CODE.test(code)) return fail("INVALID", "品类码是 1 到 4 位字母或数字");
      const [families, materials, series, pieces] = await Promise.all([all("families"), all("materials"), all("series"), all("pieces")]);
      const familyId = d.familyId || "";
      if (familyId && !families.some((f) => f._id === familyId)) return fail("INVALID", "请选择系列");
      const fields = {
        name,
        code,
        familyId,
        // 关掉「可以定制」时不记材质：页面可能还带着以前勾过的
        customMaterialIds: d.custom ? (Array.isArray(d.customMaterialIds) ? d.customMaterialIds : []).filter((id) => materials.some((m) => m._id === id)) : [],
        custom: !!d.custom,
        listed: d.listed === undefined ? true : !!d.listed,
        intro: text(d.intro, 60),
        story: text(d.story, 1000),
        cover: text(d.cover, 200),
        updatedAt: now,
      };
      let saved;
      if (d.id) {
        const { data: old } = await db.collection("series").doc(d.id).get().catch(() => ({ data: null }));
        if (!old) return fail("NOT_FOUND", "没有找到这个器型");
        await db.collection("series").doc(d.id).update({ data: fields });
        saved = Object.assign({}, old, fields);
      } else {
        const sort = Math.max(0, ...series.map((s) => s.sort || 0)) + 1;
        const { _id } = await db.collection("series").add({ data: Object.assign({ sort, createdAt: now }, fields) });
        saved = Object.assign({ _id, sort, createdAt: now }, fields);
      }
      return { ok: true, series: publicSeries(families, materials, pieces, saved), id: saved._id };
    }

    case "removeSeries": {
      const used = await db.collection("pieces").where({ seriesId: d.id }).count().catch(() => ({ total: 0 }));
      if (used.total) return fail("INVALID", "这个器型下还有作品，不能删");
      const res = await db.collection("series").doc(d.id).remove().catch(() => ({ stats: { removed: 0 } }));
      if (!res.stats || !res.stats.removed) return fail("NOT_FOUND", "没有找到这个器型");
      return { ok: true };
    }

    // ---------- 首页轮播图 ----------
    case "listBanners": {
      const [banners, series, pieces] = await Promise.all([all("banners"), all("series"), all("pieces")]);
      return { ok: true, banners: bannerList(banners, series, pieces) };
    }

    case "saveBanner": {
      const image = text(d.image, 200);
      if (!image) return fail("INVALID", "请上传图片");
      const linkType = d.linkType || "none";
      if (!LINK_TYPES.includes(linkType)) return fail("INVALID", "跳转类型不对");
      const linkId = linkType === "none" ? "" : text(d.linkId, 64);
      if (linkType !== "none" && !linkId) return fail("INVALID", "请选择点击后跳到的器型或作品");
      const [banners, series, pieces] = await Promise.all([all("banners"), all("series"), all("pieces")]);
      if (linkType === "series" && !series.some((s) => s._id === linkId)) return fail("INVALID", "跳转的器型已经不在了，请重新选择");
      if (linkType === "piece" && !pieces.some((p) => p._id === linkId)) return fail("INVALID", "跳转的作品已经不在了，请重新选择");
      const fields = { image, title: text(d.title, 20), subtitle: text(d.subtitle, 30), linkType, linkId, updatedAt: now };
      if (d.id) {
        const { data: old } = await db.collection("banners").doc(d.id).get().catch(() => ({ data: null }));
        if (!old) return fail("NOT_FOUND", "没有找到这张轮播图");
        const data = Object.assign({}, fields, { enabled: d.enabled === undefined ? !!old.enabled : !!d.enabled });
        await db.collection("banners").doc(d.id).update({ data });
        // 换了图：旧图从云存储里删掉，不积垃圾
        if (old.image !== image) await dropFile(old.image);
        return { ok: true, banners: bannerList(banners.map((b) => (b._id === d.id ? Object.assign({}, b, data) : b)), series, pieces), id: d.id };
      }
      const sort = Math.max(0, ...banners.map((b) => b.sort || 0)) + 1;
      const data = Object.assign({}, fields, { enabled: d.enabled === undefined ? true : !!d.enabled });
      const { _id } = await db.collection("banners").add({ data: Object.assign({ sort, createdAt: now }, data) });
      return { ok: true, banners: bannerList(banners.concat([Object.assign({ _id, sort, createdAt: now }, data)]), series, pieces), id: _id };
    }

    case "sortBanners": {
      const ids = Array.isArray(d.ids) ? d.ids : [];
      for (let i = 0; i < ids.length; i += 1) {
        await db.collection("banners").doc(ids[i]).update({ data: { sort: i + 1 } }).catch(() => null);
      }
      const [banners, series, pieces] = await Promise.all([all("banners"), all("series"), all("pieces")]);
      return { ok: true, banners: bannerList(banners, series, pieces) };
    }

    case "removeBanner": {
      // 先把这一张读出来：删掉以后要顺手清掉它的图
      const { data: old } = await db.collection("banners").doc(d.id).get().catch(() => ({ data: null }));
      if (!old) return fail("NOT_FOUND", "没有找到这张轮播图");
      const res = await db.collection("banners").doc(d.id).remove().catch(() => ({ stats: { removed: 0 } }));
      if (!res.stats || !res.stats.removed) return fail("NOT_FOUND", "没有找到这张轮播图");
      await dropFile(old.image);
      const [banners, series, pieces] = await Promise.all([all("banners"), all("series"), all("pieces")]);
      return { ok: true, banners: bannerList(banners, series, pieces) };
    }

    // 溯源码预览：新建档案时，器型、材质、日期一变就问一次。excludeId 是正在编辑的那件，不算进当天的数
    case "trace": {
      const madeOn = MADE_ON.test(d.madeOn || "") ? d.madeOn : today();
      const [seriesDoc, materialDoc, count] = await Promise.all([
        db.collection("series").doc(d.seriesId || "").get().catch(() => ({ data: null })),
        db.collection("materials").doc(d.materialId || "").get().catch(() => ({ data: null })),
        db
          .collection("pieces")
          .where(d.excludeId ? { madeOn, _id: _.neq(d.excludeId) } : { madeOn })
          .count()
          .catch(() => ({ total: 0 })),
      ]);
      return { ok: true, code: nextTrace(seriesDoc.data, materialDoc.data, madeOn, count.total || 0), seq: (count.total || 0) + 1 };
    }

    default:
      return fail("UNKNOWN", `未知的操作：${d.action}`);
  }
};
