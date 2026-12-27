// 本地演示模式的"后端"：和云函数同名同参、返回同样的结构，页面代码不用区分。
// 数据存在小程序本地 Storage；当前用户固定是 LOCAL_USER，同时也就是商家。
// 字段结构见项目根目录的《数据库设计.md》。
const seeds = require("./mock-data");
const fmt = require("./format");

const KEY = "wuxiang.mock.v4";
const LOCAL_USER = "local-user";
const PAY_LIMIT = 15 * 60 * 1000;            // 未付款订单保留 15 分钟，超时关闭
const AUTO_RECEIPT = 10 * 24 * 3600 * 1000;  // 发货后 10 天自动确认收货
const CLAIM_MAX_PENDING = 0; // 每人同时待确认的认领上限，0 表示不限；出现滥用再开
// 生产日期的写法和入档日期一样：2026.12.15
const MADE_ON = /^\d{4}\.\d{2}\.\d{2}$/;
// 溯源码：品类码-材质码-年月日-当天第几件，各段是字母或数字。手填的也按这个格式查
const TRACE = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
// 品类码、材质码：1 到 4 位字母或数字
const SHORT_CODE = /^[A-Za-z0-9]{1,4}$/;
// 轮播图点进去的去处：器型（series，买家端叫「系列」）、某件作品（piece），或者不跳
const LINK_TYPES = ["none", "series", "piece"];

const clone = (v) => JSON.parse(JSON.stringify(v));
const today = () => fmt.date(Date.now());
const uid = () => `local-${Date.now().toString(36)}${Math.floor(Math.random() * 1e5).toString(36)}`;
const code4 = () => String(Math.floor(1000 + Math.random() * 9000));
const digits = (v) => String(v || "").replace(/\D/g, "");
const byId = (list, id) => list.find((x) => x._id === id);
const text = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const bySort = (a, b) => a.sort - b.sort;

function orderNo(ts, seq) {
  const t = new Date(ts);
  return `WX${t.getFullYear()}${fmt.pad(t.getMonth() + 1)}${fmt.pad(t.getDate())}${String(seq).padStart(3, "0")}`;
}

function seedOrders(now) {
  const address = Object.assign({}, clone(seeds.addresses[0]), { region: seeds.addresses[0].region.join(" ") });
  return [
    {
      _id: "local-o1", no: orderNo(now, 2), pieceId: "local-0005",
      piece: { no: "0005", name: "茶则 · 一叶", image: "/images/tea-scoop.jpg", priceFen: 12800 },
      amountFen: 12800, freightFen: 0, addressId: "a1", address, state: "unpaid", user: LOCAL_USER,
      placedAt: now - 3 * 60000, expireAt: now - 3 * 60000 + PAY_LIMIT, paidAt: 0, shippedAt: 0, doneAt: 0, closedAt: 0, ship: null,
    },
    {
      _id: "local-o2", no: orderNo(now - 26 * 3600 * 1000, 9), pieceId: "local-0008",
      piece: { no: "0008", name: "龟背竹杯垫 · 流金", image: "/images/leaf-amber.jpg", priceFen: 14800 },
      amountFen: 14800, freightFen: 0, addressId: "a1", address, state: "cancelled", user: LOCAL_USER,
      placedAt: now - 26 * 3600 * 1000, expireAt: 0, paidAt: 0, shippedAt: 0, doneAt: 0, closedAt: now - 26 * 3600 * 1000 + PAY_LIMIT, ship: null,
    },
    {
      // 付款成功的那一刻，No. 0003 在线下卖掉了：钱已经收了，作品没锁上，等商家退款。
      // 云端的 payCallback 遇到这种情况会把订单关掉并标记 refundDue，这里演示同一个结果。
      _id: "local-o3", no: orderNo(now - 5 * 3600 * 1000, 14), pieceId: "local-0003",
      piece: { no: "0003", name: "镇纸 · 听山", image: "/images/paperweight.jpg", priceFen: 8800 },
      amountFen: 8800, freightFen: 0, addressId: "a1", address, state: "closed", refundDue: true, user: LOCAL_USER,
      placedAt: now - 5 * 3600 * 1000, expireAt: now - 5 * 3600 * 1000 + PAY_LIMIT, paidAt: 0, shippedAt: 0, doneAt: 0, closedAt: now - 5 * 3600 * 1000 + 40000, ship: null,
    },
  ];
}

function load() {
  let saved = null;
  try {
    saved = wx.getStorageSync(KEY);
  } catch (e) {
    saved = null;
  }
  if (saved && ["pieces", "orders", "addresses", "series", "families", "materials", "banners"].every((k) => Array.isArray(saved[k]))) return saved;

  const now = Date.now();
  const fresh = {
    pieces: clone(seeds.pieces),
    orders: seedOrders(now),
    seq: 10,
    favorites: clone(seeds.favorites),
    user: clone(seeds.user),
    addresses: clone(seeds.addresses),
    // families 是最外层的分类（买家端叫「分类」，商家端叫系列），series 是器型（买家端叫「系列」，和云端集合同名），materials 是材质库，banners 是首页轮播图。商家都能改，所以放进可变的 state
    families: clone(seeds.families),
    series: clone(seeds.series),
    materials: clone(seeds.materials),
    banners: clone(seeds.banners),
  };
  wx.setStorageSync(KEY, fresh);
  return fresh;
}

function save(state) {
  wx.setStorageSync(KEY, state);
}

