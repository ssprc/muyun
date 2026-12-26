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

// 对象字面量里不要写「键: undefined」（包括「键: cond ? a : undefined」）：wx.* 的 API 拿到值为 undefined 的键，在 iOS 的新基础库上会静默失败
// （实测 showModal 弹窗不出、回调也不来）。要按条件拼选项对象。比较（x === undefined）不算。
// 粗扫：先把注释、字符串、正则挖成空格（位置不变），再按 { 前一个记号区分对象字面量和代码块，只在对象字面量里找紧跟在 : 后面的 undefined。
function undefinedKeys(src) {
  const code = src.split("");
  const blank = (from, to) => {
    for (let k = from; k < to; k++) if (src[k] !== "\n") code[k] = " ";
  };
  let prev = "";
  for (let i = 0; i < src.length; ) {
    const c = src[i];
    let end = -1;
    if (c === "/" && src[i + 1] === "/") end = src.indexOf("\n", i) < 0 ? src.length : src.indexOf("\n", i);
    else if (c === "/" && src[i + 1] === "*") end = src.indexOf("*/", i + 2) < 0 ? src.length : src.indexOf("*/", i + 2) + 2;
    else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1;
      end = j + 1;
    } else if (c === "`") {
      // 模板字符串连 ${ } 里的代码一起挖掉
      let j = i + 1;
      while (j < src.length && src[j] !== "`") j += src[j] === "\\" ? 2 : 1;
      end = j + 1;
    } else if (c === "/" && "([{,;=:?!&|+-*%^~".includes(prev)) {
      let j = i + 1;
      let inClass = false;
      while (j < src.length && src[j] !== "\n" && (inClass || src[j] !== "/")) {
        if (src[j] === "[") inClass = true;
        else if (src[j] === "]") inClass = false;
        j += src[j] === "\\" ? 2 : 1;
      }
      end = j + 1;
      while (end < src.length && /[a-z]/i.test(src[end])) end += 1;
    }
    if (end > 0) {
      blank(i + 1, end);
      prev = c;
      i = end;
      continue;
    }
    if (!/\s/.test(c)) prev = c;
    i += 1;
  }
  const text = code.join("");
  const hits = [];
  const stack = [];
  let last = "";
  let word = "";
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if (/\s/.test(c)) {
      i += 1;
      continue;
    }
    if (c === "{" || c === "}") {
      // { 前面是运算符 / 括号 / return 这类，它就是对象字面量；前面是 ) } 或 else / do / try，就是代码块
      const afterExpr = "([{,;=:?!&|+-*%^~/".includes(last) || ["return", "typeof", "void", "new", "in", "of", "yield", "await"].includes(word);
      if (c === "{") stack.push(afterExpr ? "obj" : "block");
      else stack.pop();
      last = c;
      word = "";
      i += 1;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < text.length && /[\w$]/.test(text[j])) j += 1;
      const w = text.slice(i, j);
      if (w === "undefined" && last === ":" && stack[stack.length - 1] === "obj") hits.push(i);
      last = text[j - 1];
      word = w;
      i = j;
      continue;
    }
    last = c;
    word = "";
    i += 1;
  }
  return hits;
}
for (const f of files.filter((x) => x.endsWith(".js") && /^(pages|utils|components)\//.test(path.relative(ROOT, x).split(path.sep).join("/")))) {
  const rel = path.relative(ROOT, f);
  const src = fs.readFileSync(f, "utf8");
  for (const at of undefinedKeys(src)) {
    problem("对象字面量里有「键: undefined」", rel, `第 ${src.slice(0, at).split("\n").length} 行`, "wx.* 的 API 收到 undefined 值的键在 iOS 新基础库上会静默失败，按条件拼选项对象");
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
