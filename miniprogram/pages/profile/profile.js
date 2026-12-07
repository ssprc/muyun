// 我的（标签页）：头像和昵称、订单的四个状态、收藏、地址、客服。
// 商家工作台的入口只对主理人显示（本地演示模式下当前用户就是商家）。
const { call } = require("../../utils/api");
const { createPage } = require("../../utils/page");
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
  data: { user: { nickName: "", avatarUrl: "", phone: "" }, phoneText: "", owned: 0, orderStates: ORDER_STATES, isAdmin: false },

  onShow() {
    this.load();
  },

  async load() {
    call("getUser")
      .then(({ user }) => this.setData({ user, phoneText: maskPhone(user.phone) }))
      .catch(() => {});
    try {
      const [{ pieces }, { orders }] = await Promise.all([call("getGallery"), call("getOrders")]);
      const count = (key) => orders.filter((o) => o.state === key).length;
      this.setData({ owned: pieces.length, orderStates: ORDER_STATES.map((s) => Object.assign({}, s, { count: count(s.key) })) });
    } catch (e) {
      // 概况读不到不阻塞页面
    }
    call("adminCheck")
      .then(({ isAdmin }) => this.setData({ isAdmin: !!isAdmin }))
      .catch(() => {});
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
    go.workOrders();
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
