// 商家 · 作品管理：全部作品的档案和状态，点一行进去改档案。商家模式的一个根页，底栏是 workbar 组件；
// 目录管理（系列、器型、材质）的入口在「更多」，新建档案是底栏中间的加号。
// 状态页签可以带进来（工作台的「待确认认领」点过来就是 pendingClaim）。
// 页签下面还有三个维度一起筛：关键词（名字、No.、认领码、溯源码）、分类、器型。列表是一次拉全量的，筛选都在本地算；
// 页签上的计数是全部作品的状态计数，不随这三个变。
// 行里有一键操作（同意认领 / 撤销认领 / 标记已售 / 撤销已售），编辑页那套操作也都在，两条路都通。
// 行内的入口用 view 不用 button：owner 的真机上，嵌在可点行里的 button 收不到点击，不嵌在可点 view 里的 button 都通。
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
const ALL = "全部";

// 认领时间写成 12.21 14:32：列表右列窄，中文环境不带年份。format.dateTime 带年份，太长
const mdTime = (ts) => {
  if (!ts) return "";
  const t = new Date(ts);
  return `${fmt.pad(t.getMonth() + 1)}.${fmt.pad(t.getDate())} ${fmt.pad(t.getHours())}:${fmt.pad(t.getMinutes())}`;
};

// 编号归一：去掉「No. 」和前导零，输 7、0007、No. 0007 都对应 No. 0007
const plainNo = (s) => String(s == null ? "" : s).toLowerCase().replace(/^no\.?\s*/, "").replace(/^0+/, "");

// 关键词匹配：名字、溯源码是子串（不分大小写）；编号归一后整串相等；认领码整串相等（它是完整的一串，按子串比的话输一个数字会捞出一堆）
function matchesKeyword(p, raw) {
  const q = String(raw || "").trim().toLowerCase();
  if (!q) return true;
  if ((p.name || "").toLowerCase().includes(q)) return true;
  if ((p.traceCode || "").toLowerCase().includes(q)) return true;
  if ((p.claimCode || "").toLowerCase() === q) return true;
  const no = plainNo(q);
  return !!no && plainNo(p.no) === no;
}

const nameOf = (list, id) => {
  const x = (list || []).find((o) => o._id === id);
  return x ? x.name : id;
};

