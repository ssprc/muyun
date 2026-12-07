// 收货地址簿。带 select=1 进来是"选一个地址"：点一条就返回给下单页。
const { call } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const go = require("../../../utils/nav");

createPage({
  data: { addresses: [], select: false, loaded: false },

  onLoad(options) {
    this.select = options.select === "1";
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { addresses } = await call("getAddresses");
      this.setData({ addresses, select: this.select, loaded: true });
    } catch (e) {
      toast((e && e.message) || "地址加载失败");
    }
  },

  // 选地址模式下点一条就用它；否则进去编辑
  pick(e) {
    if (!this.select) {
      this.edit(e);
      return;
    }
    getApp().globalData.pickAddressId = e.currentTarget.dataset.id;
    wx.navigateBack({ delta: 1 });
  },

  add() {
    go.addressEdit("");
  },

  edit(e) {
    go.addressEdit(e.currentTarget.dataset.id);
  },
});
