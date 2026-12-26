// 会淡入的图片：加载完才显出来；换图时新图叠在旧图上淡入，中间不闪黑底。
// 用法和 <image> 一样：src、mode、lazy。tall 是图框高度的百分比，比 100 大时从上方裁切
// （首页轮播和系列封面用 133，作品详情的首图用 115）。
const FADE = 240; // 和 wxss 里的淡入时长一致（--t-enter）

Component({
  properties: {
    src: { type: String, value: "" },
    mode: { type: String, value: "aspectFill" },
    lazy: { type: Boolean, value: false },
    tall: { type: Number, value: 100 },
  },

  data: { base: "", baseOn: false, over: "", overOn: false },

  lifetimes: {
    attached() {
      this.show(this.data.src);
    },
    detached() {
      this.gone = true;
      clearTimeout(this.timer);
    },
  },

  observers: {
    src(v) {
      this.show(v);
    },
  },

  methods: {
    // 要显示哪张图
    show(want) {
      const d = this.data;
      if (want === d.base) {
        // 换回底层正在显示的这张：上层淡出去就行。底层正在接上层那张时不用管，换完就是它
        if (d.over && !this.waiting) this.cancel();
        return;
      }
      if (want === d.over) return; // 正在换到这张
      if (!d.base) {
        // 第一张：直接给底层，加载完淡入
        clearTimeout(this.timer);
        this.waiting = false;
        this.next = "";
        this.setData({ base: want, baseOn: false, over: "", overOn: false });
        return;
      }
      if (d.overOn || this.waiting) {
        this.next = want; // 上一次还没换完：记下，换完了接着换
        return;
      }
      // 上层还看不见：直接换成这张。先把旧节点拆掉，它晚到的加载事件就不会算到新图上
      clearTimeout(this.timer);
      if (d.over) this.setData({ over: "", overOn: false }, () => this.gone || this.setData({ over: want }));
      else this.setData({ over: want });
    },

    // 上层淡出去，淡完撤掉
    cancel() {
      clearTimeout(this.timer);
      this.next = "";
      this.setData({ overOn: false });
      this.timer = setTimeout(() => this.setData({ over: "" }), FADE + 40);
    },

    onBaseLoad() {
      if (!this.waiting) {
        // 已经显出来了就什么都不做。加载事件可能不止来一次，重复的都当成没发生
        if (!this.data.baseOn) this.setData({ baseOn: true });
        return;
      }
      // 底层已经接住上层那张：把上层撤掉。中间还排着一张的话接着换
      this.waiting = false;
      this.setData({ over: "", overOn: false }, () => {
        const next = this.next;
        this.next = "";
        if (next) this.show(next);
      });
    },

    onOverLoad() {
      // 上层已经显出来了，或者已经撤掉了：什么都不做（加载事件可能不止来一次）
      if (this.gone || !this.data.over || this.data.overOn) return;
      this.setData({ overOn: true });
      this.timer = setTimeout(() => this.hand(), FADE + 40);
    },

    // 上层淡入完了，把它那张交给底层；底层加载好（onBaseLoad）再撤掉上层
    hand() {
      if (this.gone || !this.data.over || !this.data.overOn) return;
      this.waiting = true;
      this.setData({ base: this.data.over });
    },
  },
});
