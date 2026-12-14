// 商家 · 新建 / 编辑档案。保存后显示编号和认领码，用来印随货档案卡。
// 「AI 写简介」把作品图交给云函数 writeIntro（它去问豆包），拿回亮点和物语的草稿填进表单。
const { call, uploadImage } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const fmt = require("../../../utils/format");
const go = require("../../../utils/nav");

const emptyForm = () => ({
  name: "", material: "", craft: "", size: "", weight: "", highlight: "", story: "", price: "",
});
const STATE_TEXT = { sale: "在售", pendingClaim: "仅展览，等待认领", claimed: "已入藏", sold: "已售出，待发货" };
// 原价是分，表单里填元
const fenToYuanText = (fen) => (fen ? fmt.yuan(fen) : "");

createPage({
  data: {
    id: "",
    series: [],
    seriesNames: [],
    seriesIndex: 0,
    seriesId: "",
    seriesLabel: "",
    form: emptyForm(),
    images: [],
    onSale: true,
    featured: false,
    uploading: false,
    saving: false,
    saved: null,
    canRevoke: false,
    aiBusy: false,
  },

  onLoad(options) {
    this.id = options.id || "";
    this.ready = false;
  },

  onShow() {
    this.loadSeries();
    if (this.id && !this.ready) this.loadPiece();
  },

  async loadSeries() {
    try {
      const { series } = await call("getSeries");
      this.setData({ series, seriesNames: series.map((s) => s.name) }, () => this.syncSeriesLabel());
    } catch (e) {
      toast((e && e.message) || "系列加载失败");
    }
  },

  async loadPiece() {
    try {
      const { pieces } = await call("listPieces");
      const p = pieces.find((x) => x._id === this.id);
      if (!p) {
        toast("没有找到这份档案");
        return;
      }
      this.ready = true;
      this.setData({
        id: p._id,
        seriesId: p.seriesId,
        form: {
          name: p.name,
          material: p.material,
          craft: p.craft === "手工制作" ? "" : p.craft,
          size: p.size === "—" ? "" : p.size,
          weight: p.weight === "—" ? "" : p.weight,
          highlight: p.highlight,
          story: p.story === p.highlight ? "" : p.story,
          price: fenToYuanText(p.priceFen),
        },
        images: (p.images && p.images.length ? p.images : [p.image]).filter(Boolean),
        onSale: !!p.onSale,
        featured: !!p.featured,
        canRevoke: p.status === "claimed",
      }, () => this.syncSeriesLabel());
    } catch (e) {
      toast((e && e.message) || "档案加载失败");
    }
  },

  // 选择器里选了哪个系列
  onSeries(e) {
    const s = this.data.series[Number(e.detail.value) || 0];
    if (s) this.setData({ seriesId: s._id }, () => this.syncSeriesLabel());
  },

  // 系列列表和当前系列都读到了之后，把显示用的名字和序号对上
  syncSeriesLabel() {
    const index = this.data.series.findIndex((s) => s._id === this.data.seriesId);
    const next = { seriesIndex: Math.max(0, index), seriesLabel: index >= 0 ? this.data.series[index].name : "" };
    if (next.seriesIndex !== this.data.seriesIndex || next.seriesLabel !== this.data.seriesLabel) this.setData(next);
  },

  // 加一张作品图
  async addImage() {
    try {
      const res = await wx.chooseMedia({ count: 9 - this.data.images.length, mediaType: ["image"], sourceType: ["album", "camera"], sizeType: ["compressed"] });
      this.setData({ uploading: true });
      const uploaded = [];
      for (const file of res.tempFiles.slice(0, 9 - this.data.images.length)) {
        // 上传失败的那张跳过，不影响其余的
        uploaded.push(await uploadImage(file.tempFilePath, "pieces").catch(() => ""));
      }
      this.setData({ images: this.data.images.concat(uploaded.filter(Boolean)).slice(0, 9), uploading: "" });
    } catch (err) {
      this.setData({ uploading: "" });
      // 用户取消选图时没有错误信息，不提示
      if (err && err.message) toast(err.message);
    }
  },

  removeImage(e) {
    const images = this.data.images.slice();
    images.splice(Number(e.currentTarget.dataset.index), 1);
    this.setData({ images });
  },

  previewImage(e) {
    wx.previewImage({ urls: this.data.images, current: this.data.images[Number(e.currentTarget.dataset.index)] });
  },

  // AI 写简介：把前 3 张图和已经填的内容交给云函数（它去问豆包），拿回「一句亮点」和「物语」的草稿。
  // 两栏里已经有字时先问一下，免得把商家写好的内容冲掉
  async writeIntro() {
    if (this.data.aiBusy || this.data.uploading) return;
    if (!this.data.images.length) {
      toast("请先添加作品图");
      return;
    }
    const f = this.data.form;
    if (f.highlight.trim() || f.story.trim()) {
      const replace = await new Promise((resolve) =>
        wx.showModal({ title: "替换现在写的内容？", content: "AI 写的新草稿会替换「一句亮点」和「物语」里现有的内容。", confirmText: "替换", success: (res) => resolve(!!res.confirm) })
      );
      if (!replace) return;
    }
    const series = this.data.series.find((s) => s._id === this.data.seriesId);
    this.setData({ aiBusy: true });
    try {
      const draft = await call("writeIntro", {
        images: this.data.images.slice(0, 3),
        name: f.name.trim(),
        material: f.material.trim(),
        craft: f.craft.trim(),
        seriesName: series ? series.name : "",
      });
      this.setData({ "form.highlight": draft.highlight, "form.story": draft.story, aiBusy: false });
    } catch (e) {
      this.setData({ aiBusy: false });
      toast((e && e.message) || "AI 没有写出来，稍后再试");
    }
  },

  onField(e) {
    this.setData({ [`form.${e.currentTarget.dataset.key}`]: e.detail.value });
  },

  toggleSale() {
    this.setData({ onSale: !this.data.onSale });
  },

  toggleFeatured() {
    this.setData({ featured: !this.data.featured });
  },

  validate() {
    const f = this.data.form;
    if (!this.data.seriesId) return "请选择系列";
    if (!this.data.images.length) return "请至少上传一张作品图";
    if (!f.name.trim()) return "请填写名称";
    if (!f.material.trim()) return "请填写木种";
    if (!f.highlight.trim()) return "请写一句亮点";
    if (this.data.onSale && !(Math.round(parseFloat(f.price) * 100) > 0)) return "上架出售的作品请填写价格";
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
    const payload = {
      seriesId: this.data.seriesId,
      name: f.name.trim(),
      material: f.material.trim(),
      craft: f.craft.trim() || "手工制作",
      size: f.size.trim() || "—",
      weight: f.weight.trim() || "—",
      highlight: f.highlight.trim(),
      story: f.story.trim() || f.highlight.trim(),
      images: this.data.images,
      onSale: this.data.onSale,
      priceFen: this.data.onSale ? Math.round(parseFloat(f.price) * 100) : 0,
      featured: this.data.featured,
    };
    this.setData({ saving: true });
    try {
      const { piece } = this.id
        ? await call("updatePiece", { id: this.id, patch: payload })
        : await call("createPiece", payload);
      this.ready = false;
      this.setData({ saving: false, saved: Object.assign({}, piece, { statusText: STATE_TEXT[piece.status] || piece.status }) });
    } catch (e) {
      this.setData({ saving: false });
      toast((e && e.message) || "保存失败");
    }
  },

  again() {
    this.id = "";
    this.ready = false;
    this.setData({
      id: "",
      form: emptyForm(),
      images: [],
      onSale: true,
      featured: false,
      saved: null,
      canRevoke: false,
      aiBusy: false,
    });
  },

  goList() {
    go.workPieces();
  },

  openArchive() {
    go.detail(this.id);
  },

  // 认领错了或撤销出售：作品回到等待认领
  revoke() {
    wx.showModal({
      title: "撤销认领",
      content: `确定撤销 No. ${this.data.saved ? this.data.saved.no : ""} 的认领吗？这份档案会回到等待认领。`,
      confirmColor: "#B3261E",
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await call("revokeClaim", { id: this.id });
          toast("已撤销");
          this.ready = false;
          this.loadPiece();
        } catch (e) {
          toast((e && e.message) || "撤销失败");
        }
      },
    });
  },
});
