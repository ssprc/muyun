// 商家 · 材质管理：作品录入时从这里选材质，不用手打。每个材质有一个材质码，进溯源码。添加、改名、改码、删除没被用到的。
const { call } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");

const emptyForm = () => ({ id: "", name: "", code: "" });
const CODE = /^[A-Z0-9]{1,4}$/;

createPage({
  data: { form: emptyForm(), list: [], busy: false, loaded: false },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const { materials } = await call("catalog", { action: "list" });
      this.setData({ list: materials, loaded: true });
    } catch (e) {
      toast((e && e.message) || "材质加载失败");
    }
  },

  onField(e) {
    this.setData({ [`form.${e.currentTarget.dataset.key}`]: e.detail.value });
  },

  // 材质码里的字母统一存成大写
  onCode(e) {
    this.setData({ "form.code": e.detail.value.toUpperCase() });
  },

  // 点一行的「改」：把这一条填进上面的表单，按钮变成「保存修改」
  edit(e) {
    const m = this.data.list.find((x) => x._id === e.currentTarget.dataset.id);
    if (m) this.setData({ form: { id: m._id, name: m.name, code: m.code || "" } });
  },

  cancelEdit() {
    this.setData({ form: emptyForm() });
  },

  validate() {
    if (!this.data.form.name.trim()) return "请填写材质名称";
    if (!CODE.test(this.data.form.code)) return "材质码是 1 到 4 位字母或数字";
    return "";
  },

  async save() {
    if (this.data.busy) return;
    const problem = this.validate();
    if (problem) {
      toast(problem);
      return;
    }
    const f = this.data.form;
    this.setData({ busy: true });
    try {
      const { materials } = await call("catalog", { action: "saveMaterial", id: f.id, name: f.name.trim(), code: f.code });
      this.setData({ list: materials, form: emptyForm(), busy: false });
      toast(f.id ? "已保存" : "已添加");
    } catch (e) {
      this.setData({ busy: false });
      toast((e && e.message) || "没有保存成功");
    }
  },

  // 有作品在用、或有商品把它列为可定制的材质时不能删，所以删除只在这两种都没有时出现
  remove(e) {
    const row = this.data.list.find((m) => m._id === e.currentTarget.dataset.id);
    if (!row) return;
    wx.showModal({
      title: "删除材质",
      content: `确定删除「${row.name}」吗？`,
      confirmColor: "#B3261E",
      success: async (res) => {
        if (!res.confirm) return;
        try {
          const { materials } = await call("catalog", { action: "removeMaterial", id: row._id });
          this.setData({ list: materials, form: this.data.form.id === row._id ? emptyForm() : this.data.form });
          toast("已删除");
        } catch (err) {
          toast((err && err.message) || "没有删除");
        }
      },
    });
  },
});
