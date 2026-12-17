// 首页：通栏的首图轮播 + 在售作品卡片。所有人打开看到的内容都一样，数据来自后台。
const { clearCache } = require("../../utils/api");
const { USE_MOCK } = require("../../utils/config");
const { createPage, toast } = require("../../utils/page");
const go = require("../../utils/nav");
const { resetMock } = require("../../utils/mock");
const { decorate } = require("../../utils/piece");
const layout = require("../../utils/layout");
const theme = require("../../utils/theme");

// 首图压顶的页面：每次进页面状态栏先设成白字（createPage 的 onImage），之后由 syncBar 按滚动位置换色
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
    // 首图在不在：加载中和有轮播图时，招牌浮在首图上，状态栏用白字
    hero: true,
    // 浮在首图上的招牌的透明度：1 不透明，0 看不见
    mastAlpha: 1,
  },

  onShow() {
    // 状态栏刚被设成白字；切走前已经滑过首图的话，这里按记下的位置换回来
    this.cover = true;
    this.syncBar(this.top || 0);
    this.load();
  },

  async load() {
    try {
      await this.read("getHome", {}, (r) => this.render(r));
    } catch (e) {
      const code = (e && (e.errCode || e.code)) || "NET";
      this.setData({ loading: false, netError: true, errorCode: `WX-${String(code).slice(0, 4).toUpperCase()}`, hero: false });
      this.syncBar(this.top || 0);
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
      hero: banners.length > 0,
    });
    this.syncBar(this.top || 0);
  },

  retry() {
    const retries = this.data.retries + 1;
    this.setData({ retries, canRetry: retries < 3, loading: true, netError: false, hero: true });
    this.syncBar(this.top || 0);
    this.load();
  },

  // 页面滚动。招牌在下滑 statusBarHeight + 48（正好是招牌自己的底边）这段距离里渐隐；
  // 首图是正方形，高度等于屏宽：它滑出状态栏以后，状态栏和胶囊按钮换回深色
  onPageScroll(e) {
    this.syncBar((e && e.scrollTop) || 0);
  },

  syncBar(top) {
    top = Math.max(0, top || 0);
    this.top = top;
    // 透明度分成 20 级：同一级里不再 setData，级与级之间由样式表的过渡补上
    const alpha = Math.round(Math.max(0, 1 - top / (this.data.statusBarHeight + 48)) * 20) / 20;
    if (alpha !== this.data.mastAlpha) this.setData({ mastAlpha: alpha });
    const cover = !!this.data.hero && top < layout.get().windowWidth - this.data.statusBarHeight;
    if (cover !== this.cover) {
      this.cover = cover;
      theme.applyBar(this.data.theme, cover);
    }
  },

  // 轮播滑到第几张：横向滚动距离 ÷ 一屏宽度（首图通栏，一张就是一屏宽）
  onTrackScroll(e) {
    const left = (e.detail && e.detail.scrollLeft) || 0;
    const index = Math.min(this.data.banners.length - 1, Math.max(0, Math.round(left / layout.get().windowWidth)));
    if (index !== this.data.bannerIndex) this.setData({ bannerIndex: index });
  },

  // 点小圆点跳到某一张
  jumpBanner(e) {
    const index = Number(e.currentTarget.dataset.index);
    this.setData({ bannerIndex: index, trackLeft: index * layout.get().windowWidth });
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
}, { onImage: true });