// 作品的五种状态由数据推出来，不单独存（和云函数里的 statusOf 同一张表）：
// claimed 已入藏（有主人）→ pendingClaim 已认领等商家确认 → sold 已售出（soldAt 或锁在订单上）→ sale 在售 → hidden 隐藏（下架）
function statusOf(p) {
  if (p.owner) return "claimed";
  if (p.claimer) return "pendingClaim";
  if (p.soldAt || p.orderId) return "sold";
  if (p.onSale && p.priceFen > 0) return "sale";
  return "hidden";
}

// 买家看到的字段：不含认领码、主人、订单号、认领人；带上第一张图和系列名，页面用起来方便
function publicPiece(p, state) {
  const { claimCode, owner, orderId, claimer, claimAt, images, seriesId, ...pub } = p;
  const series = byId(state.series, seriesId);
  return {
    ...pub,
    images: images.slice(),
    image: images[0] || "",
    seriesId,
    seriesName: series ? series.name : "",
    status: statusOf(p),
    mine: owner === LOCAL_USER,
    myClaim: claimer === LOCAL_USER,
  };
}

// 商家看到的字段：全量，加器型名和所属的分类名（和 listPieces 云函数拼的一样）
function adminPiece(p, state) {
  const series = byId(state.series, p.seriesId);
  const family = series ? byId(state.families, series.familyId) : null;
  return {
    ...p,
    image: (p.images && p.images[0]) || "",
    seriesName: series ? series.name : "",
    familyId: series ? series.familyId || "" : "",
    familyName: family ? family.name : "",
    status: statusOf(p),
  };
}

// 订单里不暴露买家标识
function orderView(o) {
  const { user, ...view } = o;
  return clone(view);
}

const userView = () => clone(load().user);
const addressView = () => clone(load().addresses);

// 到点该发生的状态变化：未付款超时关闭；发货满 10 天自动确认收货并入藏。有变化时返回 true
function sweep(state) {
  const now = Date.now();
  let changed = false;
  state.orders.forEach((o) => {
    if (o.state === "unpaid" && o.expireAt && o.expireAt < now) {
      o.state = "cancelled";
      o.closedAt = now;
      changed = true;
    }
    if (o.state === "shipped" && o.shippedAt && o.shippedAt + AUTO_RECEIPT < now) {
      finish(state, o, now);
      changed = true;
    }
  });
  return changed;
}

// 确认收货：订单完成，作品归到买家名下
function finish(state, o, now) {
  o.state = "done";
  o.doneAt = now;
  const p = byId(state.pieces, o.pieceId);
  if (p && !p.owner) {
    p.owner = o.user;
    p.claimedAt = fmt.date(now);
  }
}

// 分类列表：每个分类下有几个系列（器型）
function familyList(state) {
  return state.families.slice().sort(bySort).map((f) => ({ ...f, productCount: state.series.filter((s) => s.familyId === f._id).length }));
}

// 材质列表：每个材质有几件作品、被几个器型列为可定制
function materialList(state) {
  return state.materials.slice().sort(bySort).map((m) => ({
    ...m,
    pieceCount: state.pieces.filter((p) => (p.materialId || "") === m._id).length,
    customCount: state.series.filter((s) => (s.customMaterialIds || []).includes(m._id)).length,
  }));
}

// 器型给页面用的附加字段：所属分类、可定制的材质名。件数和价格区间从作品里算，件数不含下架的
function publicSeries(state, s) {
  const list = state.pieces.filter((p) => p.seriesId === s._id).map((p) => ({ ...p, status: statusOf(p) }));
  const sale = list.filter((p) => p.status === "sale");
  const prices = sale.map((p) => p.priceFen);
  const low = prices.length ? Math.min(...prices) : 0;
  const high = prices.length ? Math.max(...prices) : 0;
  const family = byId(state.families, s.familyId);
  const ids = s.customMaterialIds || [];
  return {
    ...s,
    familyName: family ? family.name : "",
    customMaterials: ids.map((id) => (byId(state.materials, id) || {}).name).filter(Boolean),
    pieceCount: list.filter((p) => p.status !== "hidden").length,
    onSaleCount: sale.length,
    collectedCount: list.filter((p) => p.status === "claimed").length,
    priceText: prices.length ? (low === high ? `¥${fmt.yuan(low)}` : `¥${fmt.yuan(low)}–${fmt.yuan(high)}`) : "",
  };
}

const seriesList = (state) => state.series.filter((s) => s.listed).slice().sort(bySort).map((s) => publicSeries(state, s));

// 轮播图列表：按 sort 排，带上跳转目标的名字。目标已经删了就是空串
const bannerList = (state) =>
  state.banners.slice().sort(bySort).map((b) => ({
    ...b,
    linkName: b.linkType === "series" ? (byId(state.series, b.linkId) || {}).name || "" : b.linkType === "piece" ? (byId(state.pieces, b.linkId) || {}).name || "" : "",
  }));

// 系列页的材质筛选：这些作品按材质各有多少件。材质库里的排前面，对不上材质库的旧作品排在后面
function materialCounts(state, pieces) {
  const count = new Map();
  pieces.forEach((p) => {
    const key = p.materialId || p.material || "";
    const item = count.get(key) || { _id: p.materialId || "", name: p.material || "", sort: 0, count: 0 };
    item.count += 1;
    count.set(key, item);
  });
  return Array.from(count.values())
    .map((item) => Object.assign(item, { sort: (byId(state.materials, item._id) || { sort: 1e9 }).sort }))
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
}

