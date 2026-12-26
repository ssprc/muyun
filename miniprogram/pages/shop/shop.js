// 系列：顶上按分类切换，下面是系列（商家端叫器型）的列表。点一个系列进去看它下面的所有作品。
const { createPage, toast } = require("../../utils/page");
const go = require("../../utils/nav");

const ALL = "全部系列";

// 有货的排前面，售罄的（onSaleCount 为 0）置后；两组里各自保持原来的先后
const soldOutLast = (list) => list.filter((s) => s.onSaleCount > 0).concat(list.filter((s) => !(s.onSaleCount > 0)));

createPage({
  data: { loading: true, families: [], familyId: "", familyName: ALL, all: [], series: [] },

  onShow() {
    this.load();
  },

  async load() {
    try {
      await this.read("getSeries", {}, (r) => this.render(r));
    } catch (e) {
      this.setData({ loading: false });
      toast((e && e.message) || "系列加载失败");
    }
  },

  render({ families, series }) {
    this.setData({ loading: false, families, all: series });
    this.applyFilter(this.data.familyId);
  },

  // 选了哪个分类，下面就只显示这个分类下的系列。没选、或者这个分类已经没有了，就显示全部。售罄的都排在最后
  applyFilter(id) {
    const family = this.data.families.find((f) => f._id === id);
    const familyId = family ? id : "";
    this.setData({
      familyId,
      familyName: family ? family.name : ALL,
      series: soldOutLast(family ? this.data.all.filter((s) => s.familyId === id) : this.data.all),
    });
  },

  setFamily(e) {
    this.applyFilter(e.currentTarget.dataset.id);
  },

  openSeries(e) {
    go.series(e.currentTarget.dataset.id);
  },
});
