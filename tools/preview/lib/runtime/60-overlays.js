/* ════════════════════════════════════════════════════════════════════════════
 * runtime/60-overlays.js — toast / loading / modal / action sheet / region picker
 *
 * All overlays are plain DOM inside the phone frame, above the pages, and are
 * never part of the page's virtual DOM.
 * ════════════════════════════════════════════════════════════════════════════ */

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = String(text);
  return node;
}

function removeLayer(node) {
  if (node && node.parentNode) node.parentNode.removeChild(node);
}

function addLayer(cls) {
  const node = el("div", "wx-layer " + cls);
  overlayHost.appendChild(node);
  return node;
}

// ───────────────────────────── toast / loading (they share one slot, like WeChat) ─────────────────────────────

let toastLayer = null;
let toastTimer = 0;

function hideToast() {
  clearTimeout(toastTimer);
  toastTimer = 0;
  removeLayer(toastLayer);
  toastLayer = null;
}

function showToast(o) {
  hideToast();
  const icon = o.icon === "success" || o.icon === "error" || o.icon === "loading" ? o.icon : "none";
  const layer = addLayer("wx-toast-layer" + (o.mask ? " wx-mask" : ""));
  const box = el("div", "wx-toast wx-toast--" + icon);
  if (icon !== "none") box.appendChild(el("div", "wx-toast-icon"));
  box.appendChild(el("div", "wx-toast-text", o.title == null ? "" : o.title));
  layer.appendChild(box);
  toastLayer = layer;
  const duration = o.duration === undefined ? 1500 : Number(o.duration);
  if (duration > 0) toastTimer = setTimeout(hideToast, duration);
}

function showLoading(o) {
  showToast(Object.assign({}, o, { icon: "loading", duration: 0 }));
}

// ───────────────────────────── modal ─────────────────────────────

function showModal(o) {
  const layer = addLayer("wx-modal-layer");
  let done = false;
  const finish = (res, err) => {
    if (done) return;
    done = true;
    removeLayer(layer);
    notify(o, res, err);
  };
  const mask = el("div", "wx-modal-mask");
  mask.addEventListener("click", () => finish({ confirm: false, cancel: true }));
  const dialog = el("div", "wx-modal");
  dialog.setAttribute("role", "dialog");
  if (o.title) dialog.appendChild(el("div", "wx-modal-title", o.title));
  const content = el("div", "wx-modal-content", o.content || "");
  content.style.whiteSpace = "pre-line"; // WeChat shows "\n" in modal content as a line break
  dialog.appendChild(content);
  const actions = el("div", "wx-modal-actions");
  if (o.showCancel !== false) {
    const cancel = el("div", "wx-modal-btn", o.cancelText || "取消");
    cancel.style.color = o.cancelColor || "#000";
    cancel.addEventListener("click", () => finish({ confirm: false, cancel: true }));
    actions.appendChild(cancel);
  }
  const confirm = el("div", "wx-modal-btn wx-modal-btn-confirm", o.confirmText || "确定");
  confirm.style.color = o.confirmColor || "#576B95";
  confirm.addEventListener("click", () => finish({ confirm: true, cancel: false }));
  actions.appendChild(confirm);
  dialog.appendChild(actions);
  layer.appendChild(mask);
  layer.appendChild(dialog);
}

// ───────────────────────────── action sheet ─────────────────────────────

function showActionSheet(o) {
  const layer = addLayer("wx-sheet-layer");
  let done = false;
  const finish = (res, err) => {
    if (done) return;
    done = true;
    removeLayer(layer);
    notify(o, res, err);
  };
  const mask = el("div", "wx-modal-mask");
  mask.addEventListener("click", () => finish(null, failWith("showActionSheet:fail cancel")));
  const sheet = el("div", "wx-action-sheet");
  (o.itemList || []).slice(0, 6).forEach((text, index) => {
    const item = el("div", "wx-action-sheet-item", text);
    item.style.color = o.itemColor || "#000";
    item.addEventListener("click", () => finish({ tapIndex: index }));
    sheet.appendChild(item);
  });
  const cancel = el("div", "wx-action-sheet-cancel", o.cancelText || "取消");
  cancel.addEventListener("click", () => finish(null, failWith("showActionSheet:fail cancel")));
  layer.appendChild(mask);
  layer.appendChild(sheet);
  layer.appendChild(cancel);
}

// ───────────────────────────── <picker mode="region"> ─────────────────────────────