// 按规则生成溯源码：品类码-材质码-年月日-当天第几件。「第几件」是这天全部作品一起数，编辑时不算自己。
// 器型没有品类码、材质没有材质码时生成不了，返回空串
function nextTrace(state, seriesId, materialId, madeOn, excludeId) {
  const s = byId(state.series, seriesId);
  const m = byId(state.materials, materialId);
  const day = String(madeOn || "").replace(/\D/g, "").slice(2);
  const seq = state.pieces.filter((p) => p._id !== excludeId && p.madeOn === madeOn).length + 1;
  if (!s || !m || !SHORT_CODE.test(s.code || "") || !SHORT_CODE.test(m.code || "") || day.length !== 6) return { code: "", seq: 0 };
  return { seq, code: `${s.code}-${m.code}-${day}-${String(seq).padStart(2, "0")}` };
}

// 手填的溯源码：查格式，查有没有被别的作品用了。没问题时返回空串
function traceProblem(state, code, excludeId) {
  if (!TRACE.test(code) || code.length < 4 || code.length > 32) return "溯源码只能是字母、数字和短横线，4 到 32 位";
  const used = state.pieces.find((p) => p._id !== excludeId && p.traceCode === code);
  return used ? `这个溯源码已经被 No. ${used.no} 用了` : "";
}

// 溯源码最后一段是数字的话，它就是当天的序号
const seqOf = (code) => {
  const m = /-(\d+)$/.exec(code || "");
  return m ? Number(m[1]) : 0;
};

const fail = (code, msg) => ({ ok: false, code, msg });
const ORDER = { sale: 0, pendingClaim: 1, sold: 2, claimed: 3 };

// 商家的目录管理：系列、材质、器型、首页轮播图的增改删和排序，外加溯源码预览。一个接口管，action 区分做哪件事
function catalog(state, data) {
  const now = Date.now();
  const nextSort = (list) => Math.max(0, ...list.map((x) => x.sort || 0)) + 1;
  switch (data.action) {
    case "list":
      return {
        ok: true,
        families: familyList(state),
        materials: materialList(state),
        series: state.series.slice().sort(bySort).map((s) => publicSeries(state, s)),
      };

    case "saveFamily": {
      const name = text(data.name, 20);
      if (!name) return fail("INVALID", "请填写系列名称");
      if (state.families.some((f) => f._id !== data.id && f.name === name)) return fail("INVALID", "已经有这个系列了");
      let id = data.id;
      if (id) {
        const old = byId(state.families, id);
        if (!old) return fail("NOT_FOUND", "没有找到这个系列");
        old.name = name;
      } else {
        id = uid();
        state.families.push({ _id: id, name, sort: nextSort(state.families) });
      }
      save(state);
      return { ok: true, families: familyList(state), id };
    }

    case "sortFamilies": {
      (Array.isArray(data.ids) ? data.ids : []).forEach((id, i) => {
        const f = byId(state.families, id);
        if (f) f.sort = i + 1;
      });
      save(state);
      return { ok: true, families: familyList(state) };
    }

    case "removeFamily": {
      const i = state.families.findIndex((f) => f._id === data.id);
      if (i < 0) return fail("NOT_FOUND", "没有找到这个系列");
      if (state.series.some((s) => s.familyId === data.id)) return fail("INVALID", "这个系列下还有器型，先把器型移到别的系列");
      state.families.splice(i, 1);
      save(state);
      return { ok: true, families: familyList(state) };
    }

    case "saveMaterial": {
      const name = text(data.name, 12);
      const code = text(data.code, 8).toUpperCase();
      if (!name) return fail("INVALID", "请填写材质名称");
      if (!SHORT_CODE.test(code)) return fail("INVALID", "材质码是 1 到 4 位字母或数字");
      const sameName = state.materials.find((m) => m._id !== data.id && m.name === name);
      if (sameName) return fail("INVALID", "材质库里已经有这个材质了");
      const sameCode = state.materials.find((m) => m._id !== data.id && m.code === code);
      if (sameCode) return fail("INVALID", `材质码 ${code} 已经给「${sameCode.name}」用了`);
      let id = data.id;
      if (id) {
        const old = byId(state.materials, id);
        if (!old) return fail("NOT_FOUND", "没有找到这个材质");
        Object.assign(old, { name, code, updatedAt: now });
        // 作品上的材质名称是同步过来的，这里跟着改
        state.pieces.forEach((p) => {
          if (p.materialId === id) p.material = name;
        });
      } else {
        id = uid();
        state.materials.push({ _id: id, name, code, sort: nextSort(state.materials), createdAt: now, updatedAt: now });
      }
      save(state);
      return { ok: true, materials: materialList(state), id };
    }

    case "removeMaterial": {
      const i = state.materials.findIndex((m) => m._id === data.id);
      if (i < 0) return fail("NOT_FOUND", "没有找到这个材质");
      if (state.pieces.some((p) => p.materialId === data.id)) return fail("INVALID", "还有作品用着这个材质，不能删");
      if (state.series.some((s) => (s.customMaterialIds || []).includes(data.id))) return fail("INVALID", "有器型把它列为可定制的材质，先取消再删");
      state.materials.splice(i, 1);
      save(state);
      return { ok: true, materials: materialList(state) };
    }

    case "saveSeries": {
      const name = text(data.name, 20);
      if (!name) return fail("INVALID", "请填写器型名称");
      const code = text(data.code, 8).toUpperCase();
      if (code && !SHORT_CODE.test(code)) return fail("INVALID", "品类码是 1 到 4 位字母或数字");
      const familyId = data.familyId || "";
      if (familyId && !byId(state.families, familyId)) return fail("INVALID", "请选择系列");
      const fields = {
        name,
        code,
        familyId,
        // 关掉「可以定制」时不记材质：页面可能还带着以前勾过的
        customMaterialIds: data.custom ? (Array.isArray(data.customMaterialIds) ? data.customMaterialIds : []).filter((id) => byId(state.materials, id)) : [],
        custom: !!data.custom,
        listed: data.listed === undefined ? true : !!data.listed,
        intro: text(data.intro, 60),
        story: text(data.story, 1000),
        cover: text(data.cover, 200),
      };
      let id = data.id;
      if (id) {
        const old = byId(state.series, id);
        if (!old) return fail("NOT_FOUND", "没有找到这个器型");
        Object.assign(old, fields, { updatedAt: now });
      } else {
        id = uid();
        state.series.push(Object.assign({ _id: id, sort: nextSort(state.series), createdAt: now, updatedAt: now }, fields));
      }
      save(state);
      return { ok: true, series: publicSeries(state, byId(state.series, id)), id };
    }

    case "removeSeries": {
      const i = state.series.findIndex((s) => s._id === data.id);
      if (i < 0) return fail("NOT_FOUND", "没有找到这个器型");
      if (state.pieces.some((p) => p.seriesId === data.id)) return fail("INVALID", "这个器型下还有作品，不能删");
      state.series.splice(i, 1);
      save(state);
      return { ok: true };
    }

    // ---------- 首页轮播图 ----------
    case "listBanners":
      return { ok: true, banners: bannerList(state) };

    case "saveBanner": {
      const image = text(data.image, 200);
      if (!image) return fail("INVALID", "请上传图片");
      const linkType = data.linkType || "none";
      if (!LINK_TYPES.includes(linkType)) return fail("INVALID", "跳转类型不对");
      const linkId = linkType === "none" ? "" : text(data.linkId, 64);
      if (linkType !== "none" && !linkId) return fail("INVALID", "请选择点击后跳到的器型或作品");
      if (linkType === "series" && !byId(state.series, linkId)) return fail("INVALID", "跳转的器型已经不在了，请重新选择");
      if (linkType === "piece" && !byId(state.pieces, linkId)) return fail("INVALID", "跳转的作品已经不在了，请重新选择");
      const fields = { image, title: text(data.title, 20), subtitle: text(data.subtitle, 30), linkType, linkId, updatedAt: now };
      let id = data.id;
      if (id) {
        const old = byId(state.banners, id);
        if (!old) return fail("NOT_FOUND", "没有找到这张轮播图");
        Object.assign(old, fields, { enabled: data.enabled === undefined ? !!old.enabled : !!data.enabled });
      } else {
        id = uid();
        state.banners.push(Object.assign({ _id: id, sort: nextSort(state.banners), createdAt: now }, fields, { enabled: data.enabled === undefined ? true : !!data.enabled }));
      }
      save(state);
      return { ok: true, banners: bannerList(state), id };
    }

    case "sortBanners": {
      (Array.isArray(data.ids) ? data.ids : []).forEach((id, i) => {
        const b = byId(state.banners, id);
        if (b) b.sort = i + 1;
      });
      save(state);
      return { ok: true, banners: bannerList(state) };
    }

    case "removeBanner": {
      const i = state.banners.findIndex((b) => b._id === data.id);
      if (i < 0) return fail("NOT_FOUND", "没有找到这张轮播图");
      state.banners.splice(i, 1);
      save(state);
      return { ok: true, banners: bannerList(state) };
    }

    // 溯源码预览：新建档案时，器型、材质、日期一变就问一次
    case "trace": {
      const madeOn = MADE_ON.test(data.madeOn || "") ? data.madeOn : today();
      const next = nextTrace(state, data.seriesId, data.materialId, madeOn, data.excludeId);
      return { ok: true, code: next.code, seq: next.seq };
    }

    default:
      return fail("UNKNOWN", `未知的操作：${data.action}`);
  }
}

