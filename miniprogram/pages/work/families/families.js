// 商家 · 系列管理：系列是买家端顶部的那排切换（买家那边叫「分类」，比如「红木×文玩」）。添加、改名、上下移、删除空系列。
const { call } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");

createPage({
  data: { name: "", list: [], busy: false, loaded: false },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { families } = await call("catalog", { action: "list" });
      this.setData({ list: families, loaded: true });
    } catch (e) {
      toast((e && e.message) || "系列加载失败");
    }
  },

  onName(e) {
    this.setData({ name: e.detail.value });
  },

  // 添加：点「添加」或在键盘上按回车
  async add() {
    const name = this.data.name.trim();
    if (!name) {
      toast("请填写系列名称");
      return;
    }
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      const { families } = await call("catalog", { action: "saveFamily", name });
      this.setData({ list: families, name: "", busy: false });
    } catch (e) {
      this.setData({ busy: false });
      toast((e && e.message) || "没有保存成功");
    }
  },

  // 改名：在弹出来的框里改
  rename(e) {
    const row = this.data.list.find((f) => f._id === e.currentTarget.dataset.id);
    if (!row) return;
    wx.showModal({
      title: "重命名系列",
      editable: true,
      content: row.name,
      placeholderText: "系列名称",
      success: async (res) => {
        if (!res.confirm) return;
        try {
          const { families } = await call("catalog", { action: "saveFamily", id: row._id, name: res.content });
          this.setData({ list: families });
        } catch (err) {
          toast((err && err.message) || "没有保存成功");
        }
      },
    });
  },

  // 上移、下移：先在页面上换位置，再把整个顺序交给后端
  async move(e) {
    const { id, step } = e.currentTarget.dataset;
    const list = this.data.list.slice();
    const i = list.findIndex((f) => f._id === id);
    const j = i + Number(step);
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    this.setData({ list });
    try {
      const { families } = await call("catalog", { action: "sortFamilies", ids: list.map((f) => f._id) });
      this.setData({ list: families });
    } catch (err) {
      toast((err && err.message) || "顺序没有保存成功");
      this.load();
    }
  },

  // 系列下还有器型的不能删，所以删除只在空的系列上出现
  remove(e) {
    const row = this.data.list.find((f) => f._id === e.currentTarget.dataset.id);
    if (!row) return;
    wx.showModal({
      title: "删除系列",
      content: `确定删除「${row.name}」吗？`,
      confirmColor: "#B3261E",
      success: async (res) => {
        if (!res.confirm) return;
        try {
          const { families } = await call("catalog", { action: "removeFamily", id: row._id });
          this.setData({ list: families });
        } catch (err) {
          toast((err && err.message) || "没有删除");
        }
      },
    });
  },
});
