// 商家 · 作品管理：全部作品的档案和状态，点一行进去改档案。商家模式的一个根页，底栏是 workbar 组件；
// 目录管理（系列、商品、材质）的入口在「更多」，新建档案是底栏中间的加号。
// 状态筛选可以带进来（工作台的「待确认认领」点过来就是 pendingClaim）。
// 每行的操作：在售的可以「标记已售」；已售的可以「撤销已售」；认领中的显示认领人，可以「确认入藏」「撤销认领」。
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

createPage({
  data: { tabs: TABS, filter: "all", list: [], loaded: false },

  onLoad(options) {
    this.filter = TABS.some((t) => t.key === options.filter) ? options.filter : "all";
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

  // 右边一列：状态，加一行小字（在售写价格，已售写售出日期，认领中写认领人），再加操作
  decorate(p) {
    const claimerText = p.claimer ? p.claimerName || `未设昵称 · ${p.claimer.slice(-4)}` : "";
    const actions = [];
    if (p.status === "sale" || p.status === "hidden") actions.push({ key: "markSold", label: "标记已售" });
    if (p.soldAt) actions.push({ key: "unmarkSold", label: "撤销已售" });
    if (p.status === "pendingClaim") {
      actions.push({ key: "confirm", label: "确认入藏" }, { key: "revoke", label: "撤销认领", danger: true });
    }
    const subText =
      p.status === "sale" ? `¥${fmt.yuan(p.priceFen)}` : p.status === "pendingClaim" ? claimerText : p.status === "sold" && p.soldAt ? `售出 ${p.soldAt}` : p.status === "claimed" ? `入藏 ${p.claimedAt}` : "";
    return Object.assign({}, p, { statusText: STATE_TEXT[p.status] || p.status, claimerText, subText, actions });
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
    this.applyFilter(e.currentTarget.dataset.key);
  },

  edit(e) {
    go.workNew(e.currentTarget.dataset.id);
  },

  // 行内的操作按钮。标记/撤销已售直接做；确认入藏和撤销认领先问一句
  run(e) {
    const { id, act } = e.currentTarget.dataset;
    const piece = (this.all || []).find((p) => p._id === id);
    if (!piece) return;
    if (act === "markSold" || act === "unmarkSold") {
      this.act(piece, act, act === "markSold" ? "已标记已售" : "已撤销已售");
      return;
    }
    const asks = {
      confirm: {
        title: "确认入藏",
        content: `把 No. ${piece.no} 确认入藏给「${piece.claimerText}」？入藏后公开显示「已入藏」，不能再改。`,
        ok: "确认入藏",
        done: "已确认入藏",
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
    wx.showModal({
      title: ask.title,
      content: ask.content,
      confirmText: ask.ok,
      confirmColor: ask.danger ? "#B3261E" : undefined,
      success: async (res) => {
        if (!res.confirm) return;
        this.act(piece, act, ask.done);
      },
    });
  },

  async act(piece, action, doneText) {
    try {
      await call("claimAdmin", { action, id: piece._id });
      toast(doneText);
      this.load();
    } catch (e) {
      toast((e && e.message) || "操作没有成功");
    }
  },
});
