// 我的（标签页）：头像和昵称、订单的四个状态、收藏、地址、客服。
// 商家模式的入口只对主理人显示；adminCheck 的结果记在本地（utils/admin.js），下次进来不用等云函数。
const { call } = require("../../utils/api");
const { createPage } = require("../../utils/page");
const { SELL_IN_APP, SHOW_CODE_CLAIM } = require("../../utils/config");
const admin = require("../../utils/admin");
const go = require("../../utils/nav");
const { setTheme } = require("../../utils/theme");

const ORDER_STATES = [
  { key: "unpaid", label: "待付款", icon: "card" },
  { key: "toShip", label: "待发货", icon: "box" },
  { key: "shipped", label: "待收货", icon: "truck" },
  { key: "done", label: "已完成", icon: "check" },
];
const maskPhone = (p) => (/^\d{11}$/.test(p || "") ? `${p.slice(0, 3)}****${p.slice(7)}` : p || "");

createPage({
  data: { loading: true, user: { nickName: "", avatarUrl: "", phone: "" }, phoneText: "", owned: 0, ownedReady: false, orderStates: ORDER_STATES, isAdmin: admin.getAdmin(), showCodeClaim: SHOW_CODE_CLAIM },

  onShow() {
    this.load();
  },

  load() {
    // 资料和入藏数同时取
    this.loadUser();
    this.loadOwned();
    call("adminCheck")
      .then(({ isAdmin }) => this.setData({ isAdmin: admin.setAdmin(isAdmin) }))
      .catch(() => {});
  },

  // 资料到了才显示这一栏（之前是骨架屏），不用占位字先顶着
  async loadUser() {
    try {
      await this.read("getUser", {}, ({ user }) => this.setData({ loading: false, user, phoneText: maskPhone(user.phone) }));
    } catch (e) {
      this.setData({ loading: false });
    }
  },

  // 入藏的件数；站内交易开着时，还有订单四个状态各几单。读不到不阻塞页面
  async loadOwned() {
    try {
      if (SELL_IN_APP) {
        const [{ pieces }, { orders }] = await Promise.all([call("getGallery"), call("getOrders")]);
        const count = (key) => orders.filter((o) => o.state === key).length;
        this.setData({ owned: pieces.length, ownedReady: true, orderStates: ORDER_STATES.map((s) => Object.assign({}, s, { count: count(s.key) })) });
      } else {
        await this.read("getGallery", {}, ({ pieces }) => this.setData({ owned: pieces.length, ownedReady: true }));
      }
    } catch (e) {
      // 概况读不到不阻塞页面
    }
  },

  goProfile() {
    go.profile();
  },

  goOrders(e) {
    const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
    go.orders(ds.state || "");
  },

  goFavorites() {
    go.favorites();
  },

  goAddresses() {
    go.addresses(false);
  },

  goClaim() {
    go.claim();
  },

  goWork() {
    go.workHome();
  },

  // 浅色美术馆 / 暗厅 两套风格
  pickTheme() {
    wx.showActionSheet({
      itemList: ["浅色美术馆", "暗厅"],
      success: (res) => {
        const theme = setTheme(res.tapIndex === 1 ? "dark" : "light");
        this.setData({ theme });
      },
    });
  },
});
