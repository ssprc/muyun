// 静态检查：脚本和配置的语法、WXML 里的事件处理函数是否都在页面脚本里、引用的图片是否存在。
// 用法：node tools/check.js
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..", "miniprogram");
let problems = 0;
const problem = (...args) => {
  problems += 1;
  console.log("✗", ...args);
};

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) {
      if (name !== "node_modules") walk(p, out);
    } else out.push(p);
  }
  return out;
}

const files = walk(ROOT);
const app = JSON.parse(fs.readFileSync(path.join(ROOT, "app.json"), "utf8"));

for (const f of files) {
  const rel = path.relative(ROOT, f);
  const ext = path.extname(f);
  if (ext === ".js") {
    try {
      new vm.Script(fs.readFileSync(f, "utf8"), { filename: rel });
    } catch (e) {
      problem("脚本语法错误", rel, e.message);
    }
  } else if (ext === ".json" && !rel.includes(path.join("cloud", "seed"))) {
    try {
      JSON.parse(fs.readFileSync(f, "utf8"));
    } catch (e) {
      problem("配置格式错误", rel, e.message);
    }
  }
}

// 页面文件齐全
for (const page of app.pages) {
  for (const ext of [".js", ".wxml", ".json"]) {
    if (!fs.existsSync(path.join(ROOT, page + ext))) problem("页面缺文件", page + ext);
  }
}

// app.json 和各组件 JSON 里引用的组件都要存在
const jsonFiles = files.filter((x) => x.endsWith(".json") && !x.includes(path.join("cloudfunctions")));
for (const f of jsonFiles) {
  let cfg;
  try {
    cfg = JSON.parse(fs.readFileSync(f, "utf8"));
  } catch (e) {
    continue;
  }
  const using = Object.values(cfg.usingComponents || {});
  for (const ref of using) {
    const base = ref.startsWith("/") ? path.join(ROOT, ref) : path.resolve(path.dirname(f), ref);
    for (const ext of [".js", ".wxml", ".json"]) {
      if (!fs.existsSync(base + ext)) problem("组件文件不存在", path.relative(ROOT, f), ref + ext);
    }
  }
}
if (app.tabBar && app.tabBar.custom) {
  for (const ext of [".js", ".wxml", ".json"]) {
    if (!fs.existsSync(path.join(ROOT, "custom-tab-bar", "index" + ext))) problem("自定义标签栏缺文件", "custom-tab-bar/index" + ext);
  }
}

// JS 里每个相对 require 都要指到真实存在的文件；小程序运行时找不到模块时整个页面都起不来
for (const f of files.filter((x) => x.endsWith(".js") && !x.includes(path.join("cloudfunctions")))) {
  const rel = path.relative(ROOT, f);
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/require\(\s*["'](\.[^"']*)["']\s*\)/g)) {
    const target = path.resolve(path.dirname(f), m[1]);
    if (!fs.existsSync(target + ".js") && !fs.existsSync(path.join(target, "index.js"))) {
      problem("require 指向不存在的文件", rel, m[1]);
    }
  }
}

// WXML：事件处理函数要在对应脚本的 Page / Component 配置里；引用的本地图片要存在；静态类名要有样式
const imageRefs = new Set();
const allCss = files
  .filter((x) => x.endsWith(".wxss"))
  .map((x) => fs.readFileSync(x, "utf8"))
  .join("\n");
