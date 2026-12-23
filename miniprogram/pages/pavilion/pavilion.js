// 我的展馆（标签页）：已入藏的作品，顶部另有一块「认领中」——已认领、等商家确认的那几件。
// 凭档案卡输码认领的入口按 SHOW_CODE_CLAIM 隐藏（流程还在，暂不推广）。
const { createPage, toast } = require("../../utils/page");
const { SHOW_CODE_CLAIM } = require("../../utils/config");
const go = require("../../utils/nav");
const { decorate } = require("../../utils/piece");

createPage({
  data: { loading: true, pieces: [], claiming: [], showCodeClaim: SHOW_CODE_CLAIM, ownerName: "" },

  onShow() {
    this.load();
  },

  async load() {
    // 标题用昵称：「某某 的展馆」，没设昵称就是「我的展馆」。读不到不阻塞页面
    this.read("getUser", {}, ({ user }) => this.setData({ ownerName: (user && user.nickName) || "" })).catch(() => {});
    try {
      await this.read("getGallery", {}, ({ pieces, claiming }) =>
        this.setData({ loading: false, pieces: decorate(pieces), claiming: decorate(claiming || []) })
      );
    } catch (e) {
      this.setData({ loading: false });
      toast((e && e.message) || "展馆加载失败");
    }
  },

  openDetail(e) {
    go.detail(e.detail.id);
  },

  goClaim() {
    go.claim();
  },

  goHome() {
    go.home();
  },

  onShareAppMessage() {
    const first = this.data.pieces[0];
    return {
      title: "物相 · 一物一相，一件一档",
      path: "/pages/home/home",
      imageUrl: first ? first.image : "",
    };
  },
});
