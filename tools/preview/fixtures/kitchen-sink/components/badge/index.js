Component({
  properties: {
    count: { type: Number, value: 0 },
    flag: { type: Boolean, value: false },
    label: { type: String, value: "" },
  },
  data: { obs: 0, attached: false, ready: false, shown: 0, hidden: false },
  observers: {
    count() {
      this.setData({ obs: this.data.obs + 1 });
    },
  },
  lifetimes: {
    attached() {
      this.setData({ attached: true });
    },
    ready() {
      this.setData({ ready: true });
    },
  },
  pageLifetimes: {
    show() {
      this.setData({ shown: this.data.shown + 1 });
    },
    hide() {
      this.setData({ hidden: true });
    },
  },
  methods: {
    onInner() {
      this.triggerEvent("custom", { v: this.data.count * 2, flag: this.data.flag });
    },
  },
});
