// 商家 · 作品管理：全部作品的档案和状态，点一行进去改档案。商家模式的一个根页，底栏是 workbar 组件；
// 目录管理（系列、商品、材质）的入口在「更多」，新建档案是底栏中间的加号。
// 状态筛选可以带进来（工作台的「待确认认领」点过来就是 pendingClaim）。
// 行里有一键操作（同意认领 / 撤销认领 / 标记已售 / 撤销已售），入口用 view 不用 button：owner 的真机上，嵌在可点行里的 button
// 三轮都收不到点击，不嵌在可点 view 里的 button 都通。页面底部有一块诊断条，记下 touch / tap 到没到，真机截图就能看。
const { call } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const fmt = require("../../../utils/format");
const go = require("../../../utils/nav");

const TABS = [
  { key: "all", label: "全部" },
  { key: "sale", label: "在售" },
  { key: "pendingClaim", label: "认领中" },
  { key: "sold", label: "已售" },
  { key: "claimed", label: "已入藏" },
];
const STATE_TEXT = { sale: "在售", pendingClaim: "认领中，待确认", claimed: "已入藏", sold: "已售出", hidden: "已下架" };
const DIAG_MAX = 6;

// 认领时间写成 12.21 14:32：列表右列窄，中文环境不带年份。format.dateTime 带年份，太长
const mdTime = (ts) => {
  if (!ts) return "";
  const t = new Date(ts);
  return `${fmt.pad(t.getMonth() + 1)}.${fmt.pad(t.getDate())} ${fmt.pad(t.getHours())}:${fmt.pad(t.getMinutes())}`;
};

// 诊断条第一行：平台 · 系统版本 · 微信版本 · 基础库版本。新接口拿不到（老基础库）就退回 getSystemInfoSync
function sysInfo() {
  const safe = (name) => {
    try {
      return wx[name] ? wx[name]() || {} : {};
    } catch (e) {
      return {};
    }
  };
  const dev = safe("getDeviceInfo");
  const base = safe("getAppBaseInfo");
  let { platform, system, version, sdk } = { platform: dev.platform, system: dev.system, version: base.version, sdk: base.SDKVersion };
  if (!platform || !sdk) {
    const all = safe("getSystemInfoSync");
    platform = platform || all.platform || "";
    system = system || all.system || "";
    version = version || all.version || "";
    sdk = sdk || all.SDKVersion || "";
  }
  return [platform, system, version && `微信 ${version}`, sdk && `SDK ${sdk}`].filter(Boolean).join(" · ");
}

const stamp = () => {
  const t = new Date();
  return `${fmt.pad(t.getHours())}:${fmt.pad(t.getMinutes())}:${fmt.pad(t.getSeconds())}.${String(t.getMilliseconds()).padStart(3, "0")}`;
};

