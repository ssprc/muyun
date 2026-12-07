// 回放开发者工具编译出来的代码：从它的编译缓存里取出各个模块（SWC 转换后的），按小程序的模块规则加载，
// 看 app.js 和首页在求值、注册、onShow 时有没有抛错。
// 用法：node tools/replay-devtools-compile.js
const fs = require("fs");
const path = require("path");

const CACHE = path.join(
  process.env.LOCALAPPDATA,
  "微信开发者工具",
  "User Data",
  "2ca4252ffa87560ea1fd48b913e45179",
  "WeappCache",
  "WeappCompileCache",
  "79f088061085cc9c3da808e79fb8773e"
);

// 取每个模块最新的一份编译产物。包装函数的最后一个形参固定是 __passWAServiceGlobal__，正文从它之后开始
const modules = new Map();
for (const file of fs.readdirSync(CACHE)) {
  if (file.endsWith(".json")) continue;
  const full = path.join(CACHE, file);
  const text = fs.readFileSync(full, "utf8");
  const mtime = fs.statSync(full).mtimeMs;
  const re = /define\("([^"]+)"/g;
  let m;
  while ((m = re.exec(text))) {
    const open = text.indexOf("__passWAServiceGlobal__){", m.index);
    if (open < 0) continue;
    const start = open + "__passWAServiceGlobal__){".length;
    const end = text.indexOf("\n}));", start);
    if (end < 0) continue;
    const prev = modules.get(m[1]);
    if (!prev || mtime > prev.mtime) modules.set(m[1], { body: text.slice(start, end), mtime, file });
  }
}

console.log(`编译缓存里的模块：${modules.size} 个`);
console.log([...modules.keys()].join(", "));

// 小程序风格的 require：相对路径 + 省略扩展名
function normalize(from, request) {
  const base = from.split("/").slice(0, -1);
  for (const part of request.split("/")) {
    if (part === "." || part === "") continue;
    if (part === "..") base.pop();
    else base.push(part);
  }
  let id = base.join("/");
  if (!id.endsWith(".js")) id += ".js";
  return id;
}