const REGION_DEFAULTS = ["浙江省", "杭州市", "西湖区"];
/** district/city/province name -> [adcode, postcode] for the regions a demo is likely to use. */
const REGION_CODES = {
  北京市: ["110000", "100000"], 朝阳区: ["110105", "100020"], 海淀区: ["110108", "100080"], 东城区: ["110101", "100010"], 西城区: ["110102", "100032"], 丰台区: ["110106", "100071"], 昌平区: ["110114", "102200"],
  上海市: ["310000", "200000"], 黄浦区: ["310101", "200003"], 徐汇区: ["310104", "200030"], 静安区: ["310106", "200040"], 浦东新区: ["310115", "200135"], 长宁区: ["310105", "200050"], 杨浦区: ["310110", "200082"], 普陀区: ["310107", "200333"], 虹口区: ["310109", "200080"], 闵行区: ["310112", "201100"], 宝山区: ["310113", "201900"], 嘉定区: ["310114", "201800"], 松江区: ["310117", "201600"], 青浦区: ["310118", "201700"], 奉贤区: ["310120", "201400"], 金山区: ["310116", "201500"],
  浙江省: ["330000", "310000"], 杭州市: ["330100", "310000"], 西湖区: ["330106", "310013"], 上城区: ["330102", "310002"], 拱墅区: ["330105", "310011"], 滨江区: ["330108", "310051"], 萧山区: ["330109", "311200"], 余杭区: ["330110", "311100"], 临平区: ["330113", "311100"], 钱塘区: ["330114", "311100"], 富阳区: ["330111", "311400"], 临安区: ["330112", "311300"],
  宁波市: ["330200", "315000"], 鄞州区: ["330212", "315100"], 海曙区: ["330203", "315000"], 江北区: ["330205", "315020"],
  江苏省: ["320000", "210000"], 南京市: ["320100", "210000"], 玄武区: ["320102", "210000"], 鼓楼区: ["320106", "210009"], 秦淮区: ["320104", "210001"], 建邺区: ["320105", "210019"], 苏州市: ["320500", "215000"], 姑苏区: ["320508", "215000"], 无锡市: ["320200", "214000"], 常州市: ["320400", "213000"], 南通市: ["320600", "226000"],
  广东省: ["440000", "510000"], 广州市: ["440100", "510000"], 天河区: ["440106", "510630"], 越秀区: ["440104", "510030"], 海珠区: ["440105", "510220"], 白云区: ["440111", "510080"], 番禺区: ["440113", "511400"], 深圳市: ["440300", "518000"], 福田区: ["440304", "518033"], 南山区: ["440305", "518052"], 罗湖区: ["440303", "518001"], 宝安区: ["440306", "518101"], 龙岗区: ["440307", "518172"], 龙华区: ["440309", "518109"], 东莞市: ["441900", "523000"], 佛山市: ["440600", "528000"], 珠海市: ["440400", "519000"],
  四川省: ["510000", "610000"], 成都市: ["510100", "610000"], 锦江区: ["510104", "610021"], 武侯区: ["510107", "610041"], 青羊区: ["510105", "610031"], 金牛区: ["510106", "610036"], 成华区: ["510108", "610066"],
  重庆市: ["500000", "400000"], 渝中区: ["500103", "400010"], 江北区: ["500105", "400020"], 南岸区: ["500108", "400060"], 渝北区: ["500112", "401120"], 沙坪坝区: ["500106", "400030"], 九龙坡区: ["500107", "400050"],
  天津市: ["120000", "300000"], 和平区: ["120101", "300041"], 河西区: ["120103", "300202"], 南开区: ["120104", "300100"], 滨海新区: ["120116", "300450"],
  山东省: ["370000", "250000"], 青岛市: ["370200", "266000"], 济南市: ["370100", "250000"],
  河南省: ["410000", "450000"], 郑州市: ["410100", "450000"],
  湖北省: ["420000", "430000"], 武汉市: ["420100", "430000"], 武昌区: ["420106", "430000"], 洪山区: ["420111", "430070"], 江汉区: ["420103", "430020"],
  湖南省: ["430000", "410000"], 长沙市: ["430100", "410000"], 岳麓区: ["430104", "410013"], 芙蓉区: ["430102", "410001"],
  陕西省: ["610000", "710000"], 西安市: ["610100", "710000"], 雁塔区: ["610113", "710061"], 碑林区: ["610103", "710001"], 未央区: ["610112", "710014"],
  福建省: ["350000", "350000"], 福州市: ["350100", "350000"], 厦门市: ["350200", "361000"], 思明区: ["350203", "361001"], 湖里区: ["350206", "361006"],
  安徽省: ["340000", "230000"], 合肥市: ["340100", "230000"], 蜀山区: ["340104", "230031"], 包河区: ["340111", "230051"],
  江西省: ["360000", "330000"], 南昌市: ["360100", "330000"], 西湖区: ["360103", "330009"], 东湖区: ["360102", "330008"], 青山湖区: ["360111", "330029"], 红谷滩区: ["360113", "330038"],
  河北省: ["130000", "050000"], 石家庄市: ["130100", "050000"],
  山西省: ["140000", "030000"], 太原市: ["140100", "030000"],
  辽宁省: ["210000", "110000"], 沈阳市: ["210100", "110000"], 大连市: ["210200", "116000"],
  吉林省: ["220000", "130000"], 长春市: ["220100", "130000"],
  黑龙江省: ["230000", "150000"], 哈尔滨市: ["230100", "150000"],
  广西壮族自治区: ["450000", "530000"], 南宁市: ["450100", "530000"],
  海南省: ["460000", "570000"], 海口市: ["460100", "570000"], 三亚市: ["460200", "572000"],
  贵州省: ["520000", "550000"], 贵阳市: ["520100", "550000"],
  云南省: ["530000", "650000"], 昆明市: ["530100", "650000"],
  西藏自治区: ["540000", "850000"], 拉萨市: ["540100", "850000"],
  甘肃省: ["620000", "730000"], 兰州市: ["620100", "730000"],
  青海省: ["630000", "810000"], 西宁市: ["630100", "810000"],
  宁夏回族自治区: ["640000", "750000"], 银川市: ["640100", "750000"],
  新疆维吾尔自治区: ["650000", "830000"], 乌鲁木齐市: ["650100", "830000"],
  内蒙古自治区: ["150000", "010000"], 呼和浩特市: ["150100", "010000"],
  香港特别行政区: ["810000", "999077"], 澳门特别行政区: ["820000", "999078"], 台湾省: ["710000", ""],
};

