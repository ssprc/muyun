// 商家 · 新建 / 编辑器型（数据里的 series，买家端叫「系列」）：名称、所属系列、品类码、介绍、封面、是否在系列页显示、可定制的材质。
// 只在第一次进来时读数据：从别的页面回来时不冲掉没保存的修改。
const { call, uploadImage } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const go = require("../../../utils/nav");

const emptyForm = () => ({ name: "", intro: "", story: "", cover: "" });
const CODE = /^[A-Z0-9]{1,4}$/;

createPage({
  data: {
    id: "",
    form: emptyForm(),
    families: [],
    familyNames: [],
    familyIndex: 0,
    familyId: "",
    familyLabel: "",
    code: "",
    listed: true,
    custom: false,
    // 材质库里的每一种，on 表示被选为「能做的材质」
    materials: [],
    pieceCount: 0,
    uploading: false,
    saving: false,
    loaded: false,
    // 多行输入框（来历）平时不放在页面上，见 wxml 里的说明
    editingStory: false,
  },

  onLoad(options) {
    this.id = options.id || "";
  },

  onShow() {
    if (!this.data.loaded) this.load();
  },

  async load() {
    try {
      const { families, materials, series } = await call("catalog", { action: "list" });
      const s = this.id ? series.find((x) => x._id === this.id) : null;
      if (this.id && !s) {
        toast("没有找到这个器型");
        return;
      }
      // 所属系列：编辑时是原来的，新建时默认第一个
      const familyId = s ? s.familyId || "" : families.length ? families[0]._id : "";
      const family = families.find((f) => f._id === familyId);
      const picked = s ? s.customMaterialIds || [] : [];
      this.setData({
        id: s ? s._id : "",
        form: s ? { name: s.name, intro: s.intro || "", story: s.story || "", cover: s.cover || "" } : emptyForm(),
        families,
        familyNames: families.map((f) => f.name),
        familyId,
        familyIndex: Math.max(0, families.findIndex((f) => f._id === familyId)),
        familyLabel: family ? family.name : "",
        code: s ? s.code || "" : "",
        listed: s ? !!s.listed : true,
        custom: s ? !!s.custom : false,
        materials: materials.map((m) => Object.assign({}, m, { on: picked.includes(m._id) })),
        pieceCount: s ? s.pieceCount : 0,
        loaded: true,
      });
    } catch (e) {
      toast((e && e.message) || "器型加载失败");
    }
  },

  onField(e) {
    this.setData({ [`form.${e.currentTarget.dataset.key}`]: e.detail.value });
  },

  // 点一下「来历」那段文字才换成输入框；编辑完（输入框失去焦点）再换回文字
  editStory() {
    this.setData({ editingStory: true });
  },

  onAreaBlur() {
    this.setData({ editingStory: false });
  },

  // 品类码里的字母统一存成大写
  onCode(e) {
    this.setData({ code: e.detail.value.toUpperCase() });
  },

  onFamily(e) {
    const i = Number(e.detail.value) || 0;
    const f = this.data.families[i];
    if (f) this.setData({ familyId: f._id, familyLabel: f.name, familyIndex: i });
  },

  toggleListed() {
    this.setData({ listed: !this.data.listed });
  },

  toggleCustom() {
    this.setData({ custom: !this.data.custom });
  },

  toggleMaterial(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ materials: this.data.materials.map((m) => Object.assign({}, m, { on: m._id === id ? !m.on : m.on })) });
  },

  // 换封面：拍照或从相册选
  async pickCover() {
    if (this.data.uploading) return;
    try {
      const res = await wx.chooseMedia({ count: 1, mediaType: ["image"], sourceType: ["album", "camera"], sizeType: ["compressed"] });
      const file = res.tempFiles && res.tempFiles[0];
      if (!file) return;
      this.setData({ uploading: true });
      const fileID = await uploadImage(file.tempFilePath, "series").catch(() => "");
      this.setData({ "form.cover": fileID || this.data.form.cover, uploading: false });
      if (!fileID) toast("照片上传失败，请重试");
    } catch (err) {
      this.setData({ uploading: false });
      // 用户取消选图时没有错误信息，不提示
      if (err && err.message) toast(err.message);
    }
  },

  validate() {
    if (!this.data.form.name.trim()) return "请填写器型名称";
    if (this.data.code && !CODE.test(this.data.code)) return "品类码是 1 到 4 位字母或数字";
    return "";
  },

  async save() {
    if (this.data.saving || this.data.uploading) return;
    const problem = this.validate();
    if (problem) {
      toast(problem);
      return;
    }
    const f = this.data.form;
    this.setData({ saving: true });
    try {
      await call("catalog", {
        action: "saveSeries",
        id: this.id,
        name: f.name.trim(),
        familyId: this.data.familyId,
        code: this.data.code,
        intro: f.intro.trim(),
        story: f.story.trim(),
        cover: f.cover,
        listed: this.data.listed,
        custom: this.data.custom,
        customMaterialIds: this.data.materials.filter((m) => m.on).map((m) => m._id),
      });
      toast(this.id ? "已保存" : "已新建");
      this.setData({ saving: false });
      wx.navigateBack();
    } catch (e) {
      this.setData({ saving: false });
      toast((e && e.message) || "没有保存成功");
    }
  },

  // 下面还有作品的器型不能删，所以这个按钮只在没有作品时出现
  remove() {
    wx.showModal({
      title: "删除器型",
      content: `确定删除「${this.data.form.name}」吗？`,
      confirmColor: "#B3261E",
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await call("catalog", { action: "removeSeries", id: this.id });
          toast("已删除");
          wx.navigateBack();
        } catch (e) {
          toast((e && e.message) || "没有删除");
        }
      },
    });
  },

  goFamilies() {
    go.workFamilies();
  },

  goMaterials() {
    go.workMaterials();
  },
});
