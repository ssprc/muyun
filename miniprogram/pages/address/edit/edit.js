// 新建 / 编辑收货地址。带 id 进来是编辑，可以删除。
const { call } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const go = require("../../../utils/nav");

const RULES = {
  name: (v) => (v.trim() ? "" : "请填写收件人姓名"),
  phone: (v) => (/^1\d{10}$/.test(v.replace(/\s/g, "")) ? "" : "请填写 11 位手机号"),
  detail: (v) => (v.trim() ? "" : "请填写街道和门牌号"),
};
const emptyForm = () => ({ name: "", phone: "", region: "", detail: "" });

createPage({
  data: {
    id: "",
    form: emptyForm(),
    errors: {},
    focus: "",
    regionArr: ["浙江省", "杭州市", "西湖区"],
    isDefault: false,
    saving: false,
  },

  onLoad(options) {
    this.id = options.id || "";
    this.ready = false;
  },

  onShow() {
    if (this.id && !this.ready) this.load();
  },

  async load() {
    try {
      const { addresses } = await call("getAddresses");
      const a = addresses.find((x) => x._id === this.id);
      if (!a) {
        toast("没有找到这个地址");
        return;
      }
      this.ready = true;
      this.setData({
        id: a._id,
        form: { name: a.name, phone: a.phone, region: a.region.join(" "), detail: a.detail },
        regionArr: a.region.slice(),
        isDefault: !!a.isDefault,
      });
    } catch (e) {
      toast((e && e.message) || "地址加载失败");
    }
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

  toggleDefault() {
    this.setData({ isDefault: !this.data.isDefault });
  },

  validate() {
    const errors = {};
    Object.keys(RULES).forEach((k) => {
      const msg = RULES[k](this.data.form[k] || "");
      if (msg) errors[k] = msg;
    });
    if (!(this.data.form.region || "").trim()) errors.region = "请填写省、市、区";
    this.setData({ errors });
    return !Object.keys(errors).length;
  },

  async save() {
    if (this.data.saving) return;
    if (!this.validate()) return;
    const f = this.data.form;
    this.setData({ saving: true });
    try {
      await call("saveAddress", {
        id: this.id,
        address: { name: f.name, phone: f.phone, region: this.data.regionArr, detail: f.detail, isDefault: this.data.isDefault },
      });
      toast(this.id ? "地址已更新" : "地址已添加");
      wx.navigateBack({ delta: 1 });
    } catch (e) {
      this.setData({ saving: false });
      toast((e && e.message) || "保存失败");
    }
  },

  remove() {
    wx.showModal({
      title: "删除地址",
      content: "删掉之后找不回来，确定删除吗？",
      confirmText: "删除",
      confirmColor: "#B3261E",
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await call("deleteAddress", { id: this.id });
          toast("地址已删除");
          wx.navigateBack({ delta: 1 });
        } catch (e) {
          toast((e && e.message) || "删除失败");
        }
      },
    });
  },

  // 从下单页直接进来新建、又不想填了：回下单页
  back() {
    wx.navigateBack({ delta: 1 });
  },
});
