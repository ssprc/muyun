// 商家 · 作品管理：全部作品的档案和状态，点一行进去改档案。顶上是系列、商品、材质管理的入口。
const { call } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const fmt = require("../../../utils/format");
const go = require("../../../utils/nav");

const TABS = [
  { key: "all", label: "全部" },
  { key: "sale", label: "在售" },
  { key: "pendingClaim", label: "待认领" },
  { key: "claimed", label: "已入藏" },
];
const STATE_TEXT = { sale: "在售", pendingClaim: "线下已售，待认领", claimed: "已入藏", sold: "已售出，待发货" };
// 右边第二行：在售的写价格，其余写去向。已入藏的不写，状态那一行已经有了
const SOLD_TEXT = { pendingClaim: "线下售出", sold: "已售出" };

createPage({
  data: { tabs: TABS, filter: "all", list: [], loaded: false },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { pieces } = await call("listPieces");
      this.all = pieces.map((p) =>
        Object.assign({}, p, {
          statusText: STATE_TEXT[p.status] || p.status,
          priceText: p.status === "sale" ? `¥${fmt.yuan(p.priceFen)}` : SOLD_TEXT[p.status] || "",
        })
      );
      this.applyFilter(this.data.filter);
    } catch (e) {
      toast((e && e.message) || "作品加载失败");
    }
  },

  applyFilter(filter) {
    const all = this.all || [];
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

  goNew() {
    go.workNew("");
  },

  goFamilies() {
    go.workFamilies();
  },

  goProducts() {
    go.workProducts();
  },

  goMaterials() {
    go.workMaterials();
  },
});
