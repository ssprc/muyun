// tab page: checks tab state kept across switchTab and navigateBack at the stack root
Page({
  data: { visits: 0, backErr: "" },
  onShow() {
    this.setData({ visits: this.data.visits + 1 });
  },
  goThird() {
    wx.navigateTo({ url: "/pages/third/third?x=1" });
  },
  goIndex() {
    wx.switchTab({ url: "/pages/index/index" });
  },
  backAtRoot() {
    wx.navigateBack({ delta: 1, fail: (e) => this.setData({ backErr: e.errMsg }) });
  },
});
