// 云函数（miniprogram/cloudfunctions/）的本地测试：用一个内存版的 wx-server-sdk 代替真实的云开发，
// 在 Node 里按小程序端的调用方式跑这些函数。用法：node tools/test-cloud.js
//
// 它验证的是函数自己的逻辑：返回的字段、状态的流转、买家调不到商家接口、支付回调以查单为准。
// 真实云开发的表现这里模拟不出来，要部署之后在模拟器里确认；凡是对真实接口的假设，都写在假实现里对应的位置。
//
// 云函数目录里没有装 wx-server-sdk。这里加载函数源码时把它换成下面的假实现，仓库里不多出任何依赖。
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");
const { build } = require("./cloud-init/build.js");

const ROOT = path.join(__dirname, "..", "miniprogram");
const fileOf = (name) => path.join(ROOT, "cloudfunctions", name, "index.js");
const clone = (v) => JSON.parse(JSON.stringify(v));

// ---------- 假的 wx-server-sdk ----------
// 只实现这些函数用到的部分：集合上的 where / doc / orderBy / limit / field / get / count / add / update / set / remove，
// command 的比较和自增，getWXContext，微信支付的统一下单和查单，手机号验证。
function makeSdk() {
  // 集合名 → Map(_id → 文档)。没建的集合不能读，只有写入会把它建出来，这两点按真实云开发的行为来
  const tables = new Map();
  const table = (name, write) => {
    if (!tables.has(name)) {
      if (!write) throw new Error(`database collection not exists: ${name}`);
      tables.set(name, new Map());
    }
    return tables.get(name);
  };
  let seq = 0;
  const ctx = { OPENID: "o-buyer", APPID: "wx-test", ENV: "env-test" };
  // 微信支付那边的账：测试里标成「真的付了」的订单，查单才回 SUCCESS。
  // amountField 可以换成别的写法，用来看 payCallback 挡不挡得住字段名和预期不一样的情况
  const wepay = { paid: new Map(), down: false, amountField: "totalFee", unified: [], queries: [] };

  const isCmd = (v) => !!v && typeof v === "object" && v.__cmd;
  const cmd = (op, v) => ({ __cmd: op, v });
  const command = {
    lt: (v) => cmd("lt", v),
    gt: (v) => cmd("gt", v),
    lte: (v) => cmd("lte", v),
    gte: (v) => cmd("gte", v),
    neq: (v) => cmd("neq", v),
    in: (v) => cmd("in", v),
    inc: (n) => cmd("inc", n),
    set: (v) => cmd("set", v),
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function matches(value, cond) {
    if (!isCmd(cond)) return same(value, cond);
    switch (cond.__cmd) {
      case "lt":
        return value < cond.v;
      case "gt":
        return value > cond.v;
      case "lte":
        return value <= cond.v;
      case "gte":
        return value >= cond.v;
      case "neq":
        return value !== cond.v;
      case "in":
        return cond.v.includes(value);
      default:
        throw new Error(`假数据库不认识的查询：${cond.__cmd}`);
    }
  }

  // 写入的内容里带 _id，按会出错处理：读回来的文档都带着它，写回去之前应该去掉
  const guard = (data, what) => {
    if (data && "_id" in data) throw new Error(`${what}：写入内容里带了 _id`);
    return data;
  };
  const apply = (d, data) => {
    Object.keys(data).forEach((k) => {
      if (!isCmd(data[k])) d[k] = clone(data[k]);
      else if (data[k].__cmd === "inc") d[k] = (d[k] || 0) + data[k].v;
      else if (data[k].__cmd === "set") d[k] = clone(data[k].v);
    });
  };

  // 链式调用和真实接口一样：每一步返回一个新的查询对象，原来的不变（函数会在同一个 collection 上接好几条链）
  function collection(name) {
    const make = (st) => {
      const rows = () => {
        let list = [...table(name).values()];
        if (st.id !== null) list = list.filter((d) => d._id === st.id);
        if (Object.keys(st.filter).length) list = list.filter((d) => Object.keys(st.filter).every((k) => matches(d[k], st.filter[k])));
        if (st.order) {
          const [f, dir] = st.order;
          list.sort((a, b) => (a[f] < b[f] ? -1 : a[f] > b[f] ? 1 : 0) * (dir === "desc" ? -1 : 1));
        }
        if (st.take !== Infinity) list = list.slice(0, st.take);
        return list;
      };
      const view = (d) => (st.fields ? Object.keys(st.fields).reduce((o, k) => { if (k in d) o[k] = d[k]; return o; }, { _id: d._id }) : d);
      return {
        where: (filter) => make({ ...st, filter: { ...st.filter, ...filter } }),
        doc: (id) => make({ ...st, id: String(id) }),
        orderBy: (f, dir) => make({ ...st, order: [f, dir] }),
        limit: (n) => make({ ...st, take: n }),
        field: (p) => make({ ...st, fields: p }),
        async get() {
          // 查询返回 { data: [文档…] }；按 id 取一个只返回 { data: 文档 }，取不到会报错
          if (st.id === null) return { data: rows().map((d) => clone(view(d))) };
          if (!table(name).has(st.id)) throw new Error(`document.get:fail document with _id ${st.id} does not exist`);
          return { data: clone(view(table(name).get(st.id))) };
        },
        async count() { return { total: rows().length }; },
        async add({ data }) {
          const _id = data._id != null ? String(data._id) : `id${++seq}`;
          const t = table(name, true);
          if (t.has(_id)) throw new Error(`add：_id 已存在 ${_id}`);
          t.set(_id, { ...clone(data), _id });
          return { _id };
        },
        async update({ data }) {
          guard(data, "update");
          const hit = rows();
          hit.forEach((d) => apply(d, data));
          return { stats: { updated: hit.length } };
        },
        async set({ data }) {
          guard(data, "set");
          if (st.id === null) throw new Error("假数据库：set 只支持 doc(id).set");
          table(name, true).set(st.id, { ...clone(data), _id: st.id });
          return { stats: { updated: 1 } };
        },
        async remove() {
          const hit = rows();
          hit.forEach((d) => table(name).delete(d._id));
          return { stats: { removed: hit.length } };
        },
      };
    };
    return make({ filter: {}, id: null, order: null, take: Infinity, fields: null });
  }

  // 云存储：cloudPath → 文件大小。fileID 由路径决定，同一个路径再传一次还是同一个 fileID
  const files = new Map();
  // 云存储里文件的内容：fileID → Buffer，给要读图的函数（writeIntro）用
  const fileBuffers = new Map();
  async function createCollection(name) {
    if (tables.has(name)) throw new Error("database collection already exists");
    tables.set(name, new Map());
  }

  const sdk = {
    DYNAMIC_CURRENT_ENV: "DYNAMIC",
    init() {},
    database: () => ({ collection, command, createCollection }),
    getWXContext: () => ({ ...ctx }),
    async uploadFile({ cloudPath, fileContent }) {
      files.set(cloudPath, fileContent.length);
      return { fileID: `cloud://env-test/${cloudPath}` };
    },
    // 读云存储里的图：真实接口返回 { fileContent: Buffer }，文件不在时抛错
    async downloadFile({ fileID }) {
      if (!fileBuffers.has(fileID)) throw new Error(`cloud.downloadFile:fail file ${fileID} does not exist`);
      return { fileContent: fileBuffers.get(fileID) };
    },
    // 删云存储里的文件：真实接口对不存在的文件不抛错，只在 fileList 里报 status -1
    async deleteFile({ fileList }) {
      const out = (fileList || []).map((fileID) => {
        const p = String(fileID).replace(/^cloud:\/\/[^/]+\//, "");
        if (!files.has(p)) return { fileID, status: -1, errmsg: "file not exist" };
        files.delete(p);
        return { fileID, status: 0 };
      });
      return { fileList: out };
    },
    openapi: {
      phonenumber: {
        // 真实接口换号码失败时抛错；返回的字段名是驼峰的 phoneInfo.phoneNumber
        async getPhoneNumber({ code }) {
          if (code !== "good") throw new Error(`openapi.phonenumber.getPhoneNumber:fail invalid code ${code}`);
          return { phoneInfo: { phoneNumber: "13900001111", purePhoneNumber: "13900001111", countryCode: "86" } };
        },
      },
    },
    cloudPay: {
      async unifiedOrder(params) {
        wepay.unified.push(params);
        return {
          returnCode: "SUCCESS",
          resultCode: "SUCCESS",
          payment: { timeStamp: "1", nonceStr: params.nonceStr, package: "prepay_id=fake", signType: "RSA", paySign: "fake" },
        };
      },
      // 入参用驼峰，返回也是驼峰（wx-server-sdk 会把微信返回的下划线写法转成驼峰）
      async queryOrder(params) {
        wepay.queries.push(params);
        if (wepay.down) throw new Error("cloudPay.queryOrder:fail 网络不通");
        const hit = wepay.paid.get(params.outTradeNo);
        const res = { returnCode: "SUCCESS", resultCode: "SUCCESS", tradeState: hit ? "SUCCESS" : "NOTPAY", outTradeNo: params.outTradeNo };
        if (hit) {
          res.transactionId = hit.transactionId;
          if (wepay.amountField) res[wepay.amountField] = hit.totalFee;
        }
        return res;
      },
    },
    // 给测试用的后门
    __: {
      ctx,
      wepay,
      tables,
      files,
      create: (name) => table(name, true),
      table: (name) => table(name),
      doc: (name, id) => table(name).get(String(id)),
      putFile: (fileID, buffer) => fileBuffers.set(fileID, buffer),
    },
  };
  return sdk;
}

// ---------- 加载云函数 ----------
// 函数里的商家白名单和商户号是写死的常量。测试需要换掉它们时改源码文本再加载，找不到就报错，
// 所以测试里的主理人是 o-admin，和仓库里填的真实 openid 无关
const CONSTANTS = {
  admin: [/^const ADMIN_OPENIDS = \[.*\];$/m, 'const ADMIN_OPENIDS = ["o-admin"];'],
  mch: [/^const SUB_MCH_ID = ".*";$/m, 'const SUB_MCH_ID = "1900000001";'],
  // claimPiece 里预留的每人待确认认领上限，默认 0（不限）；换成 1 来测限制生效
  limit: [/^const CLAIM_MAX_PENDING = 0;.*$/m, "const CLAIM_MAX_PENDING = 1;"],
};
const logs = [];
// 执行一段函数源码：require("wx-server-sdk") 换成假实现，其余依赖（函数目录里的文件）按这个文件的位置照常解析
function run(sdk, file, src) {
  const local = require("module").createRequire(file);
  const mod = { exports: {} };
  new vm.Script(`(function (require, module, exports, __dirname) {\n${src}\n})`, { filename: file }).runInThisContext()(
    (id) => (id === "wx-server-sdk" ? sdk : local(id)),
    mod,
    mod.exports,
    path.dirname(file),
  );
  return mod.exports;
}
const loadFile = (sdk, file) => run(sdk, file, fs.readFileSync(file, "utf8"));
function load(sdk, name, opts = {}) {
  let src = fs.readFileSync(fileOf(name), "utf8");
  Object.keys(opts).forEach((k) => {
    if (!opts[k]) return;
    const [from, to] = CONSTANTS[k];
    assert.ok(from.test(src), `${name} 里没有找到要替换的内容：${from}`);
    src = src.replace(from, to);
  });
  return run(sdk, fileOf(name), src);
}

const readJsonl = (f) => fs.readFileSync(path.join(ROOT, "cloud", "seed", f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
// 导入 cloud/seed 下的演示数据。作品和轮播图在种子文件里没有 _id，这里按编号给一个，测试里好引用
function seed(sdk) {
  const put = (name, rows, idOf) => rows.forEach((r) => sdk.__.create(name).set(idOf(r), { ...clone(r), _id: idOf(r) }));
  put("series", readJsonl("series.json"), (s) => s._id);
  put("pieces", readJsonl("pieces.json"), (p) => `p-${p.no}`);
  put("banners", readJsonl("banners.json"), (b) => `b-${b.sort}`);
  // 系列（families）和材质库（materials）：真实的云环境里由 catalog 在商家第一次打开工作台时建，这里直接建好
  put("families", readJsonl("families.json"), (f) => f._id);
  put("materials", readJsonl("materials.json"), (m) => m._id);
}

// 一个独立的云环境：带演示数据，10 个集合都建好，当前调用者是买家 o-buyer。bare 为真时什么都没有，像刚开通的环境
function world({ withSeed = true, bare = false } = {}) {
  const sdk = makeSdk();
  const cache = new Map();
  const get = (name, opts = {}) => {
    const key = name + JSON.stringify(opts);
    if (!cache.has(key)) cache.set(key, load(sdk, name, opts));
    return cache.get(key);
  };
  // 和小程序端的 utils/api.js 一样：ok 为真时给数据，否则抛一个带 code 的错误。
  // 带 admin 的调用：白名单换成测试值，调用者也换成主理人 o-admin，调完换回原来的调用者
  const call = async (name, data, opts = {}) => {
    const caller = sdk.__.ctx.OPENID;
    if (opts.admin) sdk.__.ctx.OPENID = "o-admin";
    try {
      const result = await get(name, opts).main(data || {});
      if (result && result.ok) return result;
      const e = new Error((result && result.msg) || "操作失败");
      e.code = (result && result.code) || "";
      // 失败时多带回来的字段（如 remove 拒绝时的 had）也挂到错误上，测试里看得到
      Object.keys(result || {}).forEach((k) => {
        if (!(k in e)) e[k] = result[k];
      });
      throw e;
    } finally {
      sdk.__.ctx.OPENID = caller;
    }
  };
  if (bare) return { sdk, get, call };
  if (withSeed) seed(sdk);
  ["users", "addresses", "favorites", "orders"].forEach((c) => sdk.__.create(c));
  return { sdk, get, call };
}
const as = (sdk, openid) => { sdk.__.ctx.OPENID = openid; };

const ADMIN = { admin: true };
const PAY = { mch: true };
const LIMIT = { limit: true };
const ADDR = { name: "林晚舟", phone: "13800002061", region: ["浙江省", "杭州市", "西湖区"], detail: "满觉陇路 12 号" };
const HIDDEN = ["claimCode", "owner", "orderId"];
const noLeak = (piece, where) => HIDDEN.forEach((k) => assert.ok(!(k in piece), `${where} 不应返回 ${k}`));
// 伪造的支付通知：字段和真的一模一样，但微信那边其实没有这笔付款
const notice = (no, fee) => ({ returnCode: "SUCCESS", resultCode: "SUCCESS", outTradeNo: no, totalFee: fee, transactionId: "420000FAKE" });
const snakeNotice = (no, fee) => ({ return_code: "SUCCESS", result_code: "SUCCESS", out_trade_no: no, total_fee: fee, transaction_id: "420000FAKE" });
const payFor = (w, order, fee = order.amountFen) => w.sdk.__.wepay.paid.set(order.no, { totalFee: fee, transactionId: "420000REAL" });

let passed = 0;
const realError = console.error;
console.error = (...a) => logs.push(a.map(String).join(" "));
async function test(name, fn) {
  logs.length = 0;
  try {
    await fn();
    passed += 1;
    console.log("✓", name);
  } catch (e) {
    console.log("✗", name, "\n   ", (e && e.stack) || e);
    process.exitCode = 1;
  }
}
const failsWith = (promise, code) =>
  promise.then(
    () => {
      throw new Error(`应当失败（${code}）`);
    },
    (e) => {
      assert.strictEqual(e.code, code, `错误码应为 ${code}，实际 ${e.code}：${e.message}`);
      return e;
    },
  );

const realNow = Date.now;
let offset = 0;
Date.now = () => realNow() + offset;
const DAY = 24 * 3600 * 1000;

(async () => {
  // ---------- 空环境 ----------
  await test("空环境：集合没建之前读会报错；建了空集合之后各页都能打开", async () => {
    const w = world({ withSeed: false });
    await assert.rejects(w.call("getHome"), /collection not exists/);
    ["series", "pieces", "banners", "users", "addresses", "favorites", "orders", "counters"].forEach((c) => w.sdk.__.create(c));
    for (const [name, key] of [["getHome", "banners"], ["getSeries", "series"], ["getGallery", "pieces"], ["getFavorites", "pieces"], ["getAddresses", "addresses"], ["getOrders", "orders"]]) {
      const res = await w.call(name);
      assert.deepStrictEqual(res[key], [], `${name} 在空集合上应返回空列表`);
    }
    // 新加的系列、材质两个集合还没建时，系列页照样能打开
    assert.deepStrictEqual((await w.call("getSeries")).families, []);
    await failsWith(w.call("getSeriesDetail", { id: "nope" }), "NOT_FOUND");
    assert.strictEqual((await w.call("getUser")).user.nickName, "");
    assert.deepStrictEqual((await w.call("listPieces", {}, ADMIN)).pieces, []);
    assert.deepStrictEqual((await w.call("listOrders", {}, ADMIN)).orders, []);
    await failsWith(w.call("createPiece", { name: "x", seriesId: "s-x", material: "y", highlight: "z", images: ["a.jpg"] }, ADMIN), "INVALID");
  });

  await test("商家作品列表：每件带着器型名和所属分类（seriesId → series.familyId → families）；families 集合还没建、器型没归分类时分类留空，照样能读", async () => {
    const w = world();
    const { pieces } = await w.call("listPieces", {}, ADMIN);
    const row = (no) => pieces.find((p) => p.no === no);
    assert.ok(pieces.every((p) => "seriesName" in p && "familyId" in p && "familyName" in p), "每件都带这三个字段");
    assert.deepStrictEqual(["0005", "0007"].map((no) => [row(no).seriesName, row(no).familyId, row(no).familyName]), [["茶则", "f-wenwan", "红木×文玩"], ["龟背竹杯垫", "f-rezhi", "红木×热植"]], "器型名、分类 id、分类名都对得上");
    // 器型没归分类（familyId 空）：分类两项都留空，器型名照带
    delete w.sdk.__.doc("series", "s-chaze").familyId;
    let again = (await w.call("listPieces", {}, ADMIN)).pieces;
    assert.deepStrictEqual([again.find((p) => p.no === "0005").seriesName, again.find((p) => p.no === "0005").familyId, again.find((p) => p.no === "0005").familyName], ["茶则", "", ""]);
    // families 是后加的集合：还没建的环境里按空的算，不报错，familyId 还在
    w.sdk.__.tables.delete("families");
    again = (await w.call("listPieces", {}, ADMIN)).pieces;
    assert.deepStrictEqual([again.find((p) => p.no === "0007").familyId, again.find((p) => p.no === "0007").familyName, again.length], ["f-rezhi", "", pieces.length]);
  });

  await test("初始化函数：口令不对不动任何东西；口令对了建集合、传图片、写演示数据；重跑不重复、不重传", async () => {
    const built = build(fs.mkdtempSync(path.join(os.tmpdir(), "wx-init-test-")));
    const w = world({ bare: true });
    const init = loadFile(w.sdk, built.file);
    assert.strictEqual((await init.main({})).ok, false, "没带口令");
    assert.strictEqual((await init.main({ token: "猜的" })).ok, false, "口令不对");
    assert.deepStrictEqual([w.sdk.__.tables.size, w.sdk.__.files.size], [0, 0], "口令不对时不建集合、不传文件");

    const first = await init.main({ token: built.token });
    assert.strictEqual(first.ok, true);
    assert.ok(Object.keys(first.collections).length === 10 && Object.values(first.collections).every((v) => v === "新建"), JSON.stringify(first.collections));
    assert.deepStrictEqual([first.families, first.materials, first.series, first.pieces.length, first.banners.length, first.uploaded], [2, 3, 4, 6, 3, 16]);
    // 写进去的演示数据能被各页正常读出来：首页、系列、轮播图点进去的目标都在
    const { banners, pieces } = await w.call("getHome");
    assert.deepStrictEqual(pieces.map((p) => p.no), ["0007", "0005", "0008"]);
    assert.ok(pieces.every((p) => p.images[0] === `cloud://env-test/pieces/p-${p.no}/01.jpg`), "作品图传到了云存储，按文档里约定的路径放");
    assert.strictEqual(pieces[0].images.length, 3);
    assert.deepStrictEqual(banners.map((b) => b.linkId), ["s-guibeizhu", "p-0007", "p-0005"]);
    assert.ok(banners.every((b) => b.image === `cloud://env-test/banners/b-${b.sort}.jpg`));
    assert.strictEqual((await w.call("getSeriesDetail", { id: banners[0].linkId })).series.name, "龟背竹杯垫");
    for (const b of banners.slice(1)) assert.strictEqual((await w.call("getPiece", { id: b.linkId })).piece.no, b.linkId.slice(2), "轮播图链接的作品存在");
    const listed = await w.call("getSeries");
    assert.strictEqual(listed.series.length, 4);
    // 系列和材质库也写进去了：器型能对上所属的系列，材质带着材质码
    assert.deepStrictEqual(listed.families.map((f) => f.name), ["红木×文玩", "红木×热植"]);
    assert.deepStrictEqual(listed.series.filter((s) => s.familyName === "红木×文玩").map((s) => s.name), ["茶则", "镇纸", "香插"], "器型对上了所属的系列");
    // 材质按材质库里的顺序排。No. 0001 没上架是隐藏，材质是微凹黄檀，不算进去
    assert.strictEqual((await w.call("getSeriesDetail", { id: "s-guibeizhu" })).materials.map((m) => `${m.name}×${m.count}`).join(","), "大红酸枝×2");
    // 演示里等认领的两件，用种子里的认领码能认领
    assert.strictEqual((await w.call("claimPiece", { no: "0001", code: "1101" })).ok, true);
    assert.strictEqual((await w.call("claimPiece", { no: "0006", code: "6606" })).ok, true);

    // 重跑：不重复写，也不重传
    const again = await init.main({ token: built.token });
    assert.ok(Object.values(again.collections).every((v) => v === "已有"));
    assert.deepStrictEqual([again.families, again.materials, again.series, again.uploaded, again.banners.length, again.pieces.filter((x) => x.endsWith("新建")).length], [0, 0, 0, 0, 0, 0]);
    assert.deepStrictEqual([w.sdk.__.files.size, w.sdk.__.table("pieces").size, w.sdk.__.table("banners").size], [16, 6, 3]);
    // 中途断了（比如传图时超时）：缺的那几条重跑会补上，已有的不动
    w.sdk.__.table("pieces").delete("p-0007");
    w.sdk.__.table("banners").delete("b-3");
    const resumed = await init.main({ token: built.token });
    assert.deepStrictEqual([resumed.pieces, resumed.banners, resumed.uploaded], [["0001 已有", "0003 已有", "0005 已有", "0006 已有", "0007 新建", "0008 已有"], ["茶则 · 一叶"], 4]);
    assert.deepStrictEqual([w.sdk.__.table("pieces").size, w.sdk.__.table("banners").size], [6, 3]);
    fs.rmSync(path.dirname(built.dir), { recursive: true, force: true });
  });

  // ---------- 浏览 ----------
  await test("首页：轮播图 + 在售作品，首页首位排最前，不带认领码和主人", async () => {
    const w = world();
    const { banners, pieces } = await w.call("getHome");
    assert.deepStrictEqual(banners.map((b) => b.sort), [1, 2, 3]);
    assert.deepStrictEqual(pieces.map((p) => p.no), ["0007", "0005", "0008"]);
    assert.strictEqual(pieces[0].seriesName, "龟背竹杯垫");
    assert.strictEqual(pieces[0].image, pieces[0].images[0]);
    pieces.forEach((p) => noLeak(p, "getHome"));
  });

  await test("系列：带分类切换的列表；系列上带所属分类和可定制的材质名；件数和价格区间现算", async () => {
    const w = world();
    const { families, series } = await w.call("getSeries");
    assert.deepStrictEqual(families.map((f) => [f.name, f.productCount]), [["红木×文玩", 3], ["红木×热植", 1]], "分类按 sort 排，带着显示中的系列数");
    assert.deepStrictEqual(series.map((s) => s.name), ["龟背竹杯垫", "茶则", "镇纸", "香插"]);
    const leaf = series[0];
    // 件数不含隐藏的 No. 0001：和系列详情页摆出来的两件对得上
    assert.deepStrictEqual([leaf.pieceCount, leaf.onSaleCount, leaf.collectedCount, leaf.priceText], [2, 2, 0, "¥148–¥168"]);
    assert.deepStrictEqual([leaf.familyName, leaf.custom, leaf.customMaterials], ["红木×热植", true, ["大红酸枝", "微凹黄檀"]]);
    assert.deepStrictEqual([series[2].onSaleCount, series[2].priceText, series[2].familyName, series[2].customMaterials], [0, "", "红木×文玩", []]);
  });

  await test("系列详情：在售的排前面，不带认领码；带各材质的件数给筛选用", async () => {
    const w = world();
    const { series, pieces, materials } = await w.call("getSeriesDetail", { id: "s-guibeizhu" });
    assert.strictEqual(series.name, "龟背竹杯垫");
    // No. 0001 没上架也没人认领，是「隐藏」，不摆出来；件数和材质计数也不含它
    assert.deepStrictEqual(pieces.map((p) => p.no), ["0007", "0008"]);
    assert.ok(pieces.every((p) => p.seriesName === "龟背竹杯垫"));
    assert.strictEqual(series.pieceCount, 2, "件数按摆出来的算");
    pieces.forEach((p) => noLeak(p, "getSeriesDetail"));
    assert.deepStrictEqual(materials.map((m) => [m.name, m.count]), [["大红酸枝", 2]], "只算摆出来的：微凹黄檀那一件是隐藏的，材质页签不再显示它");
    assert.deepStrictEqual([series.familyName, series.customMaterials], ["红木×热植", ["大红酸枝", "微凹黄檀"]]);
    await failsWith(w.call("getSeriesDetail", { id: "nope" }), "NOT_FOUND");
  });

  await test("作品详情：买家看不到认领码，主理人看得到；同系列不含自己", async () => {
    const w = world();
    const mine = await w.call("getPiece", { id: "p-0007" });
    assert.strictEqual(mine.piece.status, "sale");
    assert.strictEqual(mine.favorited, false);
    assert.deepStrictEqual(mine.sameSeries.map((p) => p.no), ["0008"], "隐藏的作品不进同款");
    noLeak(mine.piece, "getPiece（买家）");
    mine.sameSeries.forEach((p) => noLeak(p, "getPiece 的同系列"));
    const admin = await w.call("getPiece", { id: "p-0007" }, ADMIN);
    assert.strictEqual(admin.piece.claimCode, "7707");
    await failsWith(w.call("getPiece", { id: "nope" }), "NOT_FOUND");
  });

  // ---------- 用户 ----------
  await test("个人资料：连着改两次、绑手机号，之前的内容都还在，返回里不带 _id", async () => {
    const w = world();
    const fresh = (await w.call("getUser")).user;
    assert.deepStrictEqual(fresh, { nickName: "", avatarUrl: "", phone: "", phoneBoundAt: 0, createdAt: fresh.createdAt });
    const one = await w.call("updateProfile", { nickName: "  林晚舟 " });
    assert.strictEqual(one.user.nickName, "林晚舟");
    const two = await w.call("updateProfile", { avatarUrl: "cloud://env/avatars/o-buyer.jpg" });
    assert.deepStrictEqual([two.user.nickName, two.user.avatarUrl], ["林晚舟", "cloud://env/avatars/o-buyer.jpg"]);
    const bound = await w.call("bindPhone", { code: "good" });
    assert.deepStrictEqual([bound.user.nickName, bound.user.avatarUrl, bound.user.phone], ["林晚舟", "cloud://env/avatars/o-buyer.jpg", "13900001111"]);
    assert.ok(bound.user.phoneBoundAt > 0);
    assert.ok(!("_id" in bound.user), "返回的资料里不应带 _id");
    await w.call("updateProfile", { nickName: "晚舟" });
    const saved = (await w.call("getUser")).user;
    assert.deepStrictEqual([saved.nickName, saved.phone], ["晚舟", "13900001111"]);
    assert.ok(!("_id" in saved), "读出来的资料里不带 _id");
    await failsWith(w.call("bindPhone", { code: "bad" }), "PHONE");
    await failsWith(w.call("bindPhone", {}), "INVALID");
    await failsWith(w.call("updateProfile", { nickName: "   " }), "INVALID");
    await failsWith(w.call("updateProfile", {}), "INVALID");
  });

  // ---------- 地址簿 ----------
  await test("地址簿：第一条自动成为默认并存进了数据库；换默认、编辑、删除都对", async () => {
    const w = world();
    await failsWith(w.call("saveAddress", { address: { ...ADDR, phone: "123" } }), "INVALID");
    await failsWith(w.call("saveAddress", { address: { ...ADDR, region: ["浙江省"] } }), "INVALID");
    const first = await w.call("saveAddress", { address: ADDR });
    assert.strictEqual(first.addresses[0].isDefault, true, "第一条地址应当是默认");
    assert.strictEqual((await w.call("getAddresses")).addresses[0].isDefault, true, "重新读出来也应当是默认");
    // 两条地址的创建时间错开一秒。同一毫秒里建的两条没有确定的先后，排序结果不稳定
    offset += 1000;
    const second = await w.call("saveAddress", { address: { ...ADDR, name: "收件人二" } });
    assert.deepStrictEqual(second.addresses.map((a) => [a.name, a.isDefault]), [["收件人二", false], ["林晚舟", true]], "新加的不是默认，第一条还是默认");
    const id2 = second.id;
    const swapped = await w.call("saveAddress", { id: id2, address: { ...ADDR, name: "收件人二", isDefault: true } });
    assert.deepStrictEqual(swapped.addresses.map((a) => [a.name, a.isDefault]), [["收件人二", true], ["林晚舟", false]]);
    as(w.sdk, "o-buyer2");
    await failsWith(w.call("saveAddress", { id: id2, address: ADDR }), "NOT_FOUND");
    as(w.sdk, "o-buyer");
    const removed = await w.call("deleteAddress", { id: id2 });
    assert.deepStrictEqual(removed.addresses.map((a) => [a.name, a.isDefault]), [["林晚舟", true]], "删掉默认的以后，剩下的一条成为默认");
    assert.strictEqual((await w.call("getAddresses")).addresses[0].isDefault, true);
    await failsWith(w.call("deleteAddress", { id: id2 }), "NOT_FOUND");
    offset = 0;
  });

  await test("收藏：收藏和取消各一次，重复点不会存两条", async () => {
    const w = world();
    assert.deepStrictEqual((await w.call("toggleFavorite", { pieceId: "p-0007" })).favorited, true);
    assert.deepStrictEqual((await w.call("toggleFavorite", { pieceId: "p-0007" })).favorited, false);
    assert.deepStrictEqual((await w.call("toggleFavorite", { pieceId: "p-0007" })).favorited, true);
    const { pieces } = await w.call("getFavorites");
    assert.deepStrictEqual(pieces.map((p) => p.no), ["0007"]);
    noLeak(pieces[0], "getFavorites");
    as(w.sdk, "o-buyer2");
    assert.deepStrictEqual((await w.call("getFavorites")).pieces, []);
    as(w.sdk, "o-buyer");
    await w.call("toggleFavorite", { pieceId: "p-0007" });
    assert.deepStrictEqual((await w.call("getFavorites")).pieces, []);
  });

  await test("收藏列表：下架的作品不摆在里面，重新上架又回来；收藏的作品没了也不报错", async () => {
    const w = world();
    await w.call("toggleFavorite", { pieceId: "p-0007" });
    // 收藏时还在售，之后被下架：从收藏列表里消失，不留一个点进去是「没有找到」的入口
    const { piece: off } = await w.call("updatePiece", { id: "p-0007", patch: { onSale: false } }, ADMIN);
    assert.strictEqual(off.status, "hidden");
    assert.deepStrictEqual((await w.call("getFavorites")).pieces, [], "下架的不摆在收藏列表里");
    await w.call("updatePiece", { id: "p-0007", patch: { onSale: true } }, ADMIN);
    assert.deepStrictEqual((await w.call("getFavorites")).pieces.map((p) => p.no), ["0007"], "重新上架又回来");
    // 一直是隐藏的也能有收藏记录（收藏不看他能不能看）：同样不摆出来
    await w.call("toggleFavorite", { pieceId: "p-0001" });
    assert.deepStrictEqual((await w.call("getFavorites")).pieces.map((p) => p.no), ["0007"]);
    // 收藏记录指向的作品已经删了：跳过，不报错
    w.sdk.__.table("pieces").delete("p-0001");
    assert.deepStrictEqual((await w.call("getFavorites")).pieces.map((p) => p.no), ["0007"]);
  });

  // ---------- 认领 ----------
  await test("凭档案卡认领：认领码不对会拒绝；认领后进我的展馆；别人不能重复认领；撤销入藏回到隐藏", async () => {
    const w = world();
    await failsWith(w.call("claimPiece", { no: "0001", code: "0000" }), "WRONG_CODE");
    await failsWith(w.call("claimPiece", { no: "9999", code: "1101" }), "NOT_FOUND");
    const { piece } = await w.call("claimPiece", { no: "0001", code: "1101" });
    assert.deepStrictEqual([piece.status, piece.mine, piece.myClaim], ["claimed", true, false]);
    noLeak(piece, "claimPiece");
    await failsWith(w.call("claimPiece", { no: "0001", code: "1101" }), "ALREADY_CLAIMED");
    as(w.sdk, "o-buyer2");
    await failsWith(w.call("claimPiece", { no: "0001", code: "1101" }), "ALREADY_CLAIMED");
    await failsWith(w.call("claimAdmin", { action: "revoke", id: "p-0001" }), "NO_AUTH");
    const gallery2 = await w.call("getGallery");
    assert.deepStrictEqual([gallery2.pieces, gallery2.claiming], [[], []]);
    as(w.sdk, "o-buyer");
    const { pieces } = await w.call("getGallery");
    assert.deepStrictEqual(pieces.map((p) => p.no), ["0001"]);
    noLeak(pieces[0], "getGallery");
    // 撤销入藏（买家退货、认错了人）：这件没上架，回到隐藏
    await w.call("claimAdmin", { action: "revoke", id: "p-0001" }, ADMIN);
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0001").owner, "");
    await failsWith(w.call("getPiece", { id: "p-0001" }), "NOT_FOUND", "隐藏的作品按没找到返回");
    as(w.sdk, "o-buyer2");
    assert.strictEqual((await w.call("claimPiece", { no: "0001", code: "1101" })).ok, true);
  });

  await test("认领此件：在售的才能认领，两个人同时点只有一个成功；认领后所有人看到「已认领」、看不到价格", async () => {
    const w = world();
    // 已入藏的（0001 是隐藏的，0006 也是；0007 在售）。隐藏和已售的都不能认领
    await failsWith(w.call("claimPiece", { pieceId: "p-0001" }), "NOT_FOUND");
    await failsWith(w.call("claimPiece", { pieceId: "nope" }), "NOT_FOUND");
    await w.call("claimAdmin", { action: "markSold", id: "p-0008" }, ADMIN);
    await failsWith(w.call("claimPiece", { pieceId: "p-0008" }), "SOLD");
    await w.call("claimAdmin", { action: "unmarkSold", id: "p-0008" }, ADMIN);
    // 同一个人连着点两次：只有一次写得进去。后到的那次读到的是认领前的作品，被条件更新挡下，提示「刚刚被认领」
    const [first, second] = await Promise.all([w.call("claimPiece", { pieceId: "p-0007" }), w.call("claimPiece", { pieceId: "p-0007" }).catch((e) => e)]);
    assert.strictEqual(first.ok, true);
    assert.deepStrictEqual([second.code, first.piece.status, first.piece.myClaim], ["ALREADY_CLAIMED", "pendingClaim", true]);
    assert.strictEqual(second.message, "这件作品刚刚被认领，只能查看。", "被抢先的文案对齐需求 §九");
    assert.ok(first.piece.claimAt > 0, "带认领时间");
    noLeak(first.piece, "认领人自己");
    // 别人：详情页看到「已认领」，没有价格和认领人；首页、系列页都没有它了
    as(w.sdk, "o-buyer2");
    const other = await w.call("getPiece", { id: "p-0007" });
    assert.deepStrictEqual([other.piece.status, other.piece.myClaim, "claimer" in other.piece, "claimAt" in other.piece], ["pendingClaim", false, false, false], "认领人的 openid 不给别人");
    assert.deepStrictEqual((await w.call("getHome")).pieces.map((p) => p.no), ["0005", "0008"], "首页的在售作品里没有它");
    const { series, pieces: listed } = await w.call("getSeriesDetail", { id: "s-guibeizhu" });
    assert.deepStrictEqual([series.onSaleCount, listed.map((p) => [p.no, p.status])], [1, [["0008", "sale"], ["0007", "pendingClaim"]]], "系列页还摆着它，状态是已认领；在售件数只算在售的");
    listed.forEach((p) => noLeak(p, "getSeriesDetail"));
    await failsWith(w.call("claimPiece", { pieceId: "p-0007" }), "ALREADY_CLAIMED");
    const gallery2 = await w.call("getGallery");
    assert.deepStrictEqual([gallery2.pieces, gallery2.claiming], [[], []], "别人的展馆里没有它");
    // 认领人自己：展馆顶上有「认领中」；详情里拿得到自己的认领时间
    as(w.sdk, "o-buyer");
    const { claiming } = await w.call("getGallery");
    assert.deepStrictEqual(claiming.map((p) => p.no), ["0007"]);
    assert.strictEqual(claiming[0].myClaim, true, "认领人自己的视角带 myClaim，卡片显示「待商家确认」");
    noLeak(claiming[0], "getGallery 认领中");
    const mine = await w.call("getPiece", { id: "p-0007" });
    assert.deepStrictEqual([mine.piece.myClaim, mine.piece.claimer], [true, "o-buyer"]);
    // 认领中的不能改价、不能下架
    const { piece: locked } = await w.call("updatePiece", { id: "p-0007", patch: { onSale: false, priceFen: 1 } }, ADMIN);
    assert.deepStrictEqual([locked.onSale, locked.priceFen], [true, 16800]);
    // 商家列表带着认领人；没有资料时是空昵称（页面上显示「未设昵称 · openid 后 4 位」）
    let row = (await w.call("listPieces", {}, ADMIN)).pieces.find((p) => p.no === "0007");
    assert.deepStrictEqual([row.status, row.claimer, row.claimerName], ["pendingClaim", "o-buyer", ""]);
  });

  await test("确认入藏：认领人成为主人，公开显示已入藏；确认前作品被撤销的，这一下写不进去", async () => {
    const w = world();
    await w.call("claimPiece", { pieceId: "p-0007" });
    await failsWith(w.call("claimAdmin", { action: "confirm", id: "p-0005" }, ADMIN), "STATE", "没人认领的不能确认");
    await w.call("claimAdmin", { action: "confirm", id: "p-0007" }, ADMIN);
    const doc = w.sdk.__.doc("pieces", "p-0007");
    assert.deepStrictEqual([doc.owner, doc.claimer, doc.claimAt, doc.claimedAt > ""], ["o-buyer", "", "", true]);
    await failsWith(w.call("claimAdmin", { action: "confirm", id: "p-0007" }, ADMIN), "STATE", "已经入藏的不能再确认");
    // 公开显示「已入藏」，认领人的展馆里有它
    const { piece } = await w.call("getPiece", { id: "p-0007" });
    assert.strictEqual(piece.status, "claimed");
    assert.deepStrictEqual((await w.call("getGallery")).pieces.map((p) => p.no), ["0007"]);
    // 撤销认领：回到在售；标记过已售的回到已售
    await w.call("claimPiece", { pieceId: "p-0005" });
    await w.call("claimAdmin", { action: "revoke", id: "p-0005" }, ADMIN);
    let after = (await w.call("getPiece", { id: "p-0005" })).piece;
    assert.strictEqual(after.status, "sale");
    assert.deepStrictEqual((await w.call("getGallery")).claiming, []);
    await w.call("claimPiece", { pieceId: "p-0005" });
    await w.call("claimAdmin", { action: "markSold", id: "p-0005" }, ADMIN);
    await w.call("claimAdmin", { action: "revoke", id: "p-0005" }, ADMIN);
    after = (await w.call("getPiece", { id: "p-0005" })).piece;
    assert.strictEqual(after.status, "sold");
    await failsWith(w.call("claimAdmin", { action: "revoke", id: "p-0005" }, ADMIN), "STATE", "没人认领的不能撤销");
    await failsWith(w.call("claimAdmin", { action: "confirm", id: "nope" }, ADMIN), "NOT_FOUND");
  });

  await test("撤销入藏：站内交易的作品连订单号一起清掉，回到在售，不会卡在已售", async () => {
    const w = world();
    // 站内交易走完一遍：付款时锁上订单号，确认收货后入藏。主人和订单号都在
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    payFor(w, order);
    await w.get("payCallback", PAY).main(notice(order.no, order.amountFen));
    await w.call("shipOrder", { orderId: order._id, carrier: "顺丰", trackingNo: "SF1" }, ADMIN);
    await w.call("confirmReceipt", { orderId: order._id });
    const before = w.sdk.__.doc("pieces", "p-0007");
    assert.deepStrictEqual([before.owner, before.orderId, before.claimedAt > ""], ["o-buyer", order._id, true]);
    // 买家退货：撤销入藏。只清主人的话订单号还在，这件会一直算「已售」，没有任何接口能再清它
    await w.call("claimAdmin", { action: "revoke", id: "p-0007" }, ADMIN);
    const after = w.sdk.__.doc("pieces", "p-0007");
    assert.deepStrictEqual([after.owner, after.claimedAt, after.orderId], ["", "", ""], "主人、入藏日期、订单号一起清掉");
    assert.strictEqual((await w.call("getPiece", { id: "p-0007" })).piece.status, "sale", "回到在售");
    assert.strictEqual((await w.call("claimPiece", { pieceId: "p-0007" })).ok, true, "能重新被认领");
  });

  await test("认领上限：常量默认 0 不限；换成 1 以后第二件被 LIMIT 拒，被拒的不写认领人；按人算，档案卡认领不受限，确认或撤销后名额释放", async () => {
    // 仓库里的默认值是 0：连着认领两件都行，不多查一次
    const free = world();
    assert.strictEqual((await free.call("claimPiece", { pieceId: "p-0007" })).ok, true);
    assert.strictEqual((await free.call("claimPiece", { pieceId: "p-0005" })).ok, true);
    // 用源码替换把常量换成 1
    const w = world();
    assert.strictEqual((await w.call("claimPiece", { pieceId: "p-0007" }, LIMIT)).ok, true, "第一件认领成功");
    const denied = await failsWith(w.call("claimPiece", { pieceId: "p-0005" }, LIMIT), "LIMIT");
    assert.ok(denied.message.includes("1 件"), `提示里说了上限：${denied.message}`);
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0005").claimer, "", "被拒的那件没写上认领人");
    // 同一件再点，还是「你已认领」的提示，不是上限
    await failsWith(w.call("claimPiece", { pieceId: "p-0007" }, LIMIT), "ALREADY_CLAIMED");
    // 档案卡认领直接入藏，不占待确认的名额
    assert.strictEqual((await w.call("claimPiece", { no: "0006", code: "6606" }, LIMIT)).ok, true, "档案卡认领不受上限约束");
    await failsWith(w.call("claimPiece", { pieceId: "p-0008" }, LIMIT), "LIMIT", "入藏的不算待确认，名额还是 1 件");
    // 上限按人算：别人手里有待确认的不占我的
    as(w.sdk, "o-buyer2");
    assert.strictEqual((await w.call("claimPiece", { pieceId: "p-0005" }, LIMIT)).ok, true, "别的买家不受影响");
    await failsWith(w.call("claimPiece", { pieceId: "p-0008" }, LIMIT), "LIMIT");
    // 商家确认入藏：认领人的待确认少一件，名额释放
    await w.call("claimAdmin", { action: "confirm", id: "p-0005" }, ADMIN);
    assert.strictEqual((await w.call("claimPiece", { pieceId: "p-0008" }, LIMIT)).ok, true, "确认入藏后名额释放");
    // 商家撤销认领：也释放
    await w.call("claimAdmin", { action: "revoke", id: "p-0008" }, ADMIN);
    assert.strictEqual((await w.call("claimPiece", { pieceId: "p-0008" }, LIMIT)).ok, true, "撤销认领后名额释放");
  });

  await test("署名：认领时填了就存成认领人的昵称；没填不动；入藏后详情展签带藏家署名", async () => {
    const w = world();
    await w.call("claimPiece", { pieceId: "p-0007", name: "晚舟" });
    const row = (await w.call("listPieces", {}, ADMIN)).pieces.find((p) => p.no === "0007");
    assert.strictEqual(row.claimerName, "晚舟", "没有档案的用户，认领时顺手建了一条");
    // 确认入藏以后，详情的展签带「藏家署名 · 入藏日期」：署名公开可见，不带微信身份
    await w.call("claimAdmin", { action: "confirm", id: "p-0007" }, ADMIN);
    const mine = await w.call("getPiece", { id: "p-0007" });
    assert.deepStrictEqual([mine.piece.status, mine.piece.ownerName, mine.piece.claimedAt > ""], ["claimed", "晚舟", true]);
    noLeak(mine.piece, "getPiece（已入藏）");
    as(w.sdk, "o-buyer2");
    const others = await w.call("getPiece", { id: "p-0007" });
    assert.deepStrictEqual([others.piece.ownerName, "claimer" in others.piece], ["晚舟", false], "别人也看得到署名，看不到认领人 openid");
    as(w.sdk, "o-buyer");
    // 撤销入藏再认领：不填署名不改昵称
    await w.call("claimAdmin", { action: "revoke", id: "p-0007" }, ADMIN);
    await w.call("claimPiece", { pieceId: "p-0007" });
    const again = (await w.call("listPieces", {}, ADMIN)).pieces.find((p) => p.no === "0007");
    assert.strictEqual(again.claimerName, "晚舟", "不填署名不改昵称");
  });

  await test("标记已售：公开显示已售出、不显示价格；撤销已售回到在售", async () => {
    const w = world();
    await w.call("claimAdmin", { action: "markSold", id: "p-0007" }, ADMIN);
    const { piece } = await w.call("getPiece", { id: "p-0007" });
    assert.strictEqual(piece.status, "sold");
    assert.ok(!(await w.call("getHome")).pieces.some((p) => p.no === "0007"), "首页在售里没有它");
    await failsWith(w.call("claimAdmin", { action: "markSold", id: "p-0007" }, ADMIN), "STATE", "标记过的不能再标");
    // 已入藏的不能再标记已售
    await w.call("claimPiece", { no: "0006", code: "6606" });
    await failsWith(w.call("claimAdmin", { action: "markSold", id: "p-0006" }, ADMIN), "STATE");
    // 撤销已售：回到在售。没标记过的撤不了
    await w.call("claimAdmin", { action: "unmarkSold", id: "p-0007" }, ADMIN);
    assert.strictEqual((await w.call("getPiece", { id: "p-0007" })).piece.status, "sale");
    await failsWith(w.call("claimAdmin", { action: "unmarkSold", id: "p-0007" }, ADMIN), "STATE");
    await failsWith(w.call("claimAdmin", { action: "nope", id: "p-0007" }, ADMIN), "UNKNOWN");
  });

  await test("删作品：买家调不到；没人碰过的直接删；有主人 / 认领 / 订单 / 已售的要 force，拒绝时说明原因；删了各处都没了", async () => {
    const w = world();
    await failsWith(w.call("claimAdmin", { action: "remove", id: "p-0001" }), "NO_AUTH");
    await failsWith(w.call("claimAdmin", { action: "remove", id: "nope" }, ADMIN), "NOT_FOUND");
    await failsWith(w.call("claimAdmin", { action: "remove" }, ADMIN), "INVALID");
    // 没人碰过的：直接删，had 四样都是无，文档硬删
    const gone = await w.call("claimAdmin", { action: "remove", id: "p-0001" }, ADMIN);
    assert.deepStrictEqual([gone.ok, gone.removed, gone.had, gone.reasons], [true, "p-0001", { owner: false, claimer: false, orderId: false, soldAt: false }, []]);
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0001"), undefined, "pieces 那条文档删了");
    await failsWith(w.call("claimAdmin", { action: "remove", id: "p-0001" }, ADMIN), "NOT_FOUND", "再删一次按没找到");
    assert.ok(!(await w.call("listPieces", {}, ADMIN)).pieces.some((p) => p.no === "0001"), "商家列表里没了");
    // 有认领人的：不传 force 拒绝并说明原因，had 带回去；force 只认 true
    await w.call("claimPiece", { pieceId: "p-0007" });
    const refused = await failsWith(w.call("claimAdmin", { action: "remove", id: "p-0007" }, ADMIN), "FORCE_REQUIRED");
    assert.ok(/有人认领/.test(refused.message), "拒绝时说明是因为什么：" + refused.message);
    assert.deepStrictEqual(refused.had, { owner: false, claimer: true, orderId: false, soldAt: false });
    assert.ok(w.sdk.__.doc("pieces", "p-0007"), "没传 force 没删");
    await failsWith(w.call("claimAdmin", { action: "remove", id: "p-0007", force: "yes" }, ADMIN), "FORCE_REQUIRED");
    const forced = await w.call("claimAdmin", { action: "remove", id: "p-0007", force: true }, ADMIN);
    assert.deepStrictEqual([forced.removed, forced.had.claimer, forced.reasons], ["p-0007", true, ["有人认领"]]);
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007"), undefined);
    await failsWith(w.call("getPiece", { id: "p-0007" }), "NOT_FOUND", "详情页按没找到");
    assert.ok(!(await w.call("getSeriesDetail", { id: "s-guibeizhu" })).pieces.some((p) => p.no === "0007"), "商品页里没了");
    // 已入藏的、标过已售的、锁着订单的各一个：都要 force
    await w.call("claimPiece", { no: "0006", code: "6606" });
    const owned = await failsWith(w.call("claimAdmin", { action: "remove", id: "p-0006" }, ADMIN), "FORCE_REQUIRED");
    assert.ok(/已入藏/.test(owned.message));
    await w.call("claimAdmin", { action: "markSold", id: "p-0005" }, ADMIN);
    const sold = await failsWith(w.call("claimAdmin", { action: "remove", id: "p-0005" }, ADMIN), "FORCE_REQUIRED");
    assert.ok(/标记过已售/.test(sold.message));
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order } = await w.call("createOrder", { pieceId: "p-0008", addressId });
    payFor(w, order);
    await w.get("payCallback", PAY).main(notice(order.no, order.amountFen));
    const locked = await failsWith(w.call("claimAdmin", { action: "remove", id: "p-0008" }, ADMIN), "FORCE_REQUIRED");
    assert.deepStrictEqual([/锁着订单/.test(locked.message), locked.had.orderId], [true, true]);
    assert.ok(w.sdk.__.doc("pieces", "p-0008"), "没 force 没删");
    // 多个原因一起列出来：确认收货后既有主人又锁着订单
    await w.call("shipOrder", { orderId: order._id, carrier: "顺丰", trackingNo: "SF1" }, ADMIN);
    await w.call("confirmReceipt", { orderId: order._id });
    const both = await failsWith(w.call("claimAdmin", { action: "remove", id: "p-0008" }, ADMIN), "FORCE_REQUIRED");
    assert.ok(/已入藏.*锁着订单/.test(both.message), "两个原因都写：" + both.message);
    const last = await w.call("claimAdmin", { action: "remove", id: "p-0008", force: true }, ADMIN);
    assert.deepStrictEqual([last.had, last.reasons], [{ owner: true, claimer: false, orderId: true, soldAt: false }, ["已入藏", "锁着订单"]]);
    assert.deepStrictEqual((await w.call("listPieces", {}, ADMIN)).pieces.map((p) => p.no), ["0003", "0005", "0006"], "只剩没删的三件");
  });

  await test("字段补齐：老数据补上 claimer / claimAt / soldAt，可重复跑", async () => {
    const w = world();
    // 种子自带这三个字段；删掉几件的，模拟部署前的老数据
    for (const id of ["p-0005", "p-0007"]) {
      const doc = w.sdk.__.doc("pieces", id);
      delete doc.claimer;
      delete doc.claimAt;
      delete doc.soldAt;
      w.sdk.__.create("pieces").set(id, doc);
    }
    const first = await w.call("claimAdmin", { action: "backfill" }, ADMIN);
    // 写了 5 件：补字段的 2 件（0005、0007 在售，不标已售），加上老形态线下已售被标成已售的 3 件（0001、0003、0006）
    assert.deepStrictEqual([first.total, first.filled, first.markedSold], [6, 5, 3]);
    const filled = w.sdk.__.doc("pieces", "p-0007");
    assert.deepStrictEqual([filled.claimer, filled.claimAt, filled.soldAt], ["", "", ""], "在售的只补字段，不标已售");
    const again = await w.call("claimAdmin", { action: "backfill" }, ADMIN);
    assert.deepStrictEqual([again.filled, again.markedSold], [0, 0], "重跑不再写");
    // 补齐以后条件更新匹配得到空值
    assert.strictEqual((await w.call("claimPiece", { pieceId: "p-0007" })).ok, true);
  });

  await test("backfill 把老形态的「线下已售」标成已售：详情能看、品类不再被藏空；再跑数据不变", async () => {
    const w = world();
    const doc = (id) => w.sdk.__.doc("pieces", id);
    // 种子 No.0001 / 0003 / 0006 是老形态的线下已售：没上架、没主人、没锁订单、soldAt 是空的
    await failsWith(w.call("getPiece", { id: "p-0001" }), "NOT_FOUND", "补之前按新状态表是隐藏，详情打不开");
    const first = await w.call("claimAdmin", { action: "backfill" }, ADMIN);
    assert.deepStrictEqual([first.total, first.filled, first.markedSold], [6, 3, 3], "只写这三件，都标成已售");
    assert.deepStrictEqual([doc("p-0001").soldAt, doc("p-0003").soldAt, doc("p-0006").soldAt], ["2026.09.28", "2026.10.05", "2026.10.18"], "soldAt 记入档日期");
    // 公开显示「已售出」；详情能看了，品类里也摆回来了，排在在售的后面
    assert.strictEqual((await w.call("getPiece", { id: "p-0001" })).piece.status, "sold");
    const { pieces: listed } = await w.call("getSeriesDetail", { id: "s-guibeizhu" });
    assert.deepStrictEqual(listed.map((p) => [p.no, p.status]), [["0007", "sale"], ["0008", "sale"], ["0001", "sold"]]);
    // 在售的不受影响
    assert.strictEqual((await w.call("getPiece", { id: "p-0007" })).piece.status, "sale");
    // 再跑一次：什么都不写，日期也没被改掉
    const again = await w.call("claimAdmin", { action: "backfill" }, ADMIN);
    assert.deepStrictEqual([again.filled, again.markedSold], [0, 0]);
    assert.strictEqual(doc("p-0001").soldAt, "2026.09.28");
    // 入档日期没有就用生产日期，再没有用今天
    const todayText = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ".");
    const base = doc("p-0006");
    w.sdk.__.create("pieces").set("p-old-a", { ...base, _id: "p-old-a", no: "0010", archivedAt: "", soldAt: "" });
    w.sdk.__.create("pieces").set("p-old-b", { ...base, _id: "p-old-b", no: "0011", archivedAt: "", madeOn: "", soldAt: "" });
    const extra = await w.call("claimAdmin", { action: "backfill" }, ADMIN);
    assert.deepStrictEqual([extra.filled, extra.markedSold, doc("p-old-a").soldAt, doc("p-old-b").soldAt], [2, 2, "2026.10.18", todayText]);
  });

  await test("statusOf：各云函数里的副本一致，五种状态都判得对", async () => {
    // 源码层面：所有函数里的 statusOf 是同一行
    const expected = 'const statusOf = (p) => (p.owner ? "claimed" : p.claimer ? "pendingClaim" : p.soldAt || p.orderId ? "sold" : p.onSale && p.priceFen > 0 ? "sale" : "hidden");';
    const dirs = fs.readdirSync(path.join(ROOT, "cloudfunctions")).filter((d) => fs.existsSync(path.join(ROOT, "cloudfunctions", d, "index.js")));
    const copies = [];
    dirs.forEach((d) => {
      const src = fs.readFileSync(path.join(ROOT, "cloudfunctions", d, "index.js"), "utf8");
      const m = src.match(/^const statusOf = .*$/m);
      if (m) copies.push([d, m[0]]);
    });
    assert.ok(copies.length >= 12, `应有十几份副本，实际 ${copies.length}`);
    copies.forEach(([d, line]) => assert.strictEqual(line, expected, `${d} 的 statusOf 和别的不一样`));
    // 行为层面：一件一种状态，各读接口给出的状态一致
    const w = world();
    await w.call("claimPiece", { pieceId: "p-0007" }); // → pendingClaim
    await w.call("claimAdmin", { action: "markSold", id: "p-0005" }, ADMIN); // → sold
    await w.call("claimPiece", { no: "0006", code: "6606" }); // → claimed
    const statusOfNo = {};
    const put = (p) => (statusOfNo[p.no] = statusOfNo[p.no] || new Set()).add(p.status);
    put((await w.call("getPiece", { id: "p-0007" })).piece);
    put((await w.call("getPiece", { id: "p-0005" })).piece);
    put((await w.call("getPiece", { id: "p-0006" })).piece);
    (await w.call("getSeriesDetail", { id: "s-guibeizhu" })).pieces.forEach(put);
    (await w.call("getSeriesDetail", { id: "s-chaze" })).pieces.forEach(put);
    (await w.call("getSeriesDetail", { id: "s-xiangcha" })).pieces.forEach(put);
    (await w.call("listPieces", {}, ADMIN)).pieces.forEach(put);
    (await w.call("getFavorites")).pieces.forEach(put);
    (await w.call("getGallery")).pieces.concat((await w.call("getGallery")).claiming).forEach(put);
    const expect = { "0005": "sold", "0006": "claimed", "0007": "pendingClaim", "0008": "sale" };
    Object.keys(expect).forEach((no) => assert.deepStrictEqual([...statusOfNo[no]], [expect[no]], `No. ${no} 各接口的状态应一致为 ${expect[no]}`));
    // 隐藏的：getPiece 按没找到，商家列表里是 hidden
    await failsWith(w.call("getPiece", { id: "p-0001" }), "NOT_FOUND");
    assert.strictEqual((await w.call("listPieces", {}, ADMIN)).pieces.find((p) => p.no === "0001").status, "hidden");
    assert.strictEqual((await w.call("listPieces", {}, ADMIN)).pieces.find((p) => p.no === "0003").status, "hidden");
  });

  // ---------- 商家权限 ----------
  await test("商家接口：买家调用一律被拒", async () => {
    const w = world();
    assert.strictEqual((await w.call("adminCheck")).isAdmin, false);
    assert.strictEqual((await w.call("adminCheck", {}, ADMIN)).isAdmin, true);
    for (const [name, data] of [["listPieces", {}], ["createPiece", {}], ["updatePiece", { id: "p-0007", patch: {} }], ["claimAdmin", { action: "confirm", id: "p-0007" }], ["claimAdmin", { action: "backfill" }], ["listOrders", {}], ["shipOrder", { orderId: "x" }], ["writeIntro", {}], ["catalog", { action: "list" }], ["catalog", { action: "removeSeries", id: "s-chaze" }], ["catalog", { action: "listBanners" }], ["catalog", { action: "removeBanner", id: "b-1" }]]) {
      await failsWith(w.call(name, data), "NO_AUTH");
    }
  });

  // ---------- 目录管理：系列、材质、器型 ----------
  await test("目录管理：买家调不到；系列的增改删和排序，材质的增改删，器型的增改删；被占用的不能删", async () => {
    const w = world();
    const first = await w.call("catalog", { action: "list" }, ADMIN);
    assert.deepStrictEqual(first.families.map((f) => [f.name, f.productCount]), [["红木×文玩", 3], ["红木×热植", 1]]);
    assert.deepStrictEqual(
      first.materials.map((m) => [m.name, m.code, m.pieceCount, m.customCount]),
      [["大红酸枝", "DHS", 3, 1], ["微凹黄檀", "WAH", 2, 1], ["交趾黄檀", "JZH", 1, 0]],
    );
    assert.deepStrictEqual(first.series.map((s) => [s.name, s.familyName]), [["龟背竹杯垫", "红木×热植"], ["茶则", "红木×文玩"], ["镇纸", "红木×文玩"], ["香插", "红木×文玩"]], "器型按 sort 排");
   const leaf = first.series[0];
    assert.deepStrictEqual([leaf.code, leaf.custom, leaf.customMaterials], ["BJ", true, ["大红酸枝", "微凹黄檀"]]);
    assert.strictEqual(leaf.pieceCount, 2, "件数不含隐藏的 No. 0001，和买家那头的 getSeries 一个口径");

    // 系列：重名不行，下面还有器型的不能删，能改名和排序
    await failsWith(w.call("catalog", { action: "saveFamily", name: "  " }, ADMIN), "INVALID");
    await failsWith(w.call("catalog", { action: "saveFamily", name: "红木×文玩" }, ADMIN), "INVALID");
    const added = await w.call("catalog", { action: "saveFamily", name: "红木×茶器" }, ADMIN);
    assert.strictEqual(added.families[2].productCount, 0, "新建的系列下还没有器型");
    const tea = added.id;
    await failsWith(w.call("catalog", { action: "removeFamily", id: "f-wenwan" }, ADMIN), "INVALID");
    const renamed = await w.call("catalog", { action: "saveFamily", id: tea, name: "红木×茶事" }, ADMIN);
    assert.deepStrictEqual(renamed.families.map((f) => f.name), ["红木×文玩", "红木×热植", "红木×茶事"]);
    const sorted = await w.call("catalog", { action: "sortFamilies", ids: [tea, "f-rezhi", "f-wenwan"] }, ADMIN);
    assert.deepStrictEqual(sorted.families.map((f) => f.name), ["红木×茶事", "红木×热植", "红木×文玩"]);
    await w.call("catalog", { action: "removeFamily", id: tea }, ADMIN);
    await failsWith(w.call("catalog", { action: "removeFamily", id: tea }, ADMIN), "NOT_FOUND");

    // 材质：名称和材质码都不能重复，材质码不分大小写、1 到 4 位；改名后作品上的材质名称跟着改
    await failsWith(w.call("catalog", { action: "saveMaterial", name: "绿檀" }, ADMIN), "INVALID");
    await failsWith(w.call("catalog", { action: "saveMaterial", name: "绿檀", code: "TOOLONG" }, ADMIN), "INVALID");
    await failsWith(w.call("catalog", { action: "saveMaterial", name: "大红酸枝", code: "LT" }, ADMIN), "INVALID");
    await failsWith(w.call("catalog", { action: "saveMaterial", name: "绿檀", code: "dhs" }, ADMIN), "INVALID");
    const green = await w.call("catalog", { action: "saveMaterial", name: "绿檀", code: "lt" }, ADMIN);
    assert.deepStrictEqual(green.materials.map((m) => [m.name, m.code, m.pieceCount]), [["大红酸枝", "DHS", 3], ["微凹黄檀", "WAH", 2], ["交趾黄檀", "JZH", 1], ["绿檀", "LT", 0]]);
    const greenId = green.id;
    await w.call("catalog", { action: "saveMaterial", id: "m-jzh", name: "交趾黄檀（老料）", code: "JZH" }, ADMIN);
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0003").material, "交趾黄檀（老料）", "作品上的材质名称同步了");
    await failsWith(w.call("catalog", { action: "removeMaterial", id: "m-jzh" }, ADMIN), "INVALID");
    // 有器型把它列为可定制的材质时也不能删
    await w.call("catalog", { action: "saveSeries", id: "s-chaze", name: "茶则", familyId: "f-wenwan", code: "CZ", custom: true, customMaterialIds: [greenId] }, ADMIN);
    assert.deepStrictEqual((await w.call("getSeriesDetail", { id: "s-chaze" })).series.customMaterials, ["绿檀"]);
    await failsWith(w.call("catalog", { action: "removeMaterial", id: greenId }, ADMIN), "INVALID");
    // 关掉「可以定制」再保存：页面可能还带着原来勾的材质，这里不能记下来
    const off = await w.call("catalog", { action: "saveSeries", id: "s-chaze", name: "茶则", familyId: "f-wenwan", code: "CZ", customMaterialIds: [greenId] }, ADMIN);
    assert.deepStrictEqual([off.series.custom, off.series.customMaterialIds, off.series.customMaterials], [false, [], []], "关掉可定制以后，勾过的材质不再跟着器型");
    assert.strictEqual((await w.call("catalog", { action: "list" }, ADMIN)).materials.find((m) => m._id === greenId).customCount, 0, "材质管理里不再把它算作可定制");
    await w.call("catalog", { action: "removeMaterial", id: greenId }, ADMIN);
    await failsWith(w.call("catalog", { action: "removeMaterial", id: greenId }, ADMIN), "NOT_FOUND");
    await failsWith(w.call("catalog", { action: "saveMaterial", id: "nope", name: "x", code: "X" }, ADMIN), "NOT_FOUND");

    // 器型：名称、系列、品类码都要对；可定制的材质只认材质库里有的；下面还有作品的不能删
    const base = { action: "saveSeries", name: "杯托", familyId: "f-wenwan", code: "bt", intro: "托住杯子，也托住一滴水", custom: true, customMaterialIds: ["m-wah", "nope"], listed: false };
    await failsWith(w.call("catalog", { ...base, name: " " }, ADMIN), "INVALID");
    await failsWith(w.call("catalog", { ...base, familyId: "nope" }, ADMIN), "INVALID");
    await failsWith(w.call("catalog", { ...base, code: "五个字的码" }, ADMIN), "INVALID");
    const made = await w.call("catalog", base, ADMIN);
    assert.deepStrictEqual(
      [made.series.name, made.series.code, made.series.listed, made.series.custom, made.series.customMaterials, made.series.familyName, made.series.sort],
      ["杯托", "BT", false, true, ["微凹黄檀"], "红木×文玩", 5],
    );
    // 买家那头：没显示的器型不出现；显示以后，系列里的器型数跟着变。系列的先后按刚才排的顺序
    const shop = await w.call("getSeries");
    assert.deepStrictEqual([shop.families.map((f) => [f.name, f.productCount]), shop.series.map((s) => s.name)], [[["红木×热植", 1], ["红木×文玩", 3]], ["龟背竹杯垫", "茶则", "镇纸", "香插"]]);
    await w.call("catalog", { ...base, id: made.id, listed: true }, ADMIN);
    const shown = await w.call("getSeries");
    assert.deepStrictEqual([shown.families.map((f) => f.productCount), shown.series[4].name, shown.series[4].customMaterials], [[1, 4], "杯托", ["微凹黄檀"]]);
    await failsWith(w.call("catalog", { action: "removeSeries", id: "s-chaze" }, ADMIN), "INVALID");
    await w.call("catalog", { action: "removeSeries", id: made.id }, ADMIN);
    await failsWith(w.call("catalog", { action: "removeSeries", id: made.id }, ADMIN), "NOT_FOUND");
    await failsWith(w.call("catalog", { action: "saveSeries", id: "nope", name: "x", code: "", familyId: "" }, ADMIN), "NOT_FOUND");
    await failsWith(w.call("catalog", { action: "nope" }, ADMIN), "UNKNOWN");
  });

  await test("目录管理：旧环境第一次打开工作台时补齐新结构（建集合、录材质、补品类码），重跑不重复", async () => {
    const w = world({ withSeed: false });
    // 加新字段之前的环境：没有系列和材质两个集合，器型没有系列和品类码，作品没有材质和溯源码
    const strip = (row, keys) => {
      const copy = clone(row);
      keys.forEach((k) => delete copy[k]);
      return copy;
    };
    readJsonl("series.json").forEach((s) => w.sdk.__.create("series").set(s._id, strip(s, ["familyId", "code", "custom", "customMaterialIds"])));
    readJsonl("pieces.json").forEach((p) => w.sdk.__.create("pieces").set(`p-${p.no}`, strip(p, ["materialId", "madeOn", "traceCode", "seqOfDay"])));
    // 这时买家那头照常能打开
    assert.deepStrictEqual((await w.call("getSeries")).families, []);

    const first = await w.call("catalog", { action: "list" }, ADMIN);
    assert.deepStrictEqual([w.sdk.__.tables.has("families"), w.sdk.__.tables.has("materials")], [true, true], "两个新集合建出来了");
    assert.deepStrictEqual(first.families, [], "系列要商家自己建");
    assert.deepStrictEqual(first.materials.map((m) => [m.name, m.code, m.pieceCount]), [["微凹黄檀", "M1", 2], ["交趾黄檀", "M2", 1], ["大红酸枝", "M3", 3]], "已有作品用到的材质按出现的顺序录进材质库");
    assert.deepStrictEqual(first.series.map((s) => [s.code, s.familyName]), [["P1", ""], ["P2", ""], ["P3", ""], ["P4", ""]], "没有品类码的器型补了占位码，还没归到系列里");
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0003").materialId, first.materials[1]._id, "旧作品的材质对上了材质库");

    // 重跑：已有的不动，不重复录
    const again = await w.call("catalog", { action: "list" }, ADMIN);
    assert.deepStrictEqual(again.materials.map((m) => m.code), ["M1", "M2", "M3"]);
    assert.deepStrictEqual(again.series.map((s) => s.code), ["P1", "P2", "P3", "P4"]);
    // 补齐以后就能按规则算溯源码了
    const trace = await w.call("catalog", { action: "trace", seriesId: "s-guibeizhu", materialId: first.materials[0]._id, madeOn: "2026.12.16" }, ADMIN);
    assert.deepStrictEqual([trace.code, trace.seq], ["P1-M1-261216-01", 1]);

    // 已经有占位码的器型，又来一个没码的：补出来的码不能和已有的撞上，这一轮里几个没码的之间也不能撞
    ["s-chaze", "s-xiangcha"].forEach((id) => delete w.sdk.__.doc("series", id).code);
    w.sdk.__.doc("series", "s-zhenzhi").code = "P2";
    const more = await w.call("catalog", { action: "list" }, ADMIN);
    assert.deepStrictEqual(more.series.map((s) => s.code), ["P1", "P3", "P2", "P4"], "避开了已经在用的 P1、P2");
    assert.strictEqual(new Set(more.series.map((s) => s.code)).size, 4, "几个器型的品类码没有重复");
  });

  await test("轮播图管理：列表按 sort 排并带跳转目标的名字；新建要传图、排到末尾；编辑换图时删旧图；排序、删除（连云存储里的图一起删）；首页只显示启用的", async () => {
    const w = world();
    // 种子里三张图的 linkId 是占位符，对不上任何器型或作品：名字是空的
    const first = await w.call("catalog", { action: "listBanners" }, ADMIN);
    assert.deepStrictEqual(first.banners.map((b) => [b._id, b.title, b.linkType, b.linkName]), [["b-1", "龟背竹杯垫", "series", ""], ["b-2", "双色 · No. 0007", "piece", ""], ["b-3", "茶则 · 一叶", "piece", ""]]);

    // 校验：图必填；跳转类型只认三种；要跳转就得选一个真的存在的目标
    const img = { image: "cloud://env-test/banners/1-1.jpg" };
    await failsWith(w.call("catalog", { action: "saveBanner", title: "没有图" }, ADMIN), "INVALID");
    await failsWith(w.call("catalog", { action: "saveBanner", ...img, linkType: "nope" }, ADMIN), "INVALID");
    await failsWith(w.call("catalog", { action: "saveBanner", ...img, linkType: "piece" }, ADMIN), "INVALID");
    await failsWith(w.call("catalog", { action: "saveBanner", ...img, linkType: "piece", linkId: "nope" }, ADMIN), "INVALID");
    // 器型的 id 不是作品的 id
    await failsWith(w.call("catalog", { action: "saveBanner", ...img, linkType: "series", linkId: "p-0007" }, ADMIN), "INVALID");

    // 新建：排到末尾；停用的首页不显示，启用以后才出现
    const { fileID } = await w.sdk.uploadFile({ cloudPath: "banners/1-1.jpg", fileContent: Buffer.alloc(10) });
    const made = await w.call("catalog", { action: "saveBanner", image: fileID, title: "流金新到", subtitle: "金纹沿着叶缘流了一圈", linkType: "piece", linkId: "p-0008", enabled: false }, ADMIN);
    const id = made.id;
    assert.deepStrictEqual(made.banners.map((b) => [b.title, b.sort]), [["龟背竹杯垫", 1], ["双色 · No. 0007", 2], ["茶则 · 一叶", 3], ["流金新到", 4]]);
    assert.deepStrictEqual([made.banners[3].linkName, made.banners[3].enabled], ["龟背竹杯垫 · 流金", false]);
    const doc = () => w.sdk.__.doc("banners", id);
    assert.deepStrictEqual([doc().image, doc().title, doc().subtitle, doc().linkType, doc().linkId, doc().enabled, typeof doc().createdAt], [fileID, "流金新到", "金纹沿着叶缘流了一圈", "piece", "p-0008", false, "number"]);
    assert.deepStrictEqual((await w.call("getHome")).banners.map((b) => b._id), ["b-1", "b-2", "b-3"]);
    await w.call("catalog", { action: "saveBanner", id, image: fileID, title: "流金新到", linkType: "piece", linkId: "p-0008", enabled: true }, ADMIN);
    assert.strictEqual((await w.call("getHome")).banners.length, 4, "启用以后首页才显示");
    assert.strictEqual(w.sdk.__.files.has("banners/1-1.jpg"), true, "图没换就不删云存储里的图");

    // 编辑：改成跳器型，标题超长截到 20 字；没传 enabled 保持原样；目标不存在会被拦下，原来的不动
    const renamed = await w.call("catalog", { action: "saveBanner", id, image: fileID, title: "一二三四五六七八九十一二三四五六七八九十廿一", linkType: "series", linkId: "s-guibeizhu" }, ADMIN);
    assert.deepStrictEqual([doc().title, doc().subtitle, doc().linkType, doc().linkId, doc().enabled], ["一二三四五六七八九十一二三四五六七八九十", "", "series", "s-guibeizhu", true]);
    assert.strictEqual(renamed.banners[3].linkName, "龟背竹杯垫");
    assert.strictEqual(w.sdk.__.files.has("banners/1-1.jpg"), true, "改标题、改跳转但图没换，旧图还在");
    await failsWith(w.call("catalog", { action: "saveBanner", id, image: fileID, linkType: "series", linkId: "nope" }, ADMIN), "INVALID");
    assert.strictEqual(doc().linkId, "s-guibeizhu");
    await failsWith(w.call("catalog", { action: "saveBanner", id: "nope", image: fileID }, ADMIN), "NOT_FOUND");

    // 换图：旧图从云存储里删掉，新图还在；改成不跳转时 linkId 清掉
    const { fileID: second } = await w.sdk.uploadFile({ cloudPath: "banners/2-2.jpg", fileContent: Buffer.alloc(10) });
    await w.call("catalog", { action: "saveBanner", id, image: second, title: "流金新到", linkType: "none", linkId: "s-guibeizhu" }, ADMIN);
    assert.deepStrictEqual([doc().image, doc().linkType, doc().linkId], [second, "none", ""]);
    assert.deepStrictEqual([w.sdk.__.files.has("banners/1-1.jpg"), w.sdk.__.files.has("banners/2-2.jpg")], [false, true], "换图以后旧图删了");

    // 排序：首页跟着这个顺序
    const sorted = await w.call("catalog", { action: "sortBanners", ids: [id, "b-2", "b-1", "b-3"] }, ADMIN);
    assert.deepStrictEqual(sorted.banners.map((b) => [b._id, b.sort]), [[id, 1], ["b-2", 2], ["b-1", 3], ["b-3", 4]]);
    assert.deepStrictEqual((await w.call("getHome")).banners.map((b) => b._id), [id, "b-2", "b-1", "b-3"]);

    // 删除：记录和云存储里的图一起没
    await failsWith(w.call("catalog", { action: "removeBanner", id: "nope" }, ADMIN), "NOT_FOUND");
    const removed = await w.call("catalog", { action: "removeBanner", id }, ADMIN);
    assert.deepStrictEqual(removed.banners.map((b) => b._id), ["b-2", "b-1", "b-3"]);
    assert.deepStrictEqual([doc(), w.sdk.__.files.has("banners/2-2.jpg")], [undefined, false], "记录删了，图也删了");
    assert.strictEqual((await w.call("getHome")).banners.length, 3);
    // 种子里的图不在云存储里（导入时只写了路径）：删记录不报错
    await w.call("catalog", { action: "removeBanner", id: "b-3" }, ADMIN);
    assert.strictEqual((await w.call("getHome")).banners.length, 2);
  });

  await test("溯源码：预览按「品类码-材质码-年月日-当天第几件」算；新建时没填就自动生成，手填的查格式和重复；编辑同理", async () => {
    const w = world();
    const preview = (data) => w.call("catalog", { action: "trace", ...data }, ADMIN);
    const day = "2026.12.16";
    assert.deepStrictEqual(await preview({ seriesId: "s-chaze", materialId: "m-wah", madeOn: day }), { ok: true, code: "CZ-WAH-261216-01", seq: 1 });
    assert.deepStrictEqual(await preview({ seriesId: "s-guibeizhu", materialId: "m-wah", madeOn: "2026.10.12" }), { ok: true, code: "BJ-WAH-261012-02", seq: 2 }, "那天已经有一件，接着数");
    assert.strictEqual((await preview({ seriesId: "s-chaze", materialId: "m-wah", madeOn: "2026.10.16", excludeId: "p-0005" })).seq, 1, "正在编辑的那件不算进当天的数");
    assert.strictEqual((await preview({ seriesId: "nope", materialId: "m-wah", madeOn: day })).code, "", "器型或材质对不上时生成不了");

    const base = { name: "茶则 · 素", seriesId: "s-chaze", highlight: "素面，刀痕清晰", images: ["cloud://env/pieces/x/01.jpg", "cloud://env/pieces/x/02.jpg"] };
    // 没填溯源码：自动生成，材质名称同步过来
    const { piece: one } = await w.call("createPiece", { ...base, materialId: "m-wah", madeOn: day }, ADMIN);
    assert.deepStrictEqual([one.traceCode, one.seqOfDay, one.material, one.materialId, one.madeOn], ["CZ-WAH-261216-01", 1, "微凹黄檀", "m-wah", day]);
    // 同一天再来一件，序号接着数，不分品类
    const { piece: two } = await w.call("createPiece", { ...base, seriesId: "s-guibeizhu", materialId: "m-dhs", madeOn: day, onSale: true, priceFen: 6800 }, ADMIN);
    assert.strictEqual(two.traceCode, "BJ-DHS-261216-02");
    assert.strictEqual((await w.call("getPiece", { id: two._id })).piece.traceCode, "BJ-DHS-261216-02", "买家看得到溯源码");
    // 手填的：按填的存下来，查格式和重复
    const custom = await w.call("createPiece", { ...base, materialId: "m-wah", madeOn: day, traceCode: "My-Tea-001" }, ADMIN);
    assert.deepStrictEqual([custom.piece.traceCode, custom.piece.seqOfDay], ["My-Tea-001", 1]);
    await failsWith(w.call("createPiece", { ...base, materialId: "m-wah", traceCode: "BJ-DHS-261216-02" }, ADMIN), "INVALID");
    await failsWith(w.call("createPiece", { ...base, materialId: "m-wah", traceCode: "有 空格" }, ADMIN), "INVALID");
    await failsWith(w.call("createPiece", { ...base, materialId: "m-wah", traceCode: "ab" }, ADMIN), "INVALID");
    // 日期和材质不对会被拦下
    await failsWith(w.call("createPiece", { ...base, materialId: "m-wah", madeOn: "2026-12-16" }, ADMIN), "INVALID");
    await failsWith(w.call("createPiece", { ...base, materialId: "nope" }, ADMIN), "INVALID");
    await failsWith(w.call("createPiece", { ...base }, ADMIN), "INVALID");
    // 旧版本的小程序只传材质名称：也存得下，只是没有溯源码
    const old = await w.call("createPiece", { ...base, material: "花梨木" }, ADMIN);
    assert.deepStrictEqual([old.piece.material, old.piece.materialId, old.piece.traceCode, old.piece.seqOfDay], ["花梨木", "", "", 0]);

    // 编辑：改材质、日期、溯源码
    const { piece: edited } = await w.call("updatePiece", { id: two._id, patch: { materialId: "m-jzh", madeOn: "2026.12.17", traceCode: "BJ-JZH-261217-01" } }, ADMIN);
    assert.deepStrictEqual([edited.material, edited.materialId, edited.madeOn, edited.traceCode, edited.seqOfDay], ["交趾黄檀", "m-jzh", "2026.12.17", "BJ-JZH-261217-01", 1]);
    await failsWith(w.call("updatePiece", { id: two._id, patch: { traceCode: "CZ-WAH-261216-01" } }, ADMIN), "INVALID");
    await w.call("updatePiece", { id: two._id, patch: { traceCode: "BJ-JZH-261217-01" } }, ADMIN); // 自己的溯源码不算重复
    await failsWith(w.call("updatePiece", { id: two._id, patch: { traceCode: "x" } }, ADMIN), "INVALID");
    await failsWith(w.call("updatePiece", { id: two._id, patch: { madeOn: "去年" } }, ADMIN), "INVALID");
    await failsWith(w.call("updatePiece", { id: two._id, patch: { materialId: "nope" } }, ADMIN), "INVALID");
    const { piece: cleared } = await w.call("updatePiece", { id: two._id, patch: { traceCode: "" } }, ADMIN);
    assert.deepStrictEqual([cleared.traceCode, cleared.seqOfDay], ["", 0], "溯源码可以清空");

    // 系列页的材质筛选数据：按材质各有多少件，隐藏的（微凹黄檀那件 No. 0001）不算
    const detail = await w.call("getSeriesDetail", { id: "s-guibeizhu" });
    assert.deepStrictEqual(detail.materials.map((m) => [m.name, m.count]), [["大红酸枝", 2], ["交趾黄檀", 1]]);
  });

  await test("作品管理：新建的编号接着现有的往后排，首页首位只有一件，已入藏的不能改成上架", async () => {
    const w = world();
    const base = { name: "茶则 · 素", seriesId: "s-chaze", material: "大红酸枝", highlight: "素面，刀痕清晰", images: ["cloud://env/pieces/x/01.jpg"] };
    await failsWith(w.call("createPiece", { ...base, seriesId: "nope" }, ADMIN), "INVALID");
    await failsWith(w.call("createPiece", { ...base, onSale: true, priceFen: 0 }, ADMIN), "INVALID");
    await failsWith(w.call("createPiece", { ...base, images: [] }, ADMIN), "INVALID");
    const { piece: created } = await w.call("createPiece", { ...base, featured: true }, ADMIN);
    assert.strictEqual(created.no, "0009");
    assert.deepStrictEqual([created.seriesName, created.status, /^[1-9]\d{3}$/.test(created.claimCode)], ["茶则", "hidden", true], "没上架的作品是隐藏");
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").featured, false, "首页首位让给了新建的这件");
    const listed = (await w.call("listPieces", {}, ADMIN)).pieces;
    assert.strictEqual(listed.length, 7);
    assert.ok(listed.every((p) => "claimCode" in p && p.seriesName), "商家接口带认领码和系列名");
    await failsWith(w.call("updatePiece", { id: created._id, patch: { onSale: true, priceFen: 0 } }, ADMIN), "INVALID");
    await failsWith(w.call("updatePiece", { id: created._id, patch: { images: [] } }, ADMIN), "INVALID");
    const { piece: updated } = await w.call("updatePiece", { id: created._id, patch: { priceFen: 9900, onSale: true, images: ["cloud://env/pieces/x/01.jpg", "cloud://env/pieces/x/02.jpg"] } }, ADMIN);
    assert.deepStrictEqual([updated.priceFen, updated.images.length, updated.status], [9900, 2, "sale"]);
    await w.call("claimPiece", { no: "0001", code: "1101" });
    const { piece: claimedEdit } = await w.call("updatePiece", { id: "p-0001", patch: { onSale: true, priceFen: 100 } }, ADMIN);
    assert.strictEqual(claimedEdit.onSale, false, "已入藏的作品不能改上架");
    await failsWith(w.call("updatePiece", { id: "nope", patch: { name: "x" } }, ADMIN), "NOT_FOUND");
  });

  // ---------- 订单 ----------
  await test("下单：要先有地址；不占作品；同一件的未付款订单不重复建；买家之间看不到彼此的订单", async () => {
    const w = world();
    await failsWith(w.call("createOrder", { pieceId: "p-0007", addressId: "nope" }), "INVALID");
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    await failsWith(w.call("createOrder", { pieceId: "p-0001", addressId }), "SOLD");
    await failsWith(w.call("createOrder", { pieceId: "nope", addressId }), "NOT_FOUND");
    const { order } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    assert.ok(/^WX\d{17}$/.test(order.no), `订单号格式：${order.no}`);
    assert.deepStrictEqual([order.state, order.amountFen, order.piece.no, order.address.name], ["unpaid", 16800, "0007", "林晚舟"]);
    assert.ok(!("user" in order), "订单里不带买家标识");
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").orderId, "", "下单不占作品");
    const again = await w.call("createOrder", { pieceId: "p-0007", addressId });
    assert.strictEqual(again.order._id, order._id, "同一件的未付款订单直接复用");
    const { orders } = await w.call("getOrders");
    assert.deepStrictEqual(orders.map((o) => o._id), [order._id]);
    assert.ok(orders.every((o) => !("user" in o)));
    as(w.sdk, "o-buyer2");
    const other = await w.call("createOrder", { pieceId: "p-0007", addressId: (await w.call("saveAddress", { address: ADDR })).id });
    assert.notStrictEqual(other.order._id, order._id, "另一个买家可以给同一件下单");
    await failsWith(w.call("getOrder", { orderId: order._id }), "NOT_FOUND");
    await failsWith(w.call("cancelOrder", { orderId: order._id }), "STATE");
    assert.deepStrictEqual((await w.call("getOrders")).orders.map((o) => o._id), [other.order._id]);
    as(w.sdk, "o-buyer");
    const cancelled = await w.call("cancelOrder", { orderId: order._id });
    assert.strictEqual(cancelled.order.state, "cancelled");
    await failsWith(w.call("cancelOrder", { orderId: order._id }), "STATE");
    const detail = await w.call("getOrder", { orderId: order._id });
    assert.deepStrictEqual([detail.order.state, detail.logistics], ["cancelled", null]);
  });

  await test("超时：过期未付款的订单被关掉；发货满 10 天自动确认收货并入藏。买家和商家的订单列表都会处理", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order: expired } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    offset = 5 * 60 * 1000;
    const { order: live } = await w.call("createOrder", { pieceId: "p-0008", addressId });
    offset = 16 * 60 * 1000;
    assert.strictEqual((await w.call("listOrders", {}, ADMIN)).orders.find((o) => o._id === expired._id).state, "cancelled", "商家打开订单列表时关掉过期订单");
    assert.strictEqual(w.sdk.__.doc("orders", live._id).state, "unpaid");
    payFor(w, live);
    await w.get("payCallback", PAY).main(notice(live.no, live.amountFen));
    await w.call("shipOrder", { orderId: live._id, carrier: "顺丰", trackingNo: "SF123" }, ADMIN);
    offset += 11 * DAY;
    assert.strictEqual((await w.call("listOrders", {}, ADMIN)).orders.find((o) => o._id === live._id).state, "done", "发货满 10 天，商家的订单列表把订单改成完成");
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0008").owner, "o-buyer", "订单完成后作品入藏");
    assert.deepStrictEqual((await w.call("getGallery")).pieces.map((p) => p.no), ["0008"]);
    offset = 0;
  });

  // ---------- 支付 ----------
  await test("发起支付：商户号没填时直接说支付没开通，订单不动", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    await failsWith(w.call("payOrder", { orderId: order._id }), "PAY_OFF");
    assert.strictEqual(w.sdk.__.doc("orders", order._id).state, "unpaid");
  });

  await test("发起支付：向微信统一下单，订单和作品都先不动；关掉的、过期的、作品已售的订单会被拦下", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    as(w.sdk, "o-buyer2");
    await failsWith(w.call("payOrder", { orderId: order._id }, PAY), "NOT_FOUND");
    as(w.sdk, "o-buyer");
    const { payment } = await w.call("payOrder", { orderId: order._id }, PAY);
    assert.ok(payment && payment.package, "返回拉起微信支付要用的参数");
    assert.deepStrictEqual(w.sdk.__.wepay.unified.map((u) => [u.outTradeNo, u.totalFee, u.subMchId, u.functionName, u.tradeType]), [[order.no, 16800, "1900000001", "payCallback", "JSAPI"]]);
    assert.strictEqual(w.sdk.__.doc("orders", order._id).state, "unpaid", "发起支付不改订单，付款成功以回调为准");
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").orderId, "");
    await w.call("cancelOrder", { orderId: order._id });
    await failsWith(w.call("payOrder", { orderId: order._id }, PAY), "CLOSED");
    const late = (await w.call("createOrder", { pieceId: "p-0005", addressId })).order;
    offset = 16 * 60 * 1000;
    await failsWith(w.call("payOrder", { orderId: late._id }, PAY), "EXPIRED");
    assert.strictEqual(w.sdk.__.doc("orders", late._id).state, "cancelled");
    offset = 0;
    const gone = (await w.call("createOrder", { pieceId: "p-0008", addressId })).order;
    w.sdk.__.doc("pieces", "p-0008").owner = "o-someone";
    await failsWith(w.call("payOrder", { orderId: gone._id }, PAY), "SOLD");
    assert.strictEqual(w.sdk.__.doc("orders", gone._id).state, "cancelled");
  });

  await test("支付回调：通知里说付了、微信那边没付，订单不会变成已付款", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    const callback = w.get("payCallback", PAY);
    // 驼峰和下划线两种写法都试，金额填得和订单一模一样
    for (const event of [notice(order.no, order.amountFen), snakeNotice(order.no, order.amountFen)]) {
      assert.strictEqual((await callback.main(event)).errcode, -1, "没有真的付款时回非 0");
    }
    assert.strictEqual(w.sdk.__.doc("orders", order._id).state, "unpaid");
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").orderId, "");
    assert.ok(logs.some((l) => l.includes("没有确认这笔付款")), "日志里记下原因：" + logs.join(" | "));
    assert.deepStrictEqual(w.sdk.__.wepay.queries.map((q) => [q.outTradeNo, q.subMchId]), [[order.no, "1900000001"], [order.no, "1900000001"]], "拿订单号和自己的商户号去查单");
  });

  await test("支付回调：这个函数的商户号没填时，微信说付了也不入账", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    payFor(w, order);
    assert.strictEqual((await w.get("payCallback").main(notice(order.no, order.amountFen))).errcode, -1);
    assert.strictEqual(w.sdk.__.doc("orders", order._id).state, "unpaid");
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").orderId, "");
  });

  await test("支付回调：微信确认已付款才入账，锁上作品；同一条通知重复来也不重复处理", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    payFor(w, order);
    const callback = w.get("payCallback", PAY);
    assert.strictEqual((await callback.main(notice(order.no, order.amountFen))).errcode, 0);
    const paid = w.sdk.__.doc("orders", order._id);
    assert.deepStrictEqual([paid.state, paid.transactionId, paid.refundDue], ["toShip", "420000REAL", undefined]);
    assert.ok(paid.paidAt > 0);
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").orderId, order._id, "作品锁到这笔订单上");
    assert.strictEqual((await w.call("getPiece", { id: "p-0007" })).piece.status, "sold");
    assert.deepStrictEqual((await w.call("getHome")).pieces.map((p) => p.no), ["0005", "0008"], "卖掉的不再出现在首页");
    await failsWith(w.call("claimPiece", { no: "0007", code: "7707" }), "SOLD");
    assert.strictEqual((await callback.main(notice(order.no, order.amountFen))).errcode, 0);
    assert.strictEqual(w.sdk.__.doc("orders", order._id).paidAt, paid.paidAt, "重复的通知不改动订单");
    assert.strictEqual((await callback.main({ returnCode: "SUCCESS", resultCode: "FAIL" })).errcode, 0);
    assert.strictEqual((await callback.main(notice("WX0", 1))).errcode, 0, "找不到订单号也不报错");
    assert.deepStrictEqual(w.sdk.__.wepay.queries.length, 1, "已经处理过的订单不再去查单");
  });

  await test("支付回调：两个人付了同一件，只有一个成交，另一个关单等退款", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const a = (await w.call("createOrder", { pieceId: "p-0007", addressId })).order;
    as(w.sdk, "o-buyer2");
    const b = (await w.call("createOrder", { pieceId: "p-0007", addressId: (await w.call("saveAddress", { address: ADDR })).id })).order;
    payFor(w, a);
    payFor(w, b);
    const callback = w.get("payCallback", PAY);
    await Promise.all([callback.main(notice(a.no, a.amountFen)), callback.main(notice(b.no, b.amountFen))]);
    const [ra, rb] = [a, b].map((o) => w.sdk.__.doc("orders", o._id));
    assert.deepStrictEqual([ra.state, rb.state].sort(), ["closed", "toShip"]);
    const winner = ra.state === "toShip" ? a : b;
    const loser = ra.state === "toShip" ? b : a;
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").orderId, winner._id);
    const lost = w.sdk.__.doc("orders", loser._id);
    assert.deepStrictEqual([lost.refundDue, lost.closedAt > 0], [true, true]);
    assert.strictEqual((await callback.main(notice(loser.no, loser.amountFen))).errcode, 0);
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").orderId, winner._id, "没抢到的那一单再通知也抢不走作品");
  });

  await test("支付回调：上一次通知已经锁了作品、还没改订单就出错，重发的通知会把订单改成待发货", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    payFor(w, order);
    w.sdk.__.doc("pieces", "p-0007").orderId = order._id;
    assert.strictEqual((await w.get("payCallback", PAY).main(notice(order.no, order.amountFen))).errcode, 0);
    assert.strictEqual(w.sdk.__.doc("orders", order._id).state, "toShip");
  });

  await test("支付回调：作品已经被别人认领、或者卖给了别人，这笔关单等退款", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const callback = w.get("payCallback", PAY);
    // 被认领：下单之后没付款，这件被线下买走并认领了
    const claimed = (await w.call("createOrder", { pieceId: "p-0007", addressId })).order;
    payFor(w, claimed);
    as(w.sdk, "o-buyer2");
    await w.call("claimPiece", { no: "0007", code: "7707" });
    assert.strictEqual((await callback.main(notice(claimed.no, claimed.amountFen))).errcode, 0);
    const one = w.sdk.__.doc("orders", claimed._id);
    assert.deepStrictEqual([one.state, one.refundDue], ["closed", true]);
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").owner, "o-buyer2", "不动已经认领的主人");
    // 卖给了别人：两个人先后付了同一件，后到的关单
    const first = (await w.call("createOrder", { pieceId: "p-0008", addressId: (await w.call("saveAddress", { address: ADDR })).id })).order;
    as(w.sdk, "o-buyer");
    const second = (await w.call("createOrder", { pieceId: "p-0008", addressId })).order;
    payFor(w, first);
    payFor(w, second);
    await callback.main(notice(first.no, first.amountFen));
    await callback.main(notice(second.no, second.amountFen));
    assert.strictEqual(w.sdk.__.doc("orders", first._id).state, "toShip");
    assert.deepStrictEqual([w.sdk.__.doc("orders", second._id).state, w.sdk.__.doc("orders", second._id).refundDue], ["closed", true]);
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0008").orderId, first._id, "作品留在先成交的那一单上");
  });

  await test("支付回调：微信查到的金额和订单对不上，关单等退款；查不到金额不误判", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    payFor(w, order, 100);
    const callback = w.get("payCallback", PAY);
    assert.strictEqual((await callback.main(notice(order.no, order.amountFen))).errcode, 0);
    assert.deepStrictEqual([w.sdk.__.doc("orders", order._id).state, w.sdk.__.doc("orders", order._id).refundDue], ["closed", true]);
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").orderId, "", "钱不对，不锁作品");
    const next = (await w.call("createOrder", { pieceId: "p-0008", addressId })).order;
    payFor(w, next);
    w.sdk.__.wepay.amountField = "";
    assert.strictEqual((await callback.main(notice(next.no, next.amountFen))).errcode, 0);
    assert.strictEqual(w.sdk.__.doc("orders", next._id).state, "toShip", "查单确认已付款、只是没带金额：按已付款处理");
  });

  await test("支付回调：查单本身出错时不动订单，回非 0 让微信再通知", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    payFor(w, order);
    w.sdk.__.wepay.down = true;
    assert.strictEqual((await w.get("payCallback", PAY).main(notice(order.no, order.amountFen))).errcode, -1);
    assert.strictEqual(w.sdk.__.doc("orders", order._id).state, "unpaid");
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").orderId, "");
    w.sdk.__.wepay.down = false;
    assert.strictEqual((await w.get("payCallback", PAY).main(notice(order.no, order.amountFen))).errcode, 0);
    assert.strictEqual(w.sdk.__.doc("orders", order._id).state, "toShip", "微信再通知一次就能入账");
  });

  await test("付款之后：商家发货，买家确认收货，作品入藏；已付款的订单不能再取消", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    payFor(w, order);
    await w.get("payCallback", PAY).main(notice(order.no, order.amountFen));
    await failsWith(w.call("cancelOrder", { orderId: order._id }), "STATE");
    await failsWith(w.call("confirmReceipt", { orderId: order._id }), "STATE");
    await failsWith(w.call("shipOrder", { orderId: order._id, carrier: "顺丰", trackingNo: "SF1" }), "NO_AUTH");
    await failsWith(w.call("shipOrder", { orderId: order._id, carrier: "", trackingNo: "SF1" }, ADMIN), "INVALID");
    const { order: shipped } = await w.call("shipOrder", { orderId: order._id, carrier: "顺丰", trackingNo: "SF1" }, ADMIN);
    assert.deepStrictEqual([shipped.state, shipped.ship.carrier, shipped.ship.no, "user" in shipped], ["shipped", "顺丰", "SF1", false]);
    const all = (await w.call("listOrders", {}, ADMIN)).orders;
    assert.deepStrictEqual(all.map((o) => o.state), ["shipped"]);
    assert.ok(all.every((o) => !("user" in o)), "商家的订单列表不带买家标识");
    assert.strictEqual((await w.call("getPiece", { id: "p-0007" })).piece.status, "sold", "发货后还没入藏");
    const { order: done } = await w.call("confirmReceipt", { orderId: order._id });
    assert.deepStrictEqual([done.state, done.doneAt > 0], ["done", true]);
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").owner, "o-buyer");
    assert.strictEqual((await w.call("getPiece", { id: "p-0007" })).piece.status, "claimed");
    assert.deepStrictEqual((await w.call("getGallery")).pieces.map((p) => p.no), ["0007"]);
    as(w.sdk, "o-buyer2");
    assert.deepStrictEqual((await w.call("getGallery")).pieces, []);
    await failsWith(w.call("confirmReceipt", { orderId: order._id }), "NOT_FOUND");
    as(w.sdk, "o-buyer");
    await failsWith(w.call("confirmReceipt", { orderId: order._id }), "STATE");
  });

  await test("订单详情：买家只能看自己的；主理人能看任何订单，返回里不带买家标识；主理人打开发货满 10 天的订单也会自动确认收货，作品入藏给买家", async () => {
    const w = world();
    const { id: addressId } = await w.call("saveAddress", { address: ADDR });
    const { order } = await w.call("createOrder", { pieceId: "p-0007", addressId });
    const mine = await w.call("getOrder", { orderId: order._id });
    assert.deepStrictEqual([mine.order._id, mine.order.state, "user" in mine.order, mine.logistics], [order._id, "unpaid", false, null]);
    // 别的买家看不了
    as(w.sdk, "o-buyer2");
    await failsWith(w.call("getOrder", { orderId: order._id }), "NOT_FOUND");
    as(w.sdk, "o-buyer");
    // 主理人能看任何订单
    const seen = await w.call("getOrder", { orderId: order._id }, ADMIN);
    assert.deepStrictEqual([seen.order._id, seen.order.state, seen.order.address.name, "user" in seen.order], [order._id, "unpaid", "林晚舟", false]);
    await failsWith(w.call("getOrder", { orderId: "nope" }, ADMIN), "NOT_FOUND");
    // 主理人打开发货满 10 天的订单：和买家打开一样自动确认收货，作品归到买家名下（不是主理人）
    payFor(w, order);
    await w.get("payCallback", PAY).main(notice(order.no, order.amountFen));
    await w.call("shipOrder", { orderId: order._id, carrier: "顺丰", trackingNo: "SF1" }, ADMIN);
    offset = 11 * DAY;
    const done = await w.call("getOrder", { orderId: order._id }, ADMIN);
    offset = 0;
    assert.deepStrictEqual([done.order.state, done.order.doneAt > 0], ["done", true]);
    assert.strictEqual(w.sdk.__.doc("pieces", "p-0007").owner, "o-buyer", "入藏给买家");
    assert.deepStrictEqual((await w.call("getGallery")).pieces.map((p) => p.no), ["0007"]);
  });

  // ---------- AI 写简介 ----------
  // 假的豆包接口：顶替 https.request，记下请求的内容，按 ark 的设置回话。
  // ark.status 不是 200 时回一个错误对象；ark.raw 直接指定回的原文；ark.hang 为真时不回话，等函数自己超时
  const https = require("https");
  const { EventEmitter } = require("events");
  const realRequest = https.request;
  const savedEnv = { ARK_API_KEY: process.env.ARK_API_KEY, ARK_MODEL: process.env.ARK_MODEL };
  const ark = { requests: [], reply: null, status: 200, hang: false, raw: null };
  const installFakeArk = () => {
    https.request = (options, onRes) => {
      let payload = "";
      const req = new EventEmitter();
      req.write = (chunk) => {
        payload += chunk;
      };
      req.end = () => {
        ark.requests.push({ path: options.path, auth: options.headers.Authorization, body: JSON.parse(payload) });
        if (ark.hang) return;
        const res = new EventEmitter();
        res.statusCode = ark.status;
        onRes(res);
        res.emit("data", Buffer.from(ark.raw != null ? ark.raw : JSON.stringify(ark.status === 200 ? ark.reply : { error: { code: "ServerOverloaded", message: "busy" } })));
        res.emit("end");
      };
      // 真实的 request 是过一会儿才报超时的，这里也不能当场报：函数还没来得及挂上出错的处理
      req.setTimeout = (ms, cb) => {
        if (ark.hang) setTimeout(cb, 5);
      };
      req.destroy = (err) => req.emit("error", err);
      return req;
    };
  };
  // 函数在加载时读环境变量，所以要先设好再建环境
  const aiWorld = (configured = true) => {
    if (configured) {
      process.env.ARK_API_KEY = "test-key";
      process.env.ARK_MODEL = "test-vision";
    } else {
      delete process.env.ARK_API_KEY;
      delete process.env.ARK_MODEL;
    }
    return world();
  };
  const jpegOf = (mark) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]), Buffer.from(mark)]);
  const pngOf = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]), Buffer.from("png!")]);
  const oneImage = { images: ["cloud://env-test/pieces/p-0007/01.jpg"], name: "茶则" };

  await test("AI 写简介：买家调不了；没配密钥、没传图、取不到图时说清楚原因，不去问模型", async () => {
    installFakeArk();
    ark.requests.length = 0;
    const off = aiWorld(false);
    await failsWith(off.call("writeIntro", oneImage), "NO_AUTH");
    await failsWith(off.call("writeIntro", oneImage, ADMIN), "AI_OFF");
    assert.strictEqual(ark.requests.length, 0, "没配置时不发请求");

    const w = aiWorld(true);
    await failsWith(w.call("writeIntro", {}, ADMIN), "INVALID");
    await failsWith(w.call("writeIntro", { images: ["https://example.com/a.jpg", "wxfile://tmp/a.jpg"] }, ADMIN), "INVALID");
    await failsWith(w.call("writeIntro", oneImage, ADMIN), "AI_IMAGE");
    w.sdk.__.putFile("cloud://env-test/pieces/p-0007/02.jpg", Buffer.alloc(6 * 1024 * 1024 + 1));
    await failsWith(w.call("writeIntro", { images: ["cloud://env-test/pieces/p-0007/02.jpg"] }, ADMIN), "AI_IMAGE");
    assert.strictEqual(ark.requests.length, 0, "图有问题时不发请求");
  });

  await test("AI 写简介：把前 3 张图和已经填的信息发给豆包，拿回清理过的亮点和物语", async () => {
    installFakeArk();
    ark.requests.length = 0;
    ark.hang = false;
    ark.status = 200;
    ark.raw = null;
    ark.reply = {
      choices: [
        {
          message: {
            content: "好的，这是草稿：\n```json\n" + JSON.stringify({ highlight: '  "红金双色，分界像山水一样自然。"', story: "整块大料开出……。\n\n第二段。" + "字".repeat(400) }) + "\n```",
          },
        },
      ],
    };
    const w = aiWorld(true);
    const fileID = (n) => `cloud://env-test/pieces/p-0007/0${n}.jpg`;
    w.sdk.__.putFile(fileID(1), jpegOf("one"));
    w.sdk.__.putFile(fileID(2), pngOf());
    w.sdk.__.putFile(fileID(3), jpegOf("three"));
    w.sdk.__.putFile(fileID(4), jpegOf("four"));

    const res = await w.call("writeIntro", { images: [fileID(1), fileID(2), fileID(3), fileID(4)], name: " 龟背竹杯垫 · 双色 ", material: "大红酸枝", craft: "", seriesName: "龟背竹杯垫", junk: "x" }, ADMIN);
    assert.deepStrictEqual(Object.keys(res).sort(), ["highlight", "ok", "story"]);
    assert.deepStrictEqual([res.highlight, Array.from(res.highlight).length <= 40], ['红金双色，分界像山水一样自然。', true], "去掉了前后的空格和引号");
    assert.strictEqual(Array.from(res.story).length, 300, "物语超过 300 字就截到 300 字");
    assert.ok(res.story.startsWith("整块大料开出……。 第二段。"), "换行并成空格");

    assert.strictEqual(ark.requests.length, 1);
    const req = ark.requests[0];
    assert.deepStrictEqual(
      [req.path, req.auth, req.body.model, req.body.messages[0].role, req.body.messages[1].role],
      ["/api/v3/chat/completions", "Bearer test-key", "test-vision", "system", "user"],
    );
    assert.ok(req.body.messages[0].content.includes("不要编"), "给模型定了规矩：不编造");
    const parts = req.body.messages[1].content;
    assert.strictEqual(parts.length, 4, "3 张图加一段文字，第 4 张不带");
    assert.deepStrictEqual(
      parts.slice(0, 3).map((p) => p.type),
      ["image_url", "image_url", "image_url"],
    );
    assert.ok(parts[0].image_url.url.startsWith("data:image/jpeg;base64,/9j/"), "JPEG 按文件头认出来");
    assert.ok(parts[1].image_url.url.startsWith("data:image/png;base64,iVBORw0KGgo"), "PNG 按文件头认出来");
    assert.ok(Buffer.from(parts[2].image_url.url.split(",")[1], "base64").toString().endsWith("three"), "图的内容原样带过去");
    assert.strictEqual(parts[3].type, "text");
    const prompt = parts[3].text;
    assert.ok(prompt.includes("名称：龟背竹杯垫 · 双色") && prompt.includes("材质：大红酸枝") && prompt.includes("系列：龟背竹杯垫"), "带上商家填了的信息，前后的空格去掉了");
    assert.ok(prompt.includes("第一张是作品的正面，第二张是反面"), "告诉模型图片的正反面顺序");
    assert.ok(!prompt.includes("工艺"), "没填的不提");
    assert.ok(!("junk" in req.body), "调用时多带的字段不会转给模型");
  });

  await test("AI 写简介：模型超时、报错、写的内容读不懂时给看得懂的提示；只写一段时另一栏不空着", async () => {
    installFakeArk();
    ark.requests.length = 0;
    const w = aiWorld(true);
    w.sdk.__.putFile(oneImage.images[0], jpegOf("one"));

    ark.hang = true;
    await failsWith(w.call("writeIntro", oneImage, ADMIN), "AI_TIMEOUT");
    ark.hang = false;
    ark.status = 429;
    ark.raw = null;
    await failsWith(w.call("writeIntro", oneImage, ADMIN), "AI_ERROR");
    ark.status = 200;
    ark.raw = "<html>not json</html>";
    await failsWith(w.call("writeIntro", oneImage, ADMIN), "AI_ERROR");
    ark.raw = JSON.stringify({ error: { code: "AuthenticationError", message: "bad key" } });
    await failsWith(w.call("writeIntro", oneImage, ADMIN), "AI_ERROR");
    ark.raw = JSON.stringify({ choices: [{ message: { content: "抱歉，我看不清这张图。" } }] });
    await failsWith(w.call("writeIntro", oneImage, ADMIN), "AI_SHAPE");
    assert.ok(logs.some((l) => l.includes("AuthenticationError")), "真实原因写进日志，方便排查");

    // 回复的 content 是分段数组的写法；只写了亮点时，物语先用这一句
    ark.raw = null;
    ark.reply = { choices: [{ message: { content: [{ type: "text", text: '{"highlight":"一叶成型，壁上留刀痕"}' }] } }] };
    assert.deepStrictEqual(await w.call("writeIntro", oneImage, ADMIN), { ok: true, highlight: "一叶成型，壁上留刀痕", story: "一叶成型，壁上留刀痕" });
    // 只写了物语时，亮点取第一句
    ark.reply = { choices: [{ message: { content: '{"story":"整木开出。杯沿留了一道细边。"}' } }] };
    const onlyStory = await w.call("writeIntro", oneImage, ADMIN);
    assert.deepStrictEqual([onlyStory.highlight, onlyStory.story], ["整木开出", "整木开出。杯沿留了一道细边。"]);
  });

  https.request = realRequest;
  Object.keys(savedEnv).forEach((k) => {
    if (savedEnv[k] == null) delete process.env[k];
    else process.env[k] = savedEnv[k];
  });

  console.error = realError;
  Date.now = realNow;
  console.log(`\n${passed} 组通过`);
})();