// SWC 运行时的最小替身（只求值和小范围运行用）
const helpers = {
  "@swc/runtime/_object_spread.js": { exports: { _: (target, ...sources) => Object.assign(target, ...sources) }, deps: [] },
  "@swc/runtime/_object_spread_props.js": { exports: { _: (target, props) => Object.assign(target, props) }, deps: [] },
  "@swc/runtime/_object_without_properties.js": {
    exports: { _: (source, excluded) => {
      const out = {};
      for (const k of Object.keys(source)) if (!excluded.includes(k)) out[k] = source[k];
      return out;
    } },
    deps: [],
  },
  "@swc/runtime/_async_to_generator.js": {
    exports: {
      _: (generatorFn) =>
        function () {
          const self = this;
          const args = arguments;
          return new Promise((resolve, reject) => {
            const gen = generatorFn.apply(self, args);
            function step(nextFn, kind, arg) {
              let info;
              try {
                info = gen[kind](arg);
              } catch (e) {
                reject(e);
                return;
              }
              if (info.done) resolve(info.value);
              else Promise.resolve(info.value).then((v) => step(nextFn, "next", v), (e) => step(nextFn, "throw", e));
            }
            step(step, "next", undefined);
          });
        },
    },
    deps: [],
  },
  "@swc/runtime/_ts_generator.js": {
    exports: {
      // 和 TypeScript 的 __generator 相同的状态机
      _: function (thisArg, body) {
        const state = { label: 0, sent() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] };
        let f, y, t, g;
        g = { next: verb(0), throw: verb(1), return: verb(2) };
        return g;
        function verb(n) {
          return (v) => step([n, v]);
        }
        function step(op) {
          if (f) throw new TypeError("Generator is already executing.");
          while (true) {
            try {
              if (((f = 1), y && (t = op[0] & 2 ? y.return : op[0] ? y.throw || ((t = y.return) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done)) return t;
              if (((y = 0), t)) op = [op[0] & 2, t.value];
              switch (op[0]) {
                case 0:
                case 1:
                  t = op;
                  break;
                case 4:
                  state.label++;
                  return { value: op[1], done: false };
                case 5:
                  state.label++;
                  y = op[1];
                  op = [0];
                  continue;
                case 7:
                  op = state.ops.pop();
                  state.trys.pop();
                  continue;
                default:
                  if (!((t = state.trys), (t = t.length > 0 && t[t.length - 1])) && (op[0] === 6 || op[0] < 2)) {
                    op = [0];
                    continue;
                  }
                  if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) {
                    state.label = op[1];
                    break;
                  }
                  if (op[0] === 6 && state.label < t[1]) {
                    state.label = t[1];
                    t = op;
                    break;
                  }
                  if (t && state.label < t[2]) {
                    state.label = t[2];
                    state.ops.push(op);
                    break;
                  }
                  if (t[2]) state.ops.pop();
                  state.trys.pop();
                  continue;
              }
              op = body.call(thisArg, state);
            } catch (e) {
              op = [6, e];
              y = 0;
            } finally {
              f = t = 0;
            }
            if (op[0] & 5) throw op[1];
            return { value: op[0] ? op[1] : void 0, done: true };
          }
        }
      },
    },
    deps: [],
  },
  "@swc/runtime/_define_property.js": { exports: { _: (obj, key, value) => Object.defineProperty(obj, key, { value, enumerable: true, configurable: true, writable: true }) }, deps: [] },
  "@swc/runtime/_sliced_to_array.js": { exports: { _: (arr, n) => (Array.isArray(arr) ? arr : Array.from(arr)).slice(0, n || arr.length) }, deps: [] },
  "@swc/runtime/_to_consumable_array.js": { exports: { _: (arr) => (Array.isArray(arr) ? arr.slice() : Array.from(arr)) }, deps: [] },
  "@swc/runtime/_array_without_holes.js": { exports: { _: (arr) => (Array.isArray(arr) ? arr.slice() : Array.from(arr)) }, deps: [] },
  "@swc/runtime/_iterable_to_array.js": { exports: { _: (arr) => Array.from(arr) }, deps: [] },
  "@swc/runtime/_array_with_holes.js": { exports: { _: (arr) => arr }, deps: [] },
  "@swc/runtime/_export_star.js": { exports: { _: (from, to) => Object.keys(from).forEach((k) => { if (k !== "default" && !(k in to)) Object.defineProperty(to, k, { enumerable: true, get: () => from[k] }); }) }, deps: [] },
  "@swc/runtime/_type_of.js": { exports: { _: (v) => typeof v }, deps: [] },
  "@swc/runtime/_class_call_check.js": { exports: { _: (inst, ctor) => { if (!(inst instanceof ctor)) throw new TypeError("Cannot call a class as a function"); } }, deps: [] },
};

const registry = new Map(Object.entries(helpers));
const wxCalls = [];
let appConfig = null;
let pageConfig = null;
const wxStub = new Proxy(
  {
    getWindowInfo: () => ({ windowWidth: 390, windowHeight: 844, screenHeight: 844, screenWidth: 390, statusBarHeight: 47, pixelRatio: 3, safeArea: { top: 47, bottom: 810, left: 0, right: 390, width: 390, height: 763 } }),
    getMenuButtonBoundingClientRect: () => ({ width: 87, height: 32, top: 51, bottom: 83, left: 296, right: 383 }),
    getStorageSync: () => "",
    setStorageSync: () => {},
    cloud: undefined,
  },
  {
    get(target, prop) {
      if (prop in target) {
        const fn = target[prop];
        return (...args) => {
          wxCalls.push(String(prop));
          return fn(...args);
        };
      }
      return (...args) => {
        wxCalls.push(String(prop));
      };
    },
  }
);

