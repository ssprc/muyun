// 商家 · 作品管理：全部作品的档案和状态，点一行进去改档案。商家模式的一个根页，底栏是 workbar 组件；
// 目录管理（系列、商品、材质）的入口在「更多」，新建档案是底栏中间的加号。
// 状态筛选可以带进来（工作台的「待确认认领」点过来就是 pendingClaim）。
// 列表只做总览，不放操作按钮：行内嵌着的 button 在 owner 的机型上点不到（catchtap、bindtap 都试过）。
// 商家操作（同意认领、撤销认领、标记已售、撤销已售、撤销入藏）全在编辑页，点一行进去。认领中的行显示认领人（头像 + 昵称）和认领时间，底下提示「点这一行处理」。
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

// 认领时间写成 12.21 14:32：列表右列窄，中文环境不带年份。format.dateTime 带年份，太长
const mdTime = (ts) => {
  if (!ts) return "";
  const t = new Date(ts);
  return `${fmt.pad(t.getMonth() + 1)}.${fmt.pad(t.getDate())} ${fmt.pad(t.getHours())}:${fmt.pad(t.getMinutes())}`;
};

createPage({
  data: { tabs: TABS, filter: "all", list: [], loaded: false },

  onLoad(options) {
    this.filter = TABS.some((t) => t.key === options.filter) ? options.filter : "all";
    // 筛选马上进 data：从工作台「待确认认领」进来，页签第一帧就高亮「认领中」，不用等列表回来
    this.setData({ filter: this.filter });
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

  // 右边一列：状态，加一行小字（在售写价格，已售写售出日期，认领中写认领人），认领中再单独一行认领时间，最后提示去编辑页处理
  decorate(p) {
    const claimerText = p.claimer ? p.claimerName || `未设昵称 · ${p.claimer.slice(-4)}` : "";
    const subText =
      p.status === "sale" ? `¥${fmt.yuan(p.priceFen)}` : p.status === "pendingClaim" ? claimerText : p.status === "sold" && p.soldAt ? `售出 ${p.soldAt}` : p.status === "claimed" ? `入藏 ${p.claimedAt}` : "";
    const claimAtText = p.status === "pendingClaim" ? mdTime(p.claimAt) : "";
    // 只有认领中的行提示「点这一行处理」：它是等着商家动手的状态。其它状态点进去也能操作，但不用催
    const hint = p.status === "pendingClaim" ? "点这一行处理 ›" : "";
    return Object.assign({}, p, { statusText: STATE_TEXT[p.status] || p.status, claimerText, claimAtText, subText, hint });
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
});
