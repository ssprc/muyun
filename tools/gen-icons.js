// 生成小程序图标样式：components/wicon/index.wxss
// 图标取自 design/wuxiang/screens.js 里的单线 SVG，转成 data URI 当遮罩用，颜色跟随文字。
// 用法：node tools/gen-icons.js
const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "..", "miniprogram", "components", "wicon", "index.wxss");

const ICONS = {
  gallery: '<rect x="3.8" y="4.8" width="16.4" height="14.4"/><path d="M7.4 15.4l3.3-4.2 2.5 2.8 1.9-2.1 2.5 3.5"/>',
  grid: '<rect x="4" y="4" width="6.6" height="6.6"/><rect x="13.4" y="4" width="6.6" height="6.6"/><rect x="4" y="13.4" width="6.6" height="6.6"/><rect x="13.4" y="13.4" width="6.6" height="6.6"/>',
  user: '<circle cx="12" cy="8.4" r="3.4"/><path d="M5 19.6c1.3-3.6 4-5.4 7-5.4s5.7 1.8 7 5.4"/>',
  back: '<path d="M14.6 5.4 8 12l6.6 6.6"/>',
  chevron: '<path d="m9.4 6 6 6-6 6"/>',
  share: '<path d="M12 14.6V4.6"/><path d="M8 8.2 12 4.4l4 3.8"/><path d="M5.4 13v6.6h13.2V13"/>',
  seal: '<rect x="4.6" y="4.6" width="14.8" height="14.8"/><path d="M9 8.6h6M12 8.6v6.8M9.2 12.2h5.6"/>',
  alert: '<circle cx="12" cy="12" r="8.2"/><path d="M12 8v4.6"/><path d="M12 15.6v.4"/>',
  refresh: '<path d="M19.4 12a7.4 7.4 0 1 1-2.2-5.2"/><path d="M19.6 4.6v4.6H15"/>',
  scan: '<path d="M4.6 8.4V4.6h3.8M15.6 4.6h3.8v3.8M19.4 15.6v3.8h-3.8M8.4 19.4H4.6v-3.8"/><path d="M7.6 12h8.8"/>',
  plus: '<path d="M12 5.4v13.2M5.4 12h13.2"/>',
  truck: '<path d="M3.6 6.6h10.2v9.6H3.6z"/><path d="M13.8 10h3.8l3 3.2v3h-6.8"/><circle cx="7.6" cy="17.4" r="1.6"/><circle cx="17" cy="17.4" r="1.6"/>',
  check: '<circle cx="12" cy="12" r="8.2"/><path d="m8.4 12.2 2.4 2.4 4.8-5"/>',
  home: '<path d="M4.6 11.2 12 4.8l7.4 6.4"/><path d="M6.4 9.8v9.6h11.2V9.8"/><path d="M10 19.4v-5h4v5"/>',
  heart: '<path d="M12 19.4S4.8 15.1 4.8 10a4 4 0 0 1 7.2-2.4A4 4 0 0 1 19.2 10c0 5.1-7.2 9.4-7.2 9.4z"/>',
  card: '<rect x="3.4" y="5.6" width="17.2" height="12.8" rx="1.6"/><path d="M3.4 9.8h17.2M7 14.8h3"/>',
  box: '<path d="M4.4 8 12 4.6 19.6 8v8L12 19.4 4.4 16z"/><path d="M4.4 8 12 11.4 19.6 8M12 11.4v8"/>',
  pin: '<path d="M12 19.8s-6.2-5.8-6.2-10.2a6.2 6.2 0 0 1 12.4 0C18.2 14 12 19.8 12 19.8z"/><circle cx="12" cy="9.6" r="2"/>',
  phone: '<path d="M7.4 4.6h3l1 3.4-1.8 1.4a10.4 10.4 0 0 0 4 4l1.4-1.8 3.4 1v3a1.6 1.6 0 0 1-1.8 1.6A14.6 14.6 0 0 1 5.8 6.4a1.6 1.6 0 0 1 1.6-1.8z"/>',
  camera: '<path d="M4.4 8.4h3l1.4-2h6.4l1.4 2h3v10H4.4z"/><circle cx="12" cy="13" r="3"/>',
  desk: '<rect x="4" y="4.6" width="16" height="14.8" rx="1.2"/><path d="M4 9.4h16M10 9.4v10"/>',
  receipt: '<path d="M6 4.6h12v14.8l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z"/><path d="M9 9h6M9 12.6h6"/>',
  more: '<path d="M5.4 11.8v.4M12 11.8v.4M18.6 11.8v.4"/>',
};

const svg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const uri = (body) => "data:image/svg+xml," + encodeURIComponent(svg(body));

const lines = [
  "/* 物相 单线图标（1.6px，随文字颜色）。",
  "   SVG 转成 data URI 当遮罩，颜色来自 background-color: currentColor。",
  "   由 tools/gen-icons.js 生成，改图标请改那个脚本再重新运行。 */",
  ".ic {",
  "  flex: none;",
  "  display: inline-block;",
  "  background-color: currentColor;",
  "  -webkit-mask-repeat: no-repeat;",
  "  -webkit-mask-position: center;",
  "  -webkit-mask-size: contain;",
  "  mask-repeat: no-repeat;",
  "  mask-position: center;",
  "  mask-size: contain;",
  "}",
];
Object.keys(ICONS).forEach((name) => {
  const u = uri(ICONS[name]);
  lines.push(`.ic-${name} {`, `  -webkit-mask-image: url("${u}");`, `  mask-image: url("${u}");`, `}`);
});
lines.push("");

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, lines.join("\n"), "utf8");
console.log(`icons: ${Object.keys(ICONS).length} -> ${path.relative(process.cwd(), OUT)} (${fs.statSync(OUT).size / 1024} KB)`);
