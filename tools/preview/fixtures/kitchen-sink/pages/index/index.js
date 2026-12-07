const util = require("../../utils/util");

Page({
  data: {
    marker: "kitchen",
    label: "E",
    count: 5,
    rows: [{ id: 1, a: 1, b: 2 }, { id: 2, a: 3, b: 4 }],
    state: 1,
    outer: [{ items: ["x", "y"] }, { items: ["z"] }],
    items: [{ id: "a", name: "A", val: "" }, { id: "b", name: "B", val: "" }, { id: "c", name: "C", val: "" }],
    showHidden: false,
    fromBadge: "",
    outerTaps: 0,
    innerTaps: 0,
    region: ["浙江省", "杭州市", "西湖区"],
    regionText: "",
    regionCode: "",
    regionCancelled: false,
    wantFocus: false,
    text: "",
    focused: false,
    blurred: false,
    confirmed: "",
    ta: "",
    imgLoaded: false,
    imgError: false,
    longPressed: false,
    lowered: false,
    utilSum: util.add(1, 2),
    busy: false,
  },

  onLoad() {
    this.setData({ regionText: this.data.region.join("/") });
  },

  onShow() {
    const app = getApp();
    this.setData({ appLaunched: app.globalData.launched, mul: app.globalData.util.mul(2, 3) });
  },

  reverse() {
    this.setData({ items: this.data.items.slice().reverse() });
  },
  onItemInput(e) {
    const id = e.currentTarget.dataset.id;
    const idx = this.data.items.findIndex((i) => i.id === id);
    this.setData({ [`items[${idx}].val`]: e.detail.value }); // path with an array index
  },
  setState(e) {
    this.setData({ state: Number(e.currentTarget.dataset.s) });
  },
  bump() {
    this.setData({ count: this.data.count + 1 });
  },
  onBadge(e) {
    this.setData({ fromBadge: `${e.detail.v}@${e.currentTarget.id}:${e.detail.flag}` });
  },
  outerTap() {
    this.setData({ outerTaps: this.data.outerTaps + 1 });
  },
  innerTap() {
    this.setData({ innerTaps: this.data.innerTaps + 1 });
  },
  onRegion(e) {
    this.setData({ region: e.detail.value, regionText: e.detail.value.join("/"), regionCode: `${e.detail.code}/${e.detail.postcode}` });
  },
  onRegionCancel() {
    this.setData({ regionCancelled: true });
  },
  onLower() {
    this.setData({ lowered: true });
  },
  focusNow() {
    this.setData({ wantFocus: true });
  },
  onInput(e) {
    this.setData({ text: e.detail.value.slice(0, 2) });
  },
  onFocus() {
    this.setData({ focused: true });
  },
  onBlur() {
    this.setData({ blurred: true });
  },
  onConfirm(e) {
    this.setData({ confirmed: e.detail.value });
  },
  onTa(e) {
    this.setData({ ta: e.detail.value });
  },
  onImgLoad(e) {
    this.setData({ imgLoaded: `${e.detail.width}x${e.detail.height}` });
  },
  onImgError() {
    this.setData({ imgError: true });
  },
  onLong() {
    this.setData({ longPressed: true });
  },
  noop() {},
});
