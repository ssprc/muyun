// 认领藏品：线下买的作品，用档案卡上的编号 + 认领码收入展馆。
const { call } = require("../../utils/api");
const { createPage } = require("../../utils/page");
const go = require("../../utils/nav");

const digits = (v) => String(v || "").replace(/\D/g, "").slice(0, 4);

createPage({
  data: { form: { no: "", code: "" }, errors: {}, formError: "", busy: false },

  onField(e) {
    const key = e.currentTarget.dataset.key;
    const patch = { [`form.${key}`]: digits(e.detail.value), formError: "" };
    if (this.data.errors[key]) patch[`errors.${key}`] = "";
    this.setData(patch);
  },

  // 扫档案卡上的二维码：取其中最后两组 4 位数字
  scan() {
    wx.scanCode({
      onlyFromCamera: false,
      success: (res) => {
        const m = String(res.result || "").match(/(\d{4})\D+(\d{4})/);
        if (!m) {
          this.setData({ formError: "这个二维码不是物相的档案卡。" });
          return;
        }
        this.setData({ form: { no: m[1], code: m[2] }, errors: {}, formError: "" });
      },
      fail: () => {},
    });
  },

  async submit() {
    if (this.data.busy) return;
    const { no, code } = this.data.form;
    const errors = {};
    if (!/^\d{4}$/.test(no)) errors.no = "请输入卡片正面的 4 位编号";
    if (!/^\d{4}$/.test(code)) errors.code = "请输入卡片背面的 4 位认领码";
    this.setData({ errors, formError: "" });
    if (Object.keys(errors).length) return;

    this.setData({ busy: true });
    try {
      const { piece } = await call("claimPiece", { no, code });
      wx.redirectTo({ url: `/pages/claimed/claimed?id=${piece._id}&via=claim` });
    } catch (e) {
      const code_ = (e && e.code) || "";
      const patch = { busy: false };
      // 认领码不对标在输入框下面，其余原因写在表单上方
      if (code_ === "WRONG_CODE") patch.errors = { code: e.message };
      else patch.formError = (e && e.message) || "认领没有成功";
      this.setData(patch);
    }
  },
});
