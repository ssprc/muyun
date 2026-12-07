// 确认订单：从地址簿选一个地址 → 提交订单 → 支付弹层。
// 第一次买、地址簿是空的时候，直接在页面上填一个，保存后进地址簿。
const { call } = require("../../utils/api");
const { USE_MOCK } = require("../../utils/config");
const { createPage, toast } = require("../../utils/page");
const fmt = require("../../utils/format");
const go = require("../../utils/nav");
const { pay: payOrder } = require("../../utils/pay");

const RULES = {
  name: (v) => (v.trim() ? "" : "请填写收件人姓名"),
  phone: (v) => (/^1\d{10}$/.test(v.replace(/\s/g, "")) ? "" : "请填写 11 位手机号"),
  region: (v) => (v.trim() ? "" : "请填写省、市、区"),
  detail: (v) => (v.trim() ? "" : "请填写街道和门牌号"),
};
const emptyForm = () => ({ name: "", phone: "", region: "", detail: "" });
// 地址簿里的地址在页面上显示成一行的样子
const flat = (a) => ({ name: a.name, phone: a.phone, region: a.region.join(" "), detail: a.detail });

createPage({
  data: {
    piece: null,
    priceText: "",
    gone: false,
    goneReason: "",
    demo: USE_MOCK,
    address: null,
    editing: false,
    form: emptyForm(),
    errors: {},
    focus: "",
    regionArr: ["浙江省", "杭州市", "西湖区"],
    busy: false,
    sheetVisible: false,
    leaving: false,
    paying: false,
  },

  onLoad(options) {
    this.id = options.id;
    this.chosenId = "";
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { piece } = await call("getPiece", { id: this.id });
      if (piece.status !== "sale") {
        this.setData({
          gone: true,
          goneReason: piece.status === "sold" ? "这件作品刚刚售出。" : "这件作品现在不在售。",
        });
        return;
      }
      const patch = { piece, priceText: fmt.yuan(piece.priceFen), gone: false };

      // 从地址簿选回来的那个地址
      const picked = getApp().globalData.pickAddressId;
      if (picked) {
        this.chosenId = picked;
        getApp().globalData.pickAddressId = "";
      }
      const { addresses } = await call("getAddresses");
      const address = addresses.find((a) => a._id === this.chosenId) || addresses.find((a) => a.isDefault) || addresses[0] || null;
      this.chosenId = address ? address._id : "";
      patch.address = address ? flat(address) : null;
      // 有地址就显示地址；没有就展开表单让买家填
      if (address) {
        patch.editing = false;
        patch.errors = {};
      } else {
        patch.editing = true;
      }
      this.setData(patch);
    } catch (e) {
      this.setData({ gone: true, goneReason: (e && e.message) || "没有找到这件作品" });
    }
  },

  openDetail() {
    go.detail(this.id);
  },

  goHome() {
    go.home();
  },

  pickAddress() {
    go.addresses(true);
  },

  editAddress() {
    if (this.chosenId) go.addressEdit(this.chosenId);
  },

  // 没有地址时收起 / 展开表单
  toggleEdit() {
    this.setData({ editing: !this.data.editing, errors: {} });
  },

  onField(e) {
    const key = e.currentTarget.dataset.key;
    const patch = { [`form.${key}`]: e.detail.value };
    if (this.data.errors[key]) patch[`errors.${key}`] = "";
    this.setData(patch);
  },

  onFocus(e) {
    this.setData({ focus: e.currentTarget.dataset.key });
  },

  // 离开输入框时，只有空着才提示
  onBlur(e) {
    const key = e.currentTarget.dataset.key;
    const value = e.detail.value || "";
    this.setData({ focus: "", [`errors.${key}`]: value.trim() ? "" : RULES[key](value) });
  },

  onRegion(e) {
    const value = (e.detail.value || []).slice(0, 3);
    this.setData({ regionArr: value, "form.region": value.join(" "), "errors.region": "" });
  },

  validate() {
    const errors = {};
    Object.keys(RULES).forEach((k) => {
      const msg = RULES[k](this.data.form[k] || "");
      if (msg) errors[k] = msg;
    });
    this.setData({ errors });
    return !Object.keys(errors).length;
  },

  // 填好的地址存进地址簿，第一条自动成为默认
  async saveAddress() {
    if (!this.validate()) return;
    const f = this.data.form;
    try {
      const { id } = await call("saveAddress", {
        id: "",
        address: { name: f.name, phone: f.phone, region: this.data.regionArr, detail: f.detail, isDefault: false },
      });
      this.chosenId = id;
      toast("地址已保存");
      this.load();
    } catch (e) {
      toast((e && e.message) || "地址没有保存");
    }
  },

  async placeOrder() {
    if (this.data.busy) return;
    if (!this.chosenId) {
      this.setData({ editing: true });
      toast("请先填写收货地址");
      return;
    }
    this.setData({ busy: true });
    try {
      const { order } = await call("createOrder", { pieceId: this.id, addressId: this.chosenId });
      this.order = order;
      this.setData({ busy: false, sheetVisible: true, leaving: false });
    } catch (e) {
      this.setData({ busy: false, gone: true, goneReason: (e && e.message) || "下单失败" });
    }
  },

  closeSheet() {
    if (this.data.paying) return;
    this.setData({ leaving: true });
    setTimeout(() => this.setData({ sheetVisible: false, leaving: false }), 240);
  },

  noop() {},

  // 支付成功后用 reLaunch 打开订单页：返回键不再回到下单流程
  async pay() {
    if (this.data.paying) return;
    this.setData({ paying: true });
    try {
      const order = await payOrder(this.order._id);
      wx.reLaunch({ url: `/pages/order/order?id=${order._id}` });
    } catch (e) {
      this.setData({ paying: false, sheetVisible: false, leaving: false });
      const msg = (e && e.message) || "支付没有完成";
      if (["SOLD", "EXPIRED", "CLOSED"].includes(e && e.code)) this.setData({ gone: true, goneReason: msg });
      else toast(msg);
    }
  },
});
