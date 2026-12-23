// 商家 · 轮播图管理：首页顶上的轮播图。添加、编辑、上移下移、启用停用、删除。
// 表单在页面顶上：点一行的「改」把这一张填进表单，按钮变成「保存修改」。
const { call, uploadImage } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");

const emptyForm = () => ({ id: "", image: "", title: "", subtitle: "", linkType: "none", linkId: "", enabled: true });
// 点图去哪：none 不跳；series 是器型（买家端叫「系列」）；piece 是某一件作品
const LINK_TYPES = [
  { key: "none", label: "不跳转" },
  { key: "series", label: "器型" },
  { key: "piece", label: "作品" },
];
// 上传前压一下；压缩失败就用原图
const compress = (src) =>
  new Promise((resolve) =>
    wx.compressImage({ src, quality: 80, success: (r) => resolve(r.tempFilePath || src), fail: () => resolve(src) }),
  );

createPage({
  data: {
    form: emptyForm(),
    linkTypes: LINK_TYPES,
    list: [],
    // 跳转目标的候选：器型和作品各一份，按当前的跳转类型挑一份给 picker
    series: [],
    pieces: [],
    targets: [],
    targetNames: [],
    targetIndex: 0,
    targetLabel: "",
    uploading: false,
    busy: false,
    loaded: false,
  },

  onShow() {
    this.load();
  },

  async load() {
    try {
      const [{ banners }, { series }, { pieces }] = await Promise.all([
        call("catalog", { action: "listBanners" }),
        call("catalog", { action: "list" }),
        call("listPieces"),
      ]);
      this.setData({ list: banners, series, pieces, loaded: true });
      this.syncTargets();
    } catch (e) {
      toast((e && e.message) || "轮播图加载失败");
    }
  },

  // 按表单里现在的跳转类型，列出可以选的目标；表单里的 linkId 还在清单里就选中它，不在就空着等重选
  syncTargets() {
    const { form, series, pieces } = this.data;
    const targets = form.linkType === "series" ? series : form.linkType === "piece" ? pieces : [];
    const names = targets.map((t) => (form.linkType === "piece" ? `No. ${t.no} · ${t.name}` : t.name));
    const index = targets.findIndex((t) => t._id === form.linkId);
    this.setData({ targets, targetNames: names, targetIndex: Math.max(0, index), targetLabel: index < 0 ? "" : names[index] });
  },

  onField(e) {
    this.setData({ [`form.${e.currentTarget.dataset.key}`]: e.detail.value });
  },

  // 选图：拍照或从相册选，压到质量 80 再传到云存储的 banners/ 目录
  async pickImage() {
    if (this.data.uploading) return;
    try {
      const res = await wx.chooseMedia({ count: 1, mediaType: ["image"], sourceType: ["album", "camera"], sizeType: ["compressed"] });
      const file = res.tempFiles && res.tempFiles[0];
      if (!file) return;
      this.setData({ uploading: true });
      const fileID = await uploadImage(await compress(file.tempFilePath), "banners").catch(() => "");
      this.setData({ "form.image": fileID || this.data.form.image, uploading: false });
      if (!fileID) toast("图片上传失败，请重试");
    } catch (err) {
      this.setData({ uploading: false });
      // 用户取消选图时没有错误信息，不提示
      if (err && err.message) toast(err.message);
    }
  },

  // 换了跳转类型：原来选的目标不再对（器型的 id 不是作品的 id），清掉重选
  pickLinkType(e) {
    const key = e.currentTarget.dataset.key;
    if (key === this.data.form.linkType) return;
    this.setData({ "form.linkType": key, "form.linkId": "" });
    this.syncTargets();
  },

  onTarget(e) {
    const i = Number(e.detail.value) || 0;
    const t = this.data.targets[i];
    if (!t) return;
    this.setData({ "form.linkId": t._id, targetIndex: i, targetLabel: this.data.targetNames[i] });
  },

  toggleEnabled() {
    this.setData({ "form.enabled": !this.data.form.enabled });
  },

  // 点一行的「改」：把这一张填进上面的表单，按钮变成「保存修改」。图还在上传时不切，免得传完的图填进另一张的表单
  edit(e) {
    if (this.data.uploading) return;
    const b = this.data.list.find((x) => x._id === e.currentTarget.dataset.id);
    if (!b) return;
    this.setData({
      form: { id: b._id, image: b.image, title: b.title || "", subtitle: b.subtitle || "", linkType: b.linkType || "none", linkId: b.linkId || "", enabled: !!b.enabled },
    });
    this.syncTargets();
  },

  cancelEdit() {
    if (this.data.uploading) return;
    this.setData({ form: emptyForm() });
    this.syncTargets();
  },

  validate() {
    const f = this.data.form;
    if (!f.image) return "请上传图片";
    if (f.linkType !== "none" && !f.linkId) return f.linkType === "series" ? "请选择跳转到的器型" : "请选择跳转到的作品";
    return "";
  },

  async save() {
    if (this.data.busy || this.data.uploading) return;
    const problem = this.validate();
    if (problem) {
      toast(problem);
      return;
    }
    const f = this.data.form;
    const editing = !!f.id;
    this.setData({ busy: true });
    try {
      const { banners } = await call("catalog", {
        action: "saveBanner",
        id: f.id,
        image: f.image,
        title: f.title.trim(),
        subtitle: f.subtitle.trim(),
        linkType: f.linkType,
        linkId: f.linkId,
        enabled: f.enabled,
      });
      this.setData({ list: banners, form: emptyForm(), busy: false });
      this.syncTargets();
      toast(editing ? "已保存" : "已添加");
    } catch (e) {
      this.setData({ busy: false });
      toast((e && e.message) || "没有保存成功");
    }
  },

  // 行上的开关：本地先翻过去，没保存成功就翻回来。保存修改在途时不碰——它会把整条旧记录写回去，盖掉刚保存的修改
  async toggleRow(e) {
    if (this.data.busy) return;
    const row = this.data.list.find((b) => b._id === e.currentTarget.dataset.id);
    if (!row) return;
    const flip = (on) => this.data.list.map((b) => (b._id === row._id ? Object.assign({}, b, { enabled: on }) : b));
    this.setData({ list: flip(!row.enabled) });
    try {
      const { banners } = await call("catalog", {
        action: "saveBanner",
        id: row._id,
        image: row.image,
        title: row.title || "",
        subtitle: row.subtitle || "",
        linkType: row.linkType || "none",
        linkId: row.linkId || "",
        enabled: !row.enabled,
      });
      this.setData({ list: banners });
      // 表单里正开着这一张：开关跟着变
      if (this.data.form.id === row._id) this.setData({ "form.enabled": !row.enabled });
    } catch (err) {
      toast((err && err.message) || "没有保存成功");
      this.setData({ list: flip(row.enabled) });
    }
  },

  // 上移、下移：先在页面上换位置，再把整个顺序交给后端，失败就重新读
  async move(e) {
    const { id, step } = e.currentTarget.dataset;
    const list = this.data.list.slice();
    const i = list.findIndex((b) => b._id === id);
    const j = i + Number(step);
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    this.setData({ list });
    try {
      const { banners } = await call("catalog", { action: "sortBanners", ids: list.map((b) => b._id) });
      this.setData({ list: banners });
    } catch (err) {
      toast((err && err.message) || "顺序没有保存成功");
      this.load();
    }
  },

  remove(e) {
    const row = this.data.list.find((b) => b._id === e.currentTarget.dataset.id);
    if (!row) return;
    wx.showModal({
      title: "删除轮播图",
      content: `确定删除「${row.title || "未命名"}」吗？首页上不会再显示它。`,
      confirmColor: "#B3261E",
      success: async (res) => {
        if (!res.confirm) return;
        try {
          const { banners } = await call("catalog", { action: "removeBanner", id: row._id });
          const wasEditing = this.data.form.id === row._id;
          this.setData({ list: banners, form: wasEditing ? emptyForm() : this.data.form });
          if (wasEditing) this.syncTargets();
          toast("已删除");
        } catch (err) {
          toast((err && err.message) || "没有删除");
        }
      },
    });
  },
});
