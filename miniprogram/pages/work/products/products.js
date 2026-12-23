// 商家 · 器型管理：一个器型就是一个款（数据里的 series，买家端叫「系列」）。点一行进去改名称、所属系列、品类码和可定制的材质。
const { call } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const go = require("../../../utils/nav");

createPage({
  data: { list: [], loaded: false },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { series } = await call("catalog", { action: "list" });
      this.setData({ loaded: true, list: series });
    } catch (e) {
      toast((e && e.message) || "器型加载失败");
    }
  },

  open(e) {
    go.workProduct(e.currentTarget.dataset.id);
  },

  add() {
    go.workProduct("");
  },
});