createPage({
  data: { tabs: TABS, filter: "all", list: [], loaded: false, diagInfo: "", diag: [] },

  onLoad(options) {
    this.filter = TABS.some((t) => t.key === options.filter) ? options.filter : "all";
    // 筛选马上进 data：从工作台「待确认认领」进来，页签第一帧就高亮「认领中」，不用等列表回来
    this.setData({ filter: this.filter, diagInfo: sysInfo() });
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { pieces } = await call("listPieces");
      this.all = pieces.map((p) => this.decorate(p));
      this.applyFilter(this.filter || "all");
    } catch (e) {
      toast((e && e.message) || "作品加载失败");
    }
  },

  // 右边一列：状态，加一行小字（在售写价格，已售写售出日期，认领中写认领人），认领中再单独一行认领时间，最后是行内操作
  decorate(p) {
    const claimerText = p.claimer ? p.claimerName || `未设昵称 · ${p.claimer.slice(-4)}` : "";
    // 和编辑页的操作一致：在售 / 已下架的「标记已售」，标记过的「撤销已售」；认领中的「同意认领」「撤销认领」
    const actions = [];
    if (p.status === "sale" || p.status === "hidden") actions.push({ act: "markSold", label: "标记已售" });
    if (p.soldAt) actions.push({ act: "unmarkSold", label: "撤销已售" });
    if (p.status === "pendingClaim") actions.push({ act: "confirm", label: "同意认领", primary: true }, { act: "revoke", label: "撤销认领", danger: true });
    const subText =
      p.status === "sale" ? `¥${fmt.yuan(p.priceFen)}` : p.status === "pendingClaim" ? claimerText : p.status === "sold" && p.soldAt ? `售出 ${p.soldAt}` : p.status === "claimed" ? `入藏 ${p.claimedAt}` : "";
    const claimAtText = p.status === "pendingClaim" ? mdTime(p.claimAt) : "";
    return Object.assign({}, p, { statusText: STATE_TEXT[p.status] || p.status, claimerText, claimAtText, subText, actions });
  },

  applyFilter(filter) {
    const all = this.all || [];
    this.filter = filter;
    this.setData({
      filter,
      loaded: true,
      tabs: TABS.map((t) => Object.assign({}, t, { count: t.key === "all" ? all.length : all.filter((p) => p.status === t.key).length })),
      list: filter === "all" ? all : all.filter((p) => p.status === filter),
    });
  },

  setFilter(e) {
    this.log("tap@tab");
    this.applyFilter(e.currentTarget.dataset.key);
  },

  edit(e) {
    this.log("tap@row");
    go.workNew(e.currentTarget.dataset.id);
  },

  // 行内操作 view 上的 touchstart / touchend / touchcancel：只记一行，看这一下有没有到、有没有被系统取消
  onActTouch(e) {
    this.log(`${e.type}@act`);
  },

  // 行内的一键操作。标记 / 撤销已售直接做；同意认领、撤销认领先弹窗问一句
  run(e) {
    const { id, act } = e.currentTarget.dataset;
    this.log(`run:${act}`);
    console.log("[作品操作]", act, id);
    const piece = (this.all || []).find((p) => p._id === id);
    if (!piece) return;
    if (act === "markSold" || act === "unmarkSold") {
      this.act(piece, act, act === "markSold" ? "已标记已售" : "已撤销已售");
      return;
    }
    const asks = {
      confirm: {
        title: "同意认领",
        content: `同意 No. ${piece.no} 的认领？同意后作品入藏到「${piece.claimerText}」名下，公开显示「已入藏」，不能再改。`,
        ok: "同意认领",
        done: "已同意，作品已入藏",
      },
      revoke: {
        title: "撤销认领",
        content: `撤销 No. ${piece.no} 的认领？作品回到在售，认领人那边「认领中」会消失。`,
        ok: "撤销认领",
        done: "已撤销",
        danger: true,
      },
    };
    const ask = asks[act];
    if (!ask) return;
    // 选项按条件拼：confirmColor 只在撤销时才给这个键。值为 undefined 的键传给 showModal，owner 的 iOS 新基础库会静默失败（弹窗不出、回调也不来）
    const opts = {
      title: ask.title,
      content: ask.content,
      confirmText: ask.ok,
      success: (res) => {
        if (res.confirm) this.act(piece, act, ask.done);
      },
    };
    if (ask.danger) opts.confirmColor = "#B3261E";
    wx.showModal(opts);
  },

  // 在途守卫：连点两下「标记已售」，第二下会先成功再失败地各 toast 一次。列表刷回来之前都算忙。
  // 调云函数期间整屏「处理中」：云函数冷启动第一次要两秒多，真机网络稍差就会超时，不遮界面就像点了没反应。
  // 失败的提示停 2.5 秒并带上原因，一闪而过等于没说
  async act(piece, action, doneText) {
    if (this.actBusy) return;
    this.actBusy = true;
    wx.showLoading({ title: "处理中", mask: true });
    let msg = "";
    let failed = false;
    try {
      await call("claimAdmin", { action, id: piece._id });
      await this.load();
      msg = doneText;
    } catch (e) {
      failed = true;
      msg = (e && e.message) || "操作没有成功";
    } finally {
      wx.hideLoading();
      this.actBusy = false;
    }
    // hideLoading 之后再提示：loading 和 toast 共用一层，谁后出谁顶掉谁
    if (failed) wx.showToast({ title: msg, icon: "none", duration: 2500 });
    else toast(msg);
  },

  // 诊断条：新的事件插到最前，最多留 DIAG_MAX 条。只写 diag 这一个键，列表不跟着重画
  log(event) {
    const diag = [`${stamp()} ${event}`].concat(this.data.diag || []).slice(0, DIAG_MAX);
    this.setData({ diag });
  },
});
