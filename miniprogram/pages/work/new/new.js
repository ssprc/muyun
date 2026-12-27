// 商家 · 新建 / 编辑档案。保存后显示编号、认领码和溯源码；随货档案卡上现在只印溯源码，买家在小程序里认领。
// 每件拍正面、反面两张图：点格子可以拍照，也可以从相册选。
// 「AI 写简介」把作品图交给云函数 writeIntro（它去问豆包），拿回亮点和物语的草稿填进表单。
// 入口按 utils/config.js 的 AI_INTRO_ENABLED 暂隐（云上还没配密钥），处理函数留着。
// 溯源码跟着器型、材质、生产日期自动算（云函数 catalog 的 trace）；商家手改过以后就不再自动变。
const { call, uploadImage } = require("../../../utils/api");
const { createPage, toast } = require("../../../utils/page");
const { AI_INTRO_ENABLED } = require("../../../utils/config");
const fmt = require("../../../utils/format");
const go = require("../../../utils/nav");

const emptyForm = () => ({
  name: "", material: "", craft: "", size: "", weight: "", highlight: "", story: "", price: "",
});
const STATE_TEXT = { sale: "在售", pendingClaim: "认领中，待确认", claimed: "已入藏", sold: "已售出", hidden: "已下架" };
// 原价是分，表单里填元
const fenToYuanText = (fen) => (fen ? fmt.yuan(fen) : "");
// 存档里的日期写成 2026.12.16，日期选择器要 2026-12-16
const toPicker = (date) => String(date || "").replace(/\./g, "-");
const fromPicker = (value) => String(value || "").replace(/-/g, ".");
// 认领时间写成 12.21 14:32，和作品管理列表里的一样（pages/work/pieces）
const mdTime = (ts) => {
  if (!ts) return "";
  const t = new Date(ts);
  return `${fmt.pad(t.getMonth() + 1)}.${fmt.pad(t.getDate())} ${fmt.pad(t.getHours())}:${fmt.pad(t.getMinutes())}`;
};