createPage({
  data: {
    tabs: TABS, filter: "all", list: [], loaded: false,
    keyword: "", familyId: "", seriesId: "",
    chips: [], emptyFiltered: false,
    sheetVisible: false, leaving: false,
    pickFamilyId: "", pickSeriesId: "", pickFamilyNames: [ALL], pickFamilyIndex: 0, pickSeriesNames: [ALL], pickSeriesIndex: 0,
  },

  onLoad(options) {
    this.filter = TABS.some((t) => t.key === options.filter) ? options.filter : "all";
    // 筛选马上进 data：从工作台「待确认认领」进来，页签第一帧就高亮「认领中」，不用等列表回来
    this.setData({ filter: this.filter });
  },

  onShow() {
    this.load();
  },

  onUnload() {
    clearTimeout(this.searchTimer);
  },

  async load() {
    try {
      const { pieces } = await call("listPieces");
      this.all = pieces.map((p) => this.decorate(p));
      this.buildOptions();
      // 选着的分类 / 器型在重新读回来的列表里没有了（那几件被删了或换了器型），条件跟着清掉，不然筛不出东西又没标签可去
      const stale = {};
      if (this.data.familyId && !this.familyOptions.some((f) => f._id === this.data.familyId)) stale.familyId = "";
      if (this.data.seriesId && !this.seriesOptions.some((s) => s._id === this.data.seriesId)) stale.seriesId = "";
      if (Object.keys(stale).length) this.setData(stale);
      this.applyFilter(this.filter || "all");
    } catch (e) {
      toast((e && e.message) || "作品加载失败");
    }
  },

  // 分类、器型的选项从作品里去重得到，按作品里出现的顺序（列表按编号排）。没归分类的器型、没有器型的作品不进选项，它们在「全部」里
  buildOptions() {
    this.familyOptions = [];
    this.seriesOptions = [];
    const seenFamily = new Set();
    const seenSeries = new Set();
    (this.all || []).forEach((p) => {
      if (p.familyId && p.familyName && !seenFamily.has(p.familyId)) {
        seenFamily.add(p.familyId);
        this.familyOptions.push({ _id: p.familyId, name: p.familyName });
      }
      if (p.seriesId && p.seriesName && !seenSeries.has(p.seriesId)) {
        seenSeries.add(p.seriesId);
        this.seriesOptions.push({ _id: p.seriesId, name: p.seriesName, familyId: p.familyId || "" });
      }
    });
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

  // 页签、分类、器型、关键词一起算，四个条件是「且」。页签计数按全部作品算，不随关键词和筛选变
  applyFilter(filter) {
    const all = this.all || [];
    this.filter = filter;
    const { keyword, familyId, seriesId } = this.data;
    const inTab = filter === "all" ? all : all.filter((p) => p.status === filter);
    const list = inTab.filter((p) => (!familyId || p.familyId === familyId) && (!seriesId || p.seriesId === seriesId) && matchesKeyword(p, keyword));
    const chips = [];
    if (familyId) chips.push({ key: "familyId", label: nameOf(this.familyOptions, familyId) });
    if (seriesId) chips.push({ key: "seriesId", label: nameOf(this.seriesOptions, seriesId) });
    this.setData({
      filter,
      loaded: true,
      tabs: TABS.map((t) => Object.assign({}, t, { count: t.key === "all" ? all.length : all.filter((p) => p.status === t.key).length })),
      list,
      chips,
      // 这个页签本来有作品，被关键词 / 分类 / 器型筛没了，空态提示换成「没有符合的作品」
      emptyFiltered: inTab.length > 0 && list.length === 0,
    });
  },

  setFilter(e) {
    this.applyFilter(e.currentTarget.dataset.key);
  },

  // 搜索即时过滤，防抖 200ms；输入框的值马上进 data（清空按钮跟着出），列表晚一点算
  onKeyword(e) {
    this.setData({ keyword: e.detail.value });
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.applyFilter(this.filter), 200);
  },

  // 键盘上的「搜索」键只是收起键盘；列表不等防抖，马上算
  onSearchConfirm(e) {
    this.setData({ keyword: e.detail.value });
    clearTimeout(this.searchTimer);
    this.applyFilter(this.filter);
  },

  clearKeyword() {
    clearTimeout(this.searchTimer);
    this.setData({ keyword: "" });
    this.applyFilter(this.filter);
  },

  // 面板里选了分类，器型只列这个分类下的；选着的器型不在里面就清掉
  narrowedSeries(familyId) {
    return (this.seriesOptions || []).filter((s) => !familyId || s.familyId === familyId);
  },

  sheetView(pickFamilyId, pickSeriesId) {
    const series = this.narrowedSeries(pickFamilyId);
    if (pickSeriesId && !series.some((s) => s._id === pickSeriesId)) pickSeriesId = "";
    return {
      pickFamilyId,
      pickSeriesId,
      pickFamilyNames: [ALL].concat((this.familyOptions || []).map((f) => f.name)),
      // 「全部」在第 0 项，选中的序号是选项里的位置加一；没选中就是 -1 + 1 = 0
      pickFamilyIndex: (this.familyOptions || []).findIndex((f) => f._id === pickFamilyId) + 1,
      pickSeriesNames: [ALL].concat(series.map((s) => s.name)),
      pickSeriesIndex: series.findIndex((s) => s._id === pickSeriesId) + 1,
    };
  },

  // 筛选面板：打开时带着现在的条件，改的是草稿，「确定」才生效；「重置」把草稿清成全部
  openSheet() {
    this.setData(Object.assign({ sheetVisible: true, leaving: false }, this.sheetView(this.data.familyId, this.data.seriesId)));
  },

  closeSheet() {
    if (this.data.leaving) return;
    this.setData({ leaving: true });
    setTimeout(() => this.setData({ sheetVisible: false, leaving: false }), 240);
  },

  onPickFamily(e) {
    const i = Number(e.detail.value);
    const f = this.familyOptions[i - 1];
    this.setData(this.sheetView(f ? f._id : "", this.data.pickSeriesId));
  },

  onPickSeries(e) {
    const i = Number(e.detail.value);
    const s = this.narrowedSeries(this.data.pickFamilyId)[i - 1];
    this.setData(this.sheetView(this.data.pickFamilyId, s ? s._id : ""));
  },

  resetSheet() {
    this.setData(this.sheetView("", ""));
  },

  confirmSheet() {
    const { pickFamilyId, pickSeriesId } = this.data;
    this.setData({ familyId: pickFamilyId, seriesId: pickSeriesId });
    this.applyFilter(this.filter);
    this.closeSheet();
  },

  noop() {},

  // 点标签上的 × 去掉那一条
  removeChip(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ [key]: "" });
    this.applyFilter(this.filter);
  },

  edit(e) {
    go.workNew(e.currentTarget.dataset.id);
  },

  // 行内的一键操作。标记 / 撤销已售直接做；同意认领、撤销认领先弹窗问一句
  run(e) {
    const { id, act } = e.currentTarget.dataset;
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
    // 选项按条件拼：confirmColor 只在撤销时才给这个键。值为 undefined 的键传给 showModal，iOS 的新基础库会静默失败（弹窗不出、回调也不来）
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
});