function execute(name, data = {}) {
  const state = load();
  if (sweep(state)) save(state);
  const now = Date.now();

  switch (name) {
    case "adminCheck":
      return { ok: true, isAdmin: true, mode: "mock" };

    // ---------- 首页、系列 ----------
    case "getHome":
      return {
        ok: true,
        banners: clone(state.banners.filter((b) => b.enabled).sort(bySort)),
        // 放到首页首位的那件排最前，其余按编号
        pieces: state.pieces
          .filter((p) => statusOf(p) === "sale")
          .sort((a, b) => Number(!!b.featured) - Number(!!a.featured) || a.no.localeCompare(b.no))
          .map((p) => publicPiece(p, state)),
      };

    // 系列页要两样：顶部的分类切换，和每个分类下的系列
    case "getSeries":
      return { ok: true, families: familyList(state), series: seriesList(state) };

    case "getSeriesDetail": {
      const s = byId(state.series, data.id);
      if (!s) return fail("NOT_FOUND", "没有找到这个系列");
      const all = state.pieces.filter((p) => p.seriesId === s._id);
      // 下架的不摆出来；在售的排前面，其余按编号
      const mine = all
        .filter((p) => statusOf(p) !== "hidden")
        .sort((a, b) => ORDER[statusOf(a)] - ORDER[statusOf(b)] || a.no.localeCompare(b.no));
      return {
        ok: true,
        series: publicSeries(state, s),
        pieces: mine.map((p) => publicPiece(p, state)),
        // 材质筛选用：各材质有多少件。按摆出来的那些算，和列表对得上
        materials: materialCounts(state, mine),
      };
    }

    case "getPiece": {
      const p = byId(state.pieces, data.id);
      if (!p || statusOf(p) === "hidden") return fail("NOT_FOUND", "没有找到这份档案");
      const same = state.pieces.filter((x) => x.seriesId === p.seriesId && x._id !== p._id && statusOf(x) !== "hidden").slice(0, 4);
      return {
        ok: true,
        // 演示模式下当前用户就是认领人本人，认领人的 openid 和时间照云端的规矩回给他自己；
        // 已入藏的带藏家署名（主人的昵称，演示模式里就是当前用户）
        piece: { ...publicPiece(p, state), claimer: p.claimer || "", claimAt: p.claimAt || "", ownerName: p.owner ? state.user.nickName || "" : "" },
        favorited: state.favorites.includes(p._id),
        sameSeries: same.map((x) => publicPiece(x, state)),
      };
    }

    case "getGallery":
      return {
        ok: true,
        pieces: state.pieces.filter((p) => p.owner === LOCAL_USER).map((p) => publicPiece(p, state)),
        claiming: state.pieces.filter((p) => p.claimer === LOCAL_USER && !p.owner).map((p) => publicPiece(p, state)),
      };

    case "getFavorites":
      return {
        ok: true,
        // 下架的作品不摆在收藏列表里
        pieces: state.favorites.map((id) => byId(state.pieces, id)).filter((p) => p && statusOf(p) !== "hidden").map((p) => publicPiece(p, state)),
      };

    case "toggleFavorite": {
      const p = byId(state.pieces, data.pieceId);
      if (!p) return fail("NOT_FOUND", "没有找到这件作品");
      const i = state.favorites.indexOf(p._id);
      const favorited = i < 0;
      if (favorited) state.favorites.unshift(p._id);
      else state.favorites.splice(i, 1);
      save(state);
      return { ok: true, favorited };
    }

    // ---------- 用户 ----------
    case "getUser":
      return { ok: true, user: userView() };

    case "updateProfile": {
      const name = data.nickName !== undefined ? String(data.nickName).trim().slice(0, 20) : null;
      if (name === "") return fail("INVALID", "昵称不能为空");
      if (name === null && !data.avatarUrl) return fail("INVALID", "没有要改的内容");
      if (name !== null) state.user.nickName = name;
      if (data.avatarUrl) state.user.avatarUrl = data.avatarUrl;
      save(state);
      return { ok: true, user: userView() };
    }

    // 真实环境里这里是微信给的 code，由云函数去换号码；演示模式直接记下
    case "bindPhone": {
      state.user.phone = digits(data.phone) || "13800002061";
      state.user.phoneBoundAt = now;
      save(state);
      return { ok: true, user: userView() };
    }

    // ---------- 地址簿 ----------
    case "getAddresses":
      return { ok: true, addresses: addressView() };

    case "saveAddress": {
      const a = data.address || {};
      if (!a.name || !a.name.trim()) return fail("INVALID", "请填写收件人");
      if (!/^1\d{10}$/.test(digits(a.phone))) return fail("INVALID", "请填写 11 位手机号");
      if (!Array.isArray(a.region) || !a.region.length) return fail("INVALID", "请填写省、市、区");
      if (!a.detail || !a.detail.trim()) return fail("INVALID", "请填写街道和门牌号");
      const record = {
        name: a.name.trim(),
        phone: digits(a.phone),
        region: a.region.slice(0, 3),
        detail: a.detail.trim(),
        isDefault: !!a.isDefault,
        updatedAt: now,
      };
      let id = data.id;
      if (id) {
        const old = state.addresses.find((x) => x._id === id);
        if (!old) return fail("NOT_FOUND", "没有找到这个地址");
        Object.assign(old, record);
      } else {
        id = uid();
        // 第一条地址自动成为默认
        if (!state.addresses.length) record.isDefault = true;
        state.addresses.push(Object.assign({ _id: id, createdAt: now }, record));
      }
      if (record.isDefault) state.addresses.forEach((x) => { x.isDefault = x._id === id; });
      save(state);
      return { ok: true, addresses: addressView(), id };
    }

    case "deleteAddress": {
      const i = state.addresses.findIndex((x) => x._id === data.id);
      if (i < 0) return fail("NOT_FOUND", "没有找到这个地址");
      const wasDefault = state.addresses[i].isDefault;
      state.addresses.splice(i, 1);
      if (wasDefault && state.addresses.length) state.addresses[0].isDefault = true;
      save(state);
      return { ok: true, addresses: addressView() };
    }

    // ---------- 认领 ----------
    // 两条路：{ pieceId, name? } 在售作品点「认领此件」，只登记认领人，按人限数（CLAIM_MAX_PENDING）；{ no, code } 凭档案卡直接入藏
    case "claimPiece": {
      if (data.pieceId) {
        const name = String(data.name || "").trim().slice(0, 20);
        const p = byId(state.pieces, data.pieceId);
        if (!p || statusOf(p) === "hidden") return fail("NOT_FOUND", "没有找到这件作品");
        if (p.owner === LOCAL_USER) return fail("ALREADY_CLAIMED", `No. ${p.no} 已在你的展馆中，无需重复认领`);
        if (p.owner) return fail("ALREADY_CLAIMED", "这件作品已经入藏了。如果它是你的，请联系客服。");
        if (p.claimer === LOCAL_USER) return fail("ALREADY_CLAIMED", "你已认领这件作品，等商家确认就好");
        if (p.claimer) return fail("ALREADY_CLAIMED", "这件作品已被认领，只能查看");
        if (p.soldAt || p.orderId) return fail("SOLD", "这件作品已售出");
        // 这一件能认领，再看手里的待确认认领有没有到上限（常量为 0 时不查）
        if (CLAIM_MAX_PENDING > 0) {
          const pending = state.pieces.filter((x) => x.claimer === LOCAL_USER && !x.owner).length;
          if (pending >= CLAIM_MAX_PENDING) return fail("LIMIT", `你同时最多认领 ${CLAIM_MAX_PENDING} 件，等商家确认后再认领别的`);
        }
        p.claimer = LOCAL_USER;
        p.claimAt = now;
        // 署名存成认领人的昵称，不填不动
        if (name) state.user.nickName = name;
        save(state);
        return { ok: true, piece: { ...publicPiece(p, state), claimer: p.claimer, claimAt: p.claimAt } };
      }
      const no = digits(data.no);
      const code = digits(data.code);
      if (!no || !code) return fail("INVALID", "请输入编号与认领码");
      const p = state.pieces.find((x) => x.no === no);
      if (!p) return fail("NOT_FOUND", "没有找到这个编号。请核对卡片正面的 4 位数字。");
      if (p.owner === LOCAL_USER) return fail("ALREADY_CLAIMED", `No. ${no} 已在你的展馆中，无需重复认领`);
      if (p.owner) return fail("ALREADY_CLAIMED", "这件作品已经入藏了。如果它是你的，请联系客服。");
      if (p.claimer) return fail("ALREADY_CLAIMED", "这件作品已被认领，只能查看公开档案。");
      if (p.orderId) return fail("SOLD", "这件作品已售出，确认收货后会自动入藏。");
      if (p.claimCode !== code) return fail("WRONG_CODE", "认领码不对，请核对卡片背面的 4 位数字。");
      p.owner = LOCAL_USER;
      p.claimedAt = today();
      save(state);
      return { ok: true, piece: publicPiece(p, state) };
    }

    // 商家处理认领和线下售出：confirm 确认入藏 / revoke 撤销 / markSold 标记已售 / unmarkSold 撤销已售 / remove 删作品（有主人 / 认领 / 订单 / 已售要 force）
    case "claimAdmin": {
      const p = byId(state.pieces, data.id);
      if (data.action === "remove") {
        if (!data.id) return fail("INVALID", "缺少作品 id");
        if (!p) return fail("NOT_FOUND", "没有找到这件作品");
        const had = { owner: !!p.owner, claimer: !!p.claimer, orderId: !!p.orderId, soldAt: !!p.soldAt };
        const reasons = [["owner", "已入藏"], ["claimer", "有人认领"], ["orderId", "锁着订单"], ["soldAt", "标记过已售"]].filter(([k]) => had[k]).map(([, why]) => why);
        if (reasons.length && data.force !== true) {
          return { ...fail("FORCE_REQUIRED", `这件作品${reasons.join("、")}，确认要删请传 force: true`), had };
        }
        state.pieces.splice(state.pieces.indexOf(p), 1);
        save(state);
        return { ok: true, removed: p._id, had, reasons };
      }
      if (data.action === "confirm") {
        if (!p) return fail("NOT_FOUND", "没有找到这件作品");
        if (p.owner) return fail("STATE", p.owner === p.claimer ? "这件作品已经入藏了" : "这件作品已经入藏到别人名下，先撤销再确认");
        if (!p.claimer) return fail("STATE", "这件作品还没有人认领");
        p.owner = p.claimer;
        p.claimedAt = today();
        p.claimer = "";
        p.claimAt = "";
      } else if (data.action === "revoke") {
        if (!p) return fail("NOT_FOUND", "没有找到这件作品");
        if (p.claimer && !p.owner) {
          p.claimer = "";
          p.claimAt = "";
        } else if (p.owner) {
          // 站内交易的订单号一起清，不然这件会一直卡在已售
          p.owner = "";
          p.claimedAt = "";
          p.orderId = "";
        } else {
          return fail("STATE", "这件作品没有被认领，不用撤销");
        }
      } else if (data.action === "markSold") {
        if (!p) return fail("NOT_FOUND", "没有找到这件作品");
        if (p.owner) return fail("STATE", "这件作品已经入藏，不用标记已售");
        if (p.soldAt) return fail("STATE", "这件作品已经标记过已售");
        p.soldAt = today();
      } else if (data.action === "unmarkSold") {
        if (!p) return fail("NOT_FOUND", "没有找到这件作品");
        if (!p.soldAt) return fail("STATE", "这件作品没有标记过已售");
        p.soldAt = "";
      } else {
        return fail("UNKNOWN", `未知的操作：${data.action}`);
      }
      save(state);
      return { ok: true };
    }

    // ---------- 商家：目录（系列、材质、器型）----------
    case "catalog":
      return catalog(state, data);

    // ---------- 商家：作品 ----------
    // 认领中的作品带认领人的昵称和头像（演示模式里认领人就是当前用户）
    case "listPieces":
      return {
        ok: true,
        pieces: state.pieces
          .map((p) => ({
            ...adminPiece(p, state),
            claimerName: p.claimer ? state.user.nickName || "" : "",
            claimerAvatar: p.claimer ? state.user.avatarUrl || "" : "",
          }))
          .sort((a, b) => a.no.localeCompare(b.no)),
      };

    case "createPiece": {
      const d = data;
      for (const key of ["name", "seriesId", "highlight"]) {
        if (!d[key]) return fail("INVALID", `缺少必填字段 ${key}`);
      }
      const images = Array.isArray(d.images) ? d.images.filter(Boolean) : [];
      if (!images.length) return fail("INVALID", "请至少上传一张作品图");
      const series = byId(state.series, d.seriesId);
      if (!series) return fail("INVALID", "请选择器型");
      // 材质从材质库里选，名称跟着同步过来
      const material = d.materialId ? byId(state.materials, d.materialId) : null;
      if (d.materialId && !material) return fail("INVALID", "请选择材质");
      const materialName = material ? material.name : text(d.material, 12);
      if (!materialName) return fail("INVALID", "请选择材质");
      if (d.madeOn && !MADE_ON.test(d.madeOn)) return fail("INVALID", "生产日期的格式不对");
      const madeOn = d.madeOn || today();
      // 溯源码：商家填了就查格式和重复，没填就按规则生成
      let traceCode = text(d.traceCode, 32);
      if (traceCode) {
        const problem = traceProblem(state, traceCode, "");
        if (problem) return fail("INVALID", problem);
      } else {
        traceCode = nextTrace(state, series._id, material ? material._id : "", madeOn, "").code;
      }
      const onSale = !!d.onSale;
      const priceFen = onSale ? Math.round(Number(d.priceFen) || 0) : 0;
      if (onSale && priceFen <= 0) return fail("INVALID", "上架出售的作品请填写价格");
      const maxNo = state.pieces.reduce((max, p) => Math.max(max, parseInt(p.no, 10) || 0), 0);
      if (d.featured) state.pieces.forEach((p) => { p.featured = false; });
      const piece = {
        _id: uid(),
        no: String(maxNo + 1).padStart(4, "0"),
        seriesId: d.seriesId,
        name: d.name,
        materialId: material ? material._id : "",
        material: materialName,
        size: d.size || "—",
        weight: d.weight || "—",
        craft: d.craft || "手工制作",
        highlight: d.highlight,
        story: d.story || d.highlight,
        images,
        featured: !!d.featured,
        onSale,
        priceFen,
        archivedAt: today(),
        madeOn,
        traceCode,
        seqOfDay: seqOf(traceCode),
        claimCode: code4(),
        owner: "",
        claimedAt: "",
        orderId: "",
        claimer: "",
        claimAt: "",
        soldAt: "",
      };
      state.pieces.push(piece);
      save(state);
      return { ok: true, piece: adminPiece(piece, state) };
    }

    case "updatePiece": {
      const p = byId(state.pieces, data.id);
      if (!p) return fail("NOT_FOUND", "没有找到这份档案");
      const d = data.patch || {};
      if (d.seriesId && !byId(state.series, d.seriesId)) return fail("INVALID", "请选择器型");
      ["name", "seriesId", "material", "size", "weight", "craft", "highlight", "story"].forEach((k) => {
        if (d[k] !== undefined) p[k] = d[k];
      });
      if (d.materialId) {
        const material = byId(state.materials, d.materialId);
        if (!material) return fail("INVALID", "请选择材质");
        p.materialId = material._id;
        p.material = material.name;
      }
      if (d.madeOn !== undefined) {
        if (!MADE_ON.test(d.madeOn)) return fail("INVALID", "生产日期的格式不对");
        p.madeOn = d.madeOn;
      }
      // 溯源码可以清空，也可以手填；手填的查格式，并查有没有被别的作品用了
      if (d.traceCode !== undefined) {
        const traceCode = text(d.traceCode, 32);
        const problem = traceCode ? traceProblem(state, traceCode, p._id) : "";
        if (problem) return fail("INVALID", problem);
        p.traceCode = traceCode;
        p.seqOfDay = seqOf(traceCode);
      }
      if (Array.isArray(d.images)) {
        const images = d.images.filter(Boolean);
        if (!images.length) return fail("INVALID", "请至少保留一张作品图");
        p.images = images;
      }
      const free = statusOf(p) === "sale" || statusOf(p) === "hidden";
      if (d.featured) state.pieces.forEach((x) => { x.featured = false; });
      if (d.featured !== undefined) p.featured = !!d.featured;
      // 已售出或已入藏的作品不能再改上架和价格
      if (free && d.onSale !== undefined) p.onSale = !!d.onSale;
      if (free && d.priceFen !== undefined) p.priceFen = Math.round(Number(d.priceFen) || 0);
      if (p.onSale && p.priceFen <= 0) return fail("INVALID", "上架出售的作品请填写价格");
      save(state);
      return { ok: true, piece: adminPiece(p, state) };
    }

    // ---------- 商家：AI 写简介 ----------
    // 本地演示不调模型：按传进来的内容拼一段固定的草稿，让页面的流程能走通
    case "writeIntro": {
      const images = Array.isArray(data.images) ? data.images : [];
      if (!images.length) return fail("INVALID", "请先添加作品图");
      const name = String(data.name || "").trim() || "这件作品";
      const material = String(data.material || "").trim() || "木";
      return {
        ok: true,
        highlight: `演示草稿：${material}，顺着纹理下刀`,
        story: `这是本地演示里 AI 写的物语：${name}以${material}为料，看了 ${images.slice(0, 3).length} 张作品图。连上豆包之后，这里会是按图片写的草稿。`,
      };
    }

    // ---------- 订单 ----------
    case "createOrder": {
      const p = byId(state.pieces, data.pieceId);
      if (!p) return fail("NOT_FOUND", "没有找到这件作品");
      if (statusOf(p) !== "sale") return fail("SOLD", "这件作品刚刚售出，看看别的吧");
      const a = byId(state.addresses, data.addressId) || null;
      if (!a) return fail("INVALID", "请先选择收货地址");

      // 同一件已有未付款的订单时直接复用，不重复下单
      const open = state.orders.find((o) => o.user === LOCAL_USER && o.pieceId === p._id && o.state === "unpaid");
      if (open) return { ok: true, order: orderView(open) };

      const ts = Date.now();
      const order = {
        _id: uid(),
        no: orderNo(ts, state.seq),
        pieceId: p._id,
        piece: { no: p.no, name: p.name, image: p.images[0] || "", priceFen: p.priceFen },
        amountFen: p.priceFen,
        freightFen: 0,
        addressId: a._id,
        address: { name: a.name, phone: a.phone, region: a.region.join(" "), detail: a.detail },
        state: "unpaid",
        user: LOCAL_USER,
        placedAt: ts,
        expireAt: ts + PAY_LIMIT,
        paidAt: 0,
        shippedAt: 0,
        doneAt: 0,
        closedAt: 0,
        ship: null,
      };
      state.seq = (state.seq + 1) % 1000;
      state.orders.unshift(order);
      save(state);
      return { ok: true, order: orderView(order) };
    }

    case "payOrder": {
      const o = byId(state.orders, data.orderId);
      if (!o) return fail("NOT_FOUND", "没有找到这笔订单");
      if (o.state === "cancelled") return fail("CLOSED", "订单已关闭，请重新下单");
      if (o.state !== "unpaid") return fail("STATE", "这笔订单已经支付过了");
      if (o.expireAt < Date.now()) {
        o.state = "cancelled";
        o.closedAt = Date.now();
        save(state);
        return fail("EXPIRED", "订单超时已关闭，请重新下单");
      }
      const p = byId(state.pieces, o.pieceId);
      if (!p || statusOf(p) !== "sale") {
        o.state = "cancelled";
        o.closedAt = Date.now();
        save(state);
        return fail("SOLD", "这件作品刚刚售出，订单已关闭");
      }
      // 付款成功：作品锁定到这笔订单上，确认收货后才入藏
      const ts = Date.now();
      o.state = "toShip";
      o.paidAt = ts;
      p.orderId = o._id;
      save(state);
      return { ok: true, order: orderView(o) };
    }

    case "cancelOrder": {
      const o = byId(state.orders, data.orderId);
      if (!o) return fail("NOT_FOUND", "没有找到这笔订单");
      if (o.state !== "unpaid") return fail("STATE", "这笔订单不能取消");
      o.state = "cancelled";
      o.closedAt = Date.now();
      save(state);
      return { ok: true, order: orderView(o) };
    }

    case "getOrders":
      return {
        ok: true,
        orders: state.orders.filter((o) => o.user === LOCAL_USER).sort((a, b) => b.placedAt - a.placedAt).map(orderView),
      };

    // 本地演示的当前用户既是买家也是商家（adminCheck 恒为 true），所以不校验 user，和 listOrders 一样任何订单都看得到
    case "getOrder": {
      const o = byId(state.orders, data.orderId);
      if (!o) return fail("NOT_FOUND", "没有找到这笔订单");
      return { ok: true, order: orderView(o), logistics: clone(seeds.logistics) };
    }

    case "confirmReceipt": {
      const o = byId(state.orders, data.orderId);
      if (!o) return fail("NOT_FOUND", "没有找到这笔订单");
      if (o.state !== "shipped") return fail("STATE", "订单还没有发货");
      finish(state, o, Date.now());
      save(state);
      return { ok: true, order: orderView(o) };
    }

    case "listOrders":
      return { ok: true, orders: state.orders.slice().sort((a, b) => b.placedAt - a.placedAt).map(orderView) };

    case "shipOrder": {
      const o = byId(state.orders, data.orderId);
      if (!o) return fail("NOT_FOUND", "没有找到这笔订单");
      if (o.state !== "toShip" && o.state !== "shipped") return fail("STATE", "这笔订单不在待发货状态");
      const carrier = String(data.carrier || "").trim();
      const no = String(data.trackingNo || "").trim();
      if (!carrier || !no) return fail("INVALID", "请填写快递公司和单号");
      if (o.state === "toShip") o.shippedAt = Date.now();
      o.state = "shipped";
      o.ship = { carrier, no };
      save(state);
      return { ok: true, order: orderView(o) };
    }

    default:
      return fail("UNKNOWN", `未知的本地接口：${name}`);
  }
}

function callMock(name, data = {}) {
  // 认领和付款多等一会儿，模拟核验和支付过程；AI 写简介也要等模型
  const wait = name === "payOrder" || name === "claimPiece" || name === "writeIntro" ? 900 : 120;
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      try {
        const result = execute(name, data);
        if (result.ok) resolve(result);
        else {
          const err = new Error(result.msg || "操作失败，请重试");
          err.code = result.code;
          reject(err);
        }
      } catch (error) {
        reject(error);
      }
    }, wait);
  });
}

function uploadMock(filePath) {
  return new Promise((resolve, reject) => {
    const fs = wx.getFileSystemManager();
    fs.saveFile({
      tempFilePath: filePath,
      success: (res) => resolve(res.savedFilePath),
      fail: () => reject(new Error("本地照片保存失败，请重试")),
    });
  });
}

function resetMock() {
  try {
    wx.removeStorageSync(KEY);
  } catch (e) {
    // 清不掉也不影响重新演示
  }
}

module.exports = { callMock, uploadMock, resetMock, KEY, statusOf };
