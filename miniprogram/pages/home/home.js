// 首页：轮播图 + 在售作品卡片。所有人打开看到的内容都一样，数据来自后台。
const { clearCache } = require("../../utils/api");
const { USE_MOCK } = require("../../utils/config");
const { createPage, toast } = require("../../utils/page");
const go = require("../../utils/nav");
const { resetMock } = require("../../utils/mock");
const { decorate } = require("../../utils/piece");
const layout = require("../../utils/layout");

createPage({
  data: {
    loading: true,
    netError: false,
    retries: 0,
    canRetry: true,
    errorCode: "",
    banners: [],
    bannerIndex: 0,
    trackLeft: 0,
    pieces: [],
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      await this.read("getHome", {}, (r) => this.render(r));
    } catch (e) {
      const code = (e && (e.errCode || e.code)) || "NET";
      this.setData({ loading: false, netError: true, errorCode: `WX-${String(code).slice(0, 4).toUpperCase()}` });
    }
  },

  render({ banners, pieces }) {
    // 轮播还是原来那几张：不把正在看的那一张拉回第一张
    const old = this.data.banners;
    const same = banners.length === old.length && banners.every((b, i) => b._id === old[i]._id);
    this.setData({
      loading: false,
      netError: false,
      banners,
      pieces: decorate(pieces),
      bannerIndex: same ? this.data.bannerIndex : 0,
      trackLeft: same ? this.data.trackLeft : 0,
    });
  },

  retry() {
    const retries = this.data.retries + 1;
    this.setData({ retries, canRetry: retries < 3, loading: true, netError: false });
    this.load();
  },

  // 轮播滑到第几张：横向滚动距离 ÷ 一屏宽度
  onTrackScroll(e) {
    const left = (e.detail && e.detail.scrollLeft) || 0;
    const width = layout.get().windowWidth - 40;
    const index = Math.min(this.data.banners.length - 1, Math.max(0, Math.round(left / width)));
    if (index !== this.data.bannerIndex) this.setData({ bannerIndex: index });
  },

  // 点小圆点跳到某一张
  jumpBanner(e) {
    const index = Number(e.currentTarget.dataset.index);
    this.setData({ bannerIndex: index, trackLeft: index * (layout.get().windowWidth - 40) });
  },

  openBanner(e) {
    const b = this.data.banners[e.currentTarget.dataset.index];
    if (!b) return;
    if (b.linkType === "series") go.series(b.linkId);
    else if (b.linkType === "piece") go.detail(b.linkId);
  },

  openDetail(e) {
    go.detail(e.detail.id);
  },

  goShop() {
    go.shop();
  },

  // 演示模式下长按招牌，把演示数据恢复成初始状态
  resetDemo() {
    if (!USE_MOCK) return;
    wx.showModal({
      title: "重置演示数据",
      content: "作品、订单、收藏和地址会恢复成初始的演示状态。",
      confirmText: "重置",
      success: (res) => {
        if (!res.confirm) return;
        resetMock();
        clearCache();
        this.setData({ retries: 0, canRetry: true });
        this.load();
        toast("演示数据已重置");
      },
    });
  },

  onShareAppMessage() {
    return { title: "物相 · 一物一相，一件一档", path: "/pages/home/home" };
  },
});