// District names are not unique across cities (西湖区 exists in 杭州 and 南昌): city-qualified keys win.
Object.assign(REGION_CODES, {
  "杭州市/西湖区": ["330106", "310013"], "南昌市/西湖区": ["360103", "330009"],
  "宁波市/江北区": ["330205", "315020"], "重庆市/江北区": ["500105", "400020"],
  "南京市/鼓楼区": ["320106", "210009"], "福州市/鼓楼区": ["350102", "350001"],
  "上海市/黄浦区": ["310101", "200003"],
});

function regionCode(province, city, district) {
  const hit = REGION_CODES[`${city}/${district}`] || REGION_CODES[district] || REGION_CODES[city] || REGION_CODES[province];
  return hit ? { code: hit[0], postcode: hit[1] } : { code: "", postcode: "" };
}

/**
 * The real region picker is a native wheel control. Here a small bottom sheet with three
 * text inputs stands in: confirm fires bindchange { value: [省, 市, 区], code, postcode }.
 */
function openRegionPicker(vn) {
  const initial = Array.isArray(vn.a.value) ? vn.a.value : [];
  const value = [0, 1, 2].map((i) => initial[i] || REGION_DEFAULTS[i]);
  const layer = addLayer("wx-sheet-layer");
  let done = false;
  const finish = (type, detail) => {
    if (done) return;
    done = true;
    removeLayer(layer);
    fireIf(vn, type, detail);
  };
  const mask = el("div", "wx-modal-mask");
  mask.addEventListener("click", () => finish("cancel", {}));
  const sheet = el("div", "wx-action-sheet wx-region-sheet");
  sheet.appendChild(el("div", "wx-region-title", "选择地区"));
  const inputs = ["省份", "城市", "区县"].map((placeholder, i) => {
    const input = el("input", "wx-region-input");
    input.placeholder = placeholder;
    input.value = value[i];
    sheet.appendChild(input);
    return input;
  });
  const row = el("div", "wx-region-actions");
  const cancel = el("div", "wx-modal-btn", "取消");
  cancel.addEventListener("click", () => finish("cancel", {}));
  const confirm = el("div", "wx-modal-btn wx-modal-btn-confirm", "确定");
  confirm.addEventListener("click", () => {
    const picked = inputs.map((input) => input.value.trim());
    const { code, postcode } = regionCode(picked[0], picked[1], picked[2]);
    if (!code) hwarn(`region picker: no adcode known for ${picked.join(" / ")}; code/postcode are empty`);
    finish("change", { value: picked, code, postcode });
  });
  row.appendChild(cancel);
  row.appendChild(confirm);
  sheet.appendChild(row);
  layer.appendChild(mask);
  layer.appendChild(sheet);
  inputs[0].focus();
}

// ───────────────────────────── wx.previewImage ─────────────────────────────

function showImagePreview(o) {
  const urls = (o.urls || []).map((u) => resolveSrc(u, null)).filter(Boolean);
  if (!urls.length) return;
  const layer = addLayer("wx-preview-layer");
  const img = el("img", "wx-preview-img");
  img.src = resolveSrc(o.current || urls[0], null);
  layer.appendChild(img);
  layer.addEventListener("click", () => removeLayer(layer));
}
