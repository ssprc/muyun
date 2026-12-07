Page({
  data: { opts: "" },
  onLoad(options) {
    this.setData({ opts: JSON.stringify(options) });
  },
  back() {
    wx.navigateBack();
  },
});