const classWarnings = [];
for (const f of files.filter((x) => x.endsWith(".wxml"))) {
  const rel = path.relative(ROOT, f);
  const wxml = fs.readFileSync(f, "utf8").replace(/<!--[\s\S]*?-->/g, "");
  const js = fs.readFileSync(f.replace(/\.wxml$/, ".js"), "utf8");
  const handlerRe = /\b(?:bind|catch):?([a-zA-Z]+)="([a-zA-Z_][\w]*)"/g;
  let m;
  while ((m = handlerRe.exec(wxml))) {
    const [, event, handler] = m;
    if (event === "touchmove" || event === "tap") continue;
    const defined = new RegExp(`(^|[\\s,{])${handler}\\s*\\(|(^|[\\s,{])(async\\s+)?${handler}\\s*:|\\b${handler}\\s*:`).test(js);
    if (!defined) problem("找不到事件处理函数", rel, handler);
  }
  for (const attr of wxml.matchAll(/(?:class|placeholder-class)="([^"]*)"/g)) {
    // {{ }} 里的表达式不参与：去掉后再按空格切
    const tokens = attr[1].replace(/\{\{[^}]*\}\}/g, " ").split(/\s+/);
    for (const token of tokens) {
      if (!token || token === "none") continue;
      if (!new RegExp(`\\.${token.replace(/[-]/g, "\\-")}(?![\\w-])`).test(allCss)) classWarnings.push(`${rel}: .${token}`);
    }
  }
  for (const src of wxml.matchAll(/src="(\/[^"{}]+\.\w+)"/g)) imageRefs.add(src[1]);
  // 标签配对粗查（属性值里的 {{ }} 先清掉）
  const clean = wxml.replace(/\{\{[^}]*\}\}/g, "");
  const stack = [];
  const tagRe = /<(\/?)([a-zA-Z][\w-]*)([^<>]*?)(\/?)>/g;
  let t;
  let broken = false;
  while (!broken && (t = tagRe.exec(clean))) {
    const [full, closing, name, , selfClosed] = t;
    if (closing) {
      const top = stack.pop();
      if (top !== name) {
        problem("标签没有配对", rel, `</${name}> 对应的是 <${top || "无"}>`);
        broken = true;
      }
    } else if (!selfClosed) stack.push(name);
  }
  if (!broken && stack.length) problem("标签没有闭合", rel, stack.join(", "));
}
for (const js of files.filter((x) => x.endsWith(".js"))) {
  for (const src of fs.readFileSync(js, "utf8").matchAll(/"(\/images\/[^"]+)"/g)) imageRefs.add(src[1]);
}
for (const ref of imageRefs) {
  if (!fs.existsSync(path.join(ROOT, ref))) problem("图片不存在", ref);
}

// 云函数：package.json 和 index.js 齐全
for (const dir of fs.readdirSync(path.join(ROOT, "cloudfunctions"))) {
  const base = path.join(ROOT, "cloudfunctions", dir);
  if (!fs.existsSync(path.join(base, "index.js"))) problem("云函数缺 index.js", dir);
  if (!fs.existsSync(path.join(base, "package.json"))) problem("云函数缺 package.json", dir);
}

for (const w of classWarnings) console.log("?", "没有样式的类名", w);

// 微信开发者工具自带官方的 WXML / WXSS 编译器，装了工具就顺手用它编译一遍（不需要打开工具的服务端口）
// 依次找：环境变量 WX_DEVTOOLS_RESOURCES 指定的位置、Windows 默认位置、Mac 默认位置。都指到工具的 resources 目录
const EXE = process.platform === "win32" ? ".exe" : "";
const compilers = [
  process.env.WX_DEVTOOLS_RESOURCES,
  path.join(process.env["ProgramFiles(x86)"] || "", "Tencent", "微信web开发者工具", "resources"),
  "/Applications/wechatwebdevtools.app/Contents/Resources",
]
  .filter(Boolean)
  .map((resources) => path.join(resources, "app.asar.unpacked", "node_modules", "wcc-exec"))
  .map((dir) => ({ wcc: path.join(dir, "wcc" + EXE), wcsc: path.join(dir, "wcsc" + EXE) }))
  .find((c) => fs.existsSync(c.wcc) && fs.existsSync(c.wcsc));
if (compilers) {
  const { wcc, wcsc } = compilers;
  const { spawnSync } = require("child_process");
  const opts = { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 };
  const posix = (p) => path.relative(ROOT, p).split(path.sep).join("/");
  const wxmls = files.filter((x) => x.endsWith(".wxml")).map(posix);
  const r1 = spawnSync(wcc, ["-d", ...wxmls], opts);
  if (r1.status !== 0 || (r1.stderr || "").trim()) problem("WXML 编译失败", String(r1.stderr || r1.stdout || "").slice(0, 400));
  for (const f of files.filter((x) => x.endsWith(".wxss"))) {
    const imports = [...fs.readFileSync(f, "utf8").matchAll(/@import\s+["']([^"']+)["']/g)].map((m) => posix(path.resolve(path.dirname(f), m[1])));
    const r = spawnSync(wcsc, ["-lc", "-db", posix(f), ...imports], opts);
    if (r.status !== 0 || (r.stderr || "").trim()) problem("WXSS 编译失败", posix(f), String(r.stderr || "").slice(0, 400));
  }
  console.log(`i 已用开发者工具自带的编译器编译 ${wxmls.length} 个 WXML 和全部 WXSS`);
} else {
  console.log("i 没找到开发者工具自带的编译器，跳过官方编译检查（工具要先编译过一次才有；装在默认位置以外时，用环境变量 WX_DEVTOOLS_RESOURCES 指到它的 resources 目录）");
}

console.log(problems ? `发现 ${problems} 个问题` : `检查通过：${app.pages.length} 个页面，${files.length} 个文件`);
process.exit(problems ? 1 : 0);
