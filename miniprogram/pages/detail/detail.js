// 作品详情（单件）：图片（第一张正面、第二张反面）、展签、档案（含溯源）、物语；收藏、分享、认领；同款的其他单件。
// 首图压在状态栏下面，返回键浮在图上。站内交易关着时（utils/config.js 的 SELL_IN_APP）在售作品底栏的主按钮是「认领此件」：
// 认领只是把作品留给这个人（付款在线下完成），商家确认后入藏。
const { call, clearCache } = require("../../utils/api");
const { createPage, toast } = require("../../utils/page");
const { SELL_IN_APP } = require("../../utils/config");
const fmt = require("../../utils/format");
const go = require("../../utils/nav");
const { decorate } = require("../../utils/piece");

const NOTE = {
  sale: SELL_IN_APP ? "确认收货后，这件作品会收入你的展馆，档案随之生成。" : "每件只有一个。认领后为您保留，商家会与您联系完成购买。",
  myClaim: "这件作品已为您保留。商家确认后，它会入藏到你的展馆。",
  pendingClaim: "这件作品已被认领。",
  sold: "这件作品已经售出。",
  mine: "这件作品在你的展馆里。",
  other: "这件作品已入藏。完整的档案只在主人的展馆里展示。",
};
// 图片的顺序：第 1 张正面，第 2 张反面，再往后是旧档案留下的
const sideOf = (i) => (i === 0 ? "正面" : i === 1 ? "反面" : `第 ${i + 1} 张`);

createPage(
  {
    data: {
      id: "",
      piece: null,
      notFound: false,
      view: 0,
      src: "",
      viewLabel: "正面",
      favorited: false,
      sameSeries: [],
      specs: [],
      priceText: "",
      note: "",
      // 认领的确认半屏
      sheetVisible: false,
      leaving: false,
      claiming: false,
      claimName: "",
    },

    onLoad(options) {
      this.id = options.id;
      this.setData({ id: options.id });
    },

  onShow() {
    this.load();
  },

  async load() {
    try {
      await this.read("getPiece", { id: this.id }, (r) => this.render(r));
    } catch (e) {
      // 页面上已经有这件作品（刷新没成功）就保持原样，只有什么都没有时才显示没找到
      if (!this.data.piece) this.setData({ notFound: true });
    }
  },

  render({ piece, favorited, sameSeries }) {
    const images = piece.images && piece.images.length ? piece.images : [piece.image];
    // 回到页面时保留原来在看的那张
    const keep = images[this.data.view] ? this.data.view : 0;
    // 档案：溯源码、生产日期和当天第几件，旧作品没有这两项就不写
    const specs = [
      { k: "商品", v: piece.seriesName },
      { k: "材质", v: piece.material },
      { k: "工艺", v: piece.craft },
      { k: "尺寸", v: `${piece.size}，${piece.weight}` },
    ];
    if (piece.traceCode) specs.push({ k: "溯源码", v: piece.traceCode });
    if (piece.madeOn) specs.push({ k: "生产", v: piece.seqOfDay ? `${piece.madeOn}，当天第 ${piece.seqOfDay} 件` : piece.madeOn });
    specs.push({ k: "入档", v: piece.archivedAt });
    this.setData({
      piece: Object.assign({}, piece, { images }),
      notFound: false,
      view: keep,
      src: images[keep],
      viewLabel: sideOf(keep),
      favorited: !!favorited,
      sameSeries: decorate(sameSeries),
      priceText: fmt.yuan(piece.priceFen),
      specs,
      note: piece.myClaim ? NOTE.myClaim : piece.status === "claimed" ? (piece.mine ? NOTE.mine : NOTE.other) : NOTE[piece.status] || "",
    });
  },

  setView(e) {
      const view = Number(e.currentTarget.dataset.index);
      const src = this.data.piece.images[view];
      if (src) this.setData({ view, src, viewLabel: sideOf(view) });
    },

    // 点大图看原图
    preview() {
      wx.previewImage({ urls: this.data.piece.images, current: this.data.src });
    },

    goSeries() {
      go.series(this.data.piece.seriesId);
    },

    openRel(e) {
      go.detail(e.detail.id);
    },

    // 收藏 / 取消收藏
    async toggleFav() {
      if (this.data.favBusy) return;
      this.favBusy = true;
      try {
        const { favorited } = await call("toggleFavorite", { pieceId: this.id });
        this.setData({ favorited });
        toast(favorited ? "已收藏" : "已取消收藏");
      } catch (e) {
        toast((e && e.message) || "操作没有成功");
      }
      this.favBusy = false;
    },

    buy() {
      go.checkout(this.id);
    },

    // ---------- 认领 ----------
    openClaim() {
      this.setData({ sheetVisible: true, leaving: false, claiming: false, claimName: "" });
    },

    closeSheet() {
      if (this.data.leaving) return;
      this.setData({ leaving: true });
      setTimeout(() => this.setData({ sheetVisible: false, leaving: false }), 240);
    },

    noop() {},

    onClaimName(e) {
      this.setData({ claimName: e.detail.value });
    },

    async confirmClaim() {
      if (this.data.claiming) return;
      this.setData({ claiming: true });
      try {
        await call("claimPiece", { pieceId: this.id, name: this.data.claimName.trim() });
        wx.redirectTo({ url: `/pages/claimed/claimed?id=${this.id}&via=claim` });
      } catch (e) {
        this.setData({ claiming: false });
        const code = e && e.code;
        // 被别人抢先认领、商家刚标记了已售：关掉半屏，刷新成现在的样子（已售出就没有价格和认领按钮）
        if (code === "ALREADY_CLAIMED" || code === "SOLD") {
          this.closeSheet();
          this.load();
        } else if (code === "NOT_FOUND") {
          // 作品下架了：关掉半屏，切成「没有找到」。load() 的 catch 对页面上已有作品的失败会保持原样，所以要显式清掉；
          // 写入失败不走清缓存，读接口的那份还是在售的旧数据，也一并清掉，不然再打开这件会先按旧缓存画成在售
          this.closeSheet();
          clearCache();
          this.setData({ piece: null, notFound: true });
        }
        toast((e && e.message) || "认领没有成功，请重试");
      }
    },

    goHome() {
      go.home();
    },

    onShareAppMessage() {
      const p = this.data.piece;
      return {
        title: p ? `物相 ${p.seriesName} No. ${p.no} · ${p.name}` : "物相 · 一物一相",
        path: `/pages/detail/detail?id=${this.id}`,
        imageUrl: p ? p.image : "",
      };
    },
  },
  { onImage: true }
);