createPage({
  data: {
    id: "",
    // 系列和器型是两级选择：先选系列，器型列表跟着换成这个系列下的
    families: [],
    familyNames: [],
    familyIndex: 0,
    familyId: "",
    familyLabel: "",
    allSeries: [],
    series: [],
    seriesNames: [],
    seriesIndex: 0,
    seriesId: "",
    seriesLabel: "",
    // 材质从材质库里选，名称跟着带出来
    materials: [],
    materialNames: [],
    materialIndex: 0,
    materialId: "",
    // 生产日期，默认今天
    madeOn: "",
    madeOnPicker: "",
    todayPicker: "",
    // 溯源码：traceAuto 为真时跟着器型、材质、日期自动变
    traceCode: "",
    traceAuto: true,
    form: emptyForm(),
    // 正面、反面各一张。旧档案多出来的图不在页面上显示，保存时原样带回去
    front: "",
    back: "",
    extra: [],
    onSale: true,
    featured: false,
    // 多行输入框（物语）平时不放在页面上，见 wxml 里的说明
    editingStory: false,
    uploading: "",
    saving: false,
    saved: null,
    canRevoke: false,
    // 认领中且有人认领：整宽的「同意认领」
    canAgree: false,
    // 在售 / 已下架且没标记过：「标记已售」；标记过的：「撤销已售」
    canMarkSold: false,
    canUnmarkSold: false,
    // 认领中的档案：认领人 { no, name, avatar, timeText }，撤销认领之前先对一下人；其它状态是 null
    claimInfo: null,
    // 「AI 写简介」的入口开关，模板用它藏按钮；下面的 writeIntro 处理函数不受影响
    aiIntroEnabled: AI_INTRO_ENABLED,
    aiBusy: false,
  },

  onLoad(options) {
    this.id = options.id || "";
    this.ready = false;
    this.traceSeq = 0;
  },

  onShow() {
    this.load();
  },

  // 目录（系列、器型、材质）和正在编辑的那件一起读回来，再把选择器、日期、溯源码对上。
  // 每次回到这个页面都会跑：从系列管理、材质管理回来以后，新加的要能选到
  async load() {
    const today = fmt.date(Date.now());
    const next = { madeOn: this.data.madeOn || today, madeOnPicker: toPicker(this.data.madeOn || today), todayPicker: toPicker(today) };
    try {
      const [{ families, materials, series }, found] = await Promise.all([
        call("catalog", { action: "list" }),
        // 编辑时第一次进来才去读这件作品
        this.id && !this.ready ? call("listPieces").then((r) => r.pieces.find((x) => x._id === this.id)) : Promise.resolve(null),
      ]);
      const piece = this.id && !this.ready ? found : null;
      if (this.id && !this.ready) {
        if (!piece) {
          toast("没有找到这份档案");
          return;
        }
        this.ready = true;
      }

      // 选中的器型：编辑时是这件作品所属的，否则沿用上次的，再不然是所选系列（或第一个系列）下的第一个
      const familyOf = (id) => series.find((s) => s._id === id);
      let seriesId = piece ? piece.seriesId : this.data.seriesId;
      let familyId = familyOf(seriesId) ? familyOf(seriesId).familyId : this.data.familyId || (families.length ? families[0]._id : "");
      const inFamily = series.filter((s) => s.familyId === familyId);
      if (!inFamily.some((s) => s._id === seriesId)) seriesId = inFamily.length ? inFamily[0]._id : "";
      // 选中的材质：编辑时是这件作品的（旧作品只记了名称，按名称找），否则沿用上次的，再不然是第一种
      let materialId = piece ? piece.materialId || (materials.find((m) => m.name === piece.material) || {})._id || "" : this.data.materialId || (materials.length ? materials[0]._id : "");

      Object.assign(next, {
        families,
        familyNames: families.map((f) => f.name),
        allSeries: series,
        materials,
        materialNames: materials.map((m) => m.name),
        familyId,
        seriesId,
        materialId,
      });
      if (piece) {
        const images = (piece.images && piece.images.length ? piece.images : [piece.image]).filter(Boolean);
        Object.assign(next, {
          id: piece._id,
          form: {
            name: piece.name,
            material: piece.material,
            craft: piece.craft === "手工制作" ? "" : piece.craft,
            size: piece.size === "—" ? "" : piece.size,
            weight: piece.weight === "—" ? "" : piece.weight,
            highlight: piece.highlight,
            story: piece.story === piece.highlight ? "" : piece.story,
            price: fenToYuanText(piece.priceFen),
          },
          front: images[0] || "",
          back: images[1] || "",
          extra: images.slice(2),
          madeOn: piece.madeOn || piece.archivedAt,
          madeOnPicker: toPicker(piece.madeOn || piece.archivedAt),
          // 还没有溯源码的旧作品：按规则给它生成一个，保存时才写进去
          traceCode: piece.traceCode || "",
          traceAuto: !piece.traceCode,
          onSale: !!piece.onSale,
          featured: !!piece.featured,
          // 商家的操作都在这一页（列表只做总览）：认领中的可以同意认领、撤销认领；已入藏的可以撤销入藏（买家退货、认错了人）；
          // 在售 / 已下架的可以标记已售，标记过的可以撤销已售
          canRevoke: piece.status === "claimed" || piece.status === "pendingClaim",
          canAgree: piece.status === "pendingClaim" && !!piece.claimer,
          canMarkSold: piece.status === "sale" || piece.status === "hidden",
          canUnmarkSold: !!piece.soldAt,
          // 认领人：昵称没设就写「未设昵称 · openid 后 4 位」，方便在聊天里对上
          claimInfo:
            piece.status === "pendingClaim" && piece.claimer
              ? { no: piece.no, name: piece.claimerName || `未设昵称 · ${piece.claimer.slice(-4)}`, avatar: piece.claimerAvatar || "", timeText: mdTime(piece.claimAt) }
              : null,
          revokeAsk:
            piece.status === "pendingClaim"
              ? { title: "撤销认领", content: `撤销 No. ${piece.no} 的认领吗？作品回到在售，认领人那边「认领中」会消失。`, ok: "撤销认领" }
              : { title: "撤销入藏", content: `把 No. ${piece.no} 移出主人的展馆吗？用于买家退货或认错了人。`, ok: "撤销入藏" },
        });
      }
      this.setData(next, () => {
        this.syncPickers();
        this.refreshTrace();
      });
    } catch (e) {
      this.setData(next);
      toast((e && e.message) || "目录加载失败");
    }
  },

  // 选择器里选了哪个系列：器型换成这个系列下的
  onFamily(e) {
    const f = this.data.families[Number(e.detail.value) || 0];
    if (!f) return;
    const first = this.data.allSeries.find((s) => s.familyId === f._id);
    this.setData({ familyId: f._id, seriesId: first ? first._id : "" }, () => this.afterPick());
  },

  // 选择器里选了哪个器型
  onSeries(e) {
    const s = this.data.series[Number(e.detail.value) || 0];
    if (!s) return;
    this.setData({ seriesId: s._id }, () => this.afterPick());
  },

  onMaterial(e) {
    const m = this.data.materials[Number(e.detail.value) || 0];
    if (!m) return;
    this.setData({ materialId: m._id }, () => this.afterPick());
  },

  onMadeOn(e) {
    this.setData({ madeOn: fromPicker(e.detail.value), madeOnPicker: e.detail.value }, () => this.refreshTrace());
  },

  afterPick() {
    this.syncPickers();
    this.refreshTrace();
  },

  // 目录列表和当前选中的对上：选择器里显示第几个、显示什么名字，材质名称带进表单
  syncPickers() {
    const d = this.data;
    const inFamily = d.allSeries.filter((s) => s.familyId === d.familyId);
    const family = d.families.find((f) => f._id === d.familyId);
    const product = inFamily.find((s) => s._id === d.seriesId);
    const material = d.materials.find((m) => m._id === d.materialId);
    const next = {
      series: inFamily,
      seriesNames: inFamily.map((s) => s.name),
      familyIndex: Math.max(0, d.families.findIndex((f) => f._id === d.familyId)),
      familyLabel: family ? family.name : "",
      seriesIndex: Math.max(0, inFamily.findIndex((s) => s._id === d.seriesId)),
      seriesLabel: product ? product.name : "",
      materialIndex: Math.max(0, d.materials.findIndex((m) => m._id === d.materialId)),
    };
    // 对不上材质库的旧作品，材质名称留着原来的
    if (material) next["form.material"] = material.name;
    this.setData(next);
  },

  // 溯源码跟着器型、材质、日期重算。连着改了几次时，只认最后一次的结果
  async refreshTrace() {
    if (!this.data.traceAuto) return;
    const seq = (this.traceSeq = (this.traceSeq || 0) + 1);
    try {
      const { code } = await call("catalog", { action: "trace", seriesId: this.data.seriesId, materialId: this.data.materialId, madeOn: this.data.madeOn, excludeId: this.id });
      if (seq !== this.traceSeq || !this.data.traceAuto) return;
      this.setData({ traceCode: code });
    } catch (e) {
      // 这一下算不出来就先空着，保存时云函数会再生成
    }
  },

  // 手改溯源码：改过以后就不再自动变
  onTrace(e) {
    this.setData({ traceCode: e.detail.value, traceAuto: false });
  },

  resetTrace() {
    this.setData({ traceAuto: true }, () => this.refreshTrace());
  },

  // 给正面或反面选一张图。拍照还是从相册选，由系统弹出来的那个框决定
  async addImage(e) {
    const side = (e && e.currentTarget && e.currentTarget.dataset.side) || "front";
    if (this.data.uploading) return;
    try {
      const res = await wx.chooseMedia({ count: 1, mediaType: ["image"], sourceType: ["album", "camera"], sizeType: ["compressed"] });
      const file = res.tempFiles && res.tempFiles[0];
      if (!file) return;
      this.setData({ uploading: side });
      const fileID = await uploadImage(file.tempFilePath, "pieces").catch(() => "");
      this.setData({ [side]: fileID || this.data[side], uploading: "" });
      if (!fileID) toast("照片上传失败，请重试");
    } catch (err) {
      this.setData({ uploading: "" });
      // 用户取消选图时没有错误信息，不提示
      if (err && err.message) toast(err.message);
    }
  },

  removeImage(e) {
    this.setData({ [e.currentTarget.dataset.side]: "" });
  },

  previewImage(e) {
    const current = this.data[e.currentTarget.dataset.side];
    if (current) wx.previewImage({ urls: [this.data.front, this.data.back].filter(Boolean), current });
  },

  // AI 写简介：把正面、反面两张图和已经填的内容交给云函数（它去问豆包），拿回「一句亮点」和「物语」的草稿。
  // 两栏里已经有字时先问一下，免得把商家写好的内容冲掉
  async writeIntro() {
    if (this.data.aiBusy || this.data.uploading) return;
    if (!this.data.front) {
      toast("请先添加正面图");
      return;
    }
    const f = this.data.form;
    if (f.highlight.trim() || f.story.trim()) {
      const replace = await new Promise((resolve) =>
        wx.showModal({ title: "替换现在写的内容？", content: "AI 写的新草稿会替换「一句亮点」和「物语」里现有的内容。", confirmText: "替换", success: (res) => resolve(!!res.confirm) })
      );
      if (!replace) return;
    }
    const product = this.data.series.find((s) => s._id === this.data.seriesId);
    this.setData({ aiBusy: true });
    try {
      const draft = await call("writeIntro", {
        images: [this.data.front, this.data.back].filter(Boolean),
        name: f.name.trim(),
        material: f.material.trim(),
        craft: f.craft.trim(),
        seriesName: product ? product.name : "",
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

  // 点一下「物语」那段文字才换成输入框；编辑完（输入框失去焦点）再换回文字
  editStory() {
    this.setData({ editingStory: true });
  },

  onAreaBlur() {
    this.setData({ editingStory: false });
  },

  toggleSale() {
    this.setData({ onSale: !this.data.onSale });
  },

  toggleFeatured() {
    this.setData({ featured: !this.data.featured });
  },

  validate() {
    const f = this.data.form;
    if (!this.data.families.length) return "还没有系列，先去系列管理里建一个";
    if (!this.data.seriesId) return this.data.series.length ? "请选择器型" : "这个系列下还没有器型，先去器型管理里建一个";
    if (!this.data.front) return "请添加正面图";
    if (!this.data.back) return "请添加反面图";
    if (!f.name.trim()) return "请填写名称";
    if (!this.data.materialId) return this.data.materials.length ? "请选择材质" : "还没有材质，先去材质管理里加一个";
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
      materialId: this.data.materialId,
      material: f.material.trim(),
      madeOn: this.data.madeOn,
      traceCode: this.data.traceCode.trim(),
      craft: f.craft.trim() || "手工制作",
      size: f.size.trim() || "—",
      weight: f.weight.trim() || "—",
      highlight: f.highlight.trim(),
      story: f.story.trim() || f.highlight.trim(),
      images: [this.data.front, this.data.back].concat(this.data.extra).filter(Boolean),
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

  // 再录一件：系列、器型、材质留着（一般是同一批），其余清空
  again() {
    this.id = "";
    this.ready = false;
    const today = fmt.date(Date.now());
    this.setData(
      {
        id: "",
        form: emptyForm(),
        front: "",
        back: "",
        extra: [],
        madeOn: today,
        madeOnPicker: toPicker(today),
        traceCode: "",
        traceAuto: true,
        onSale: true,
        featured: false,
        editingStory: false,
        saved: null,
        canRevoke: false,
        canAgree: false,
        canMarkSold: false,
        canUnmarkSold: false,
        claimInfo: null,
        aiBusy: false,
      },
      () => {
        this.syncPickers();
        this.refreshTrace();
      }
    );
  },

  // 保存后「返回」：底下就是某个商家根页（工作台/订单/作品/更多）时直接返回，它会 onShow 重拉列表，
  // 不再往栈里压一层；从别处（深链）进来才 redirectTo 到作品页
  goList() {
    const pages = getCurrentPages();
    const below = pages.length > 1 ? pages[pages.length - 2].route : "";
    if (/^pages\/work\/(home|orders|pieces|more)\//.test(below || "")) wx.navigateBack();
    else go.workPieces();
  },

  openArchive() {
    go.detail(this.id);
  },

  goFamilies() {
    go.workFamilies();
  },

  goProducts() {
    go.workProducts();
  },

  goMaterials() {
    go.workMaterials();
  },

  // 商家操作共用的一段：整屏「处理中」→ claimAdmin → 提示 → 回作品列表（底下是商家根页就直接返回，它 onShow 会重拉）。
  // 在途守卫：连点两下只做一次，不会先成功再失败地各 toast 一次。
  // 调云函数期间整屏 loading：云函数冷启动第一次要两秒多，真机网络稍差就会超时，不遮界面就像点了没反应。
  // 失败的提示停 2.5 秒并带上原因，一闪而过等于没说
  async runAction(action, doneText) {
    if (this.actBusy) return;
    this.actBusy = true;
    wx.showLoading({ title: "处理中", mask: true });
    let msg = "";
    let failed = false;
    try {
      await call("claimAdmin", { action, id: this.id });
      msg = doneText;
    } catch (e) {
      failed = true;
      msg = (e && e.message) || "操作没有成功";
    } finally {
      wx.hideLoading();
      this.actBusy = false;
    }
    // hideLoading 之后再提示：loading 和 toast 共用一层，谁后出谁顶掉谁
    if (failed) wx.showToast({ title: msg, icon: "none", duration: 2500 });
    else {
      toast(msg);
      this.goList();
    }
  },

  // 同意认领：弹窗对一下人和编号，确认后入藏
  agree() {
    const info = this.data.claimInfo || {};
    wx.showModal({
      title: "同意认领",
      content: `同意 No. ${info.no || ""} 的认领？同意后作品入藏到「${info.name || ""}」名下，公开显示「已入藏」，不能再改。`,
      confirmText: "同意认领",
      success: (res) => {
        if (res.confirm) this.runAction("confirm", "已同意，作品已入藏");
      },
    });
  },

  // 认领中撤销认领回到在售；已入藏的撤销入藏，移出主人的展馆（买家退货、认错了人）。红色弹窗
  revoke() {
    const ask = this.data.revokeAsk || { title: "撤销认领", content: "", ok: "撤销认领" };
    wx.showModal({
      title: ask.title,
      content: ask.content,
      confirmText: ask.ok,
      confirmColor: "#B3261E",
      success: (res) => {
        if (res.confirm) this.runAction("revoke", "已撤销");
      },
    });
  },

  // 线下直接卖掉的：标记已售，公开显示「已售出」。随时能撤，不弹窗
  markSold() {
    this.runAction("markSold", "已标记已售");
  },

  unmarkSold() {
    this.runAction("unmarkSold", "已撤销已售");
  },
});