function loadModule(id) {
  if (registry.has(id)) {
    const hit = registry.get(id);
    return hit.exports && hit.__esModule !== undefined ? hit : hit.exports;
  }
  const found = modules.get(id);
  if (!found) throw new Error(`模块不在编译缓存里：${id}`);
  const module = { exports: {} };
  registry.set(id, module);
  const require = (request) => {
    const target = normalize(id, request);
    if (!modules.has(target) && !registry.has(target) && target.startsWith("@swc/runtime/")) {
      // 没列出的 SWC 辅助模块：给一个会报错的占位，方便看见
      throw new Error(`回放脚本没有实现这个编译辅助模块：${target}`);
    }
    return loadModule(target);
  };
  const factory = new Function(`return (function(require, module, exports, window, top, document, frames, self, location, navigator, localStorage, history, Caches, screen, alert, confirm, prompt, fetch, XMLHttpRequest, WebSocket, webkit, WeixinJSCore, Reporter, print, URL, DOMParser, requestAnimationFrame, getComputedStyle, Node, upload, preview, build, showDecryptedInfo, cleanAppCache, syncMessage, checkProxy, showSystemInfo, showMyOpenId, restoreLocalData, openVendor, openMiniapp, openMiniappBuilder, openMiniappIpa, openCrashDir, openCache, openEngine, cleanEngineWASM, openEditorCache, openToolsLog, showRequestInfo, help, showDebugInfoTable, closeDebug, showDebugInfo, __global, getMessageTunnelInfo, loadBabelMod, openInspect, openUserDataPath, WeixinJSBridge, __WeixinJSBridge, __passWAServiceGlobal__){${found.body}\n});`)();
  factory(require, module, module.exports);
  return module.exports;
}

const sandbox = { wx: wxStub, App: (cfg) => { appConfig = cfg; }, Page: (cfg) => { pageConfig = cfg; }, Component: (cfg) => cfg, getApp: () => ({ globalData: {} }), getCurrentPages: () => [], console };
Object.assign(globalThis, sandbox);

let problems = 0;
function attempt(label, fn) {
  try {
    fn();
    console.log("✓", label);
  } catch (e) {
    problems += 1;
    console.log("✗", label, "\n   ", (e && e.stack) || e);
  }
}

attempt("app.js 求值并注册 App", () => {
  loadModule("app.js");
  if (!appConfig) throw new Error("App() 没有被调用");
});
attempt("App onLaunch / onShow", () => {
  appConfig.onLaunch.call(appConfig);
  appConfig.onShow && appConfig.onShow.call(appConfig);
});

for (const page of ["pages/home/home.js", "pages/pavilion/pavilion.js", "pages/profile/profile.js", "pages/detail/detail.js", "pages/checkout/checkout.js", "pages/order/order.js", "pages/orders/orders.js", "pages/claimed/claimed.js", "pages/claim/claim.js", "pages/work/orders/orders.js", "pages/work/pieces/pieces.js", "pages/work/new/new.js"]) {
  attempt(`${page} 求值并注册 Page`, () => {
    pageConfig = null;
    loadModule(page);
    if (!pageConfig) throw new Error("Page() 没有被调用");
    const inst = Object.assign({}, pageConfig);
    inst.data = JSON.parse(JSON.stringify(pageConfig.data));
    inst.setData = function (patch) {
      for (const k of Object.keys(patch)) {
        const parts = k.split(".");
        let o = this.data;
        for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
        o[parts[parts.length - 1]] = patch[k];
      }
    };
    if (inst.onLoad) inst.onLoad({ id: "local-0007", orderId: "local-o1" });
    inst.onShow && inst.onShow.call(inst);
  });
}
for (const comp of ["custom-tab-bar/index.js", "components/nav/index.js", "components/icon/index.js"]) {
  attempt(`${comp} 求值`, () => loadModule(comp));
}

console.log(`\nwx 调用序列（前 30 个）：${wxCalls.slice(0, 30).join(", ")}`);
console.log(problems ? `发现 ${problems} 个问题` : "回放没有报错");
process.exit(problems ? 1 : 0);
