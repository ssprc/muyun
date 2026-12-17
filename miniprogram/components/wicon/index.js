// 单线图标：name 取 gallery / grid / user / back / chevron / share / seal / alert / refresh / scan / plus / truck / check /
// home / heart / card / box / pin / phone / camera / desk / receipt / more
// 颜色跟随文字，size 是边长（px）。加图标改 tools/gen-icons.js 再运行它。
Component({
  properties: {
    name: { type: String, value: "" },
    size: { type: Number, value: 20 },
  },
});
