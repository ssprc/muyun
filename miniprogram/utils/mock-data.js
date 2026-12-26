// 本地演示的种子数据：编号、价格都是示意，不对应真实交易。
// 产品图是演示占位图（images/ 里的 AI 生成图），正式使用时换成实拍图。
// 价格单位是分：16800 = ¥168。结构见项目根目录的《数据库设计.md》。
module.exports = {
  // 分类（买家端叫「分类」，商家端叫系列）：系列页顶部按它切换，一个分类下有若干系列（数据里的 series，商家端叫器型）
  families: [
    { _id: "f-wenwan", name: "红木×文玩", sort: 1 },
    { _id: "f-rezhi", name: "红木×热植", sort: 2 },
  ],

  // 材质库：code 是材质码，进溯源码。作品录入时从这里选
  materials: [
    { _id: "m-dhs", name: "大红酸枝", code: "DHS", sort: 1 },
    { _id: "m-wah", name: "微凹黄檀", code: "WAH", sort: 2 },
    { _id: "m-jzh", name: "交趾黄檀", code: "JZH", sort: 3 },
  ],

  // 系列（数据里叫 series，商家端叫器型）：一个器型。familyId 是所属分类，code 是品类码，进溯源码；
  // custom 和 customMaterialIds 是「可定制」和能做的材质。买家端「系列」页看到的是这一级
  series: [
    {
      _id: "s-guibeizhu", name: "龟背竹杯垫", familyId: "f-rezhi", code: "BJ", listed: true, custom: true, customMaterialIds: ["m-dhs", "m-wah"],
      intro: "一枚叶子托一只杯，叶脉就是它的指纹",
      story: "龟背竹的叶子有一道一道的裂，光从缝隙里漏下来。把这片叶子刻进木头，裂口成为叶脉，边材成为叶缘。每一块料的芯材和边材分界都不一样，所以每一片叶子都不一样。",
      cover: "/images/leaf-duo.jpg", sort: 1,
    },
    {
      _id: "s-chaze", name: "茶则", familyId: "f-wenwan", code: "CZ", listed: true, custom: false, customMaterialIds: [],
      intro: "外壁磨到镜面，内壁留下手刀的痕迹",
      story: "茶则是茶席上最沉默的器物。外壁磨到镜面，内壁却故意留下手刀的痕迹。手作的部分，藏在只有主人才看得到的地方。",
      cover: "/images/tea-scoop.jpg", sort: 2,
    },
    {
      _id: "s-zhenzhi", name: "镇纸", familyId: "f-wenwan", code: "ZZ", listed: true, custom: false, customMaterialIds: [],
      intro: "压得住纸，也压得住心",
      story: "长条形制来自旧式镇尺，倒圆的四棱握在手里是温的。一块料最耐看的那道纹，决定它成为哪一件。",
      cover: "/images/paperweight.jpg", sort: 3,
    },
    {
      _id: "s-xiangcha", name: "香插", familyId: "f-wenwan", code: "XC", listed: true, custom: false, customMaterialIds: [],
      intro: "一枚圆盘，一个小孔，一缕青烟",
      story: "车旋时留下的同心纹打磨不掉，索性留着。点香的时候，烟和纹都是圆的。",
      cover: "/images/incense.jpg", sort: 4,
    },
  ],

  // 单件作品：每件只有一个。images[0] 是正面，images[1] 是反面。
  // materialId 指向材质库，material 是同步过来的名称；madeOn 是生产日期；
  // traceCode 是溯源码（品类码-材质码-年月日-当天第几件），seqOfDay 是最后那个序号
  pieces: [
    {
      _id: "local-0001", no: "0001", seriesId: "s-guibeizhu", name: "龟背竹杯垫 · 经典",
      material: "微凹黄檀", materialId: "m-wah", size: "11.0 × 8.4 × 0.9 cm", weight: "65 g",
      craft: "整料开片，叶脉浅雕，蜂蜡两遍", highlight: "叶脉清晰，色泽沉稳",
      story: "叶形取自秋日落叶，边缘手工修出自然的起伏。放在茶席上，它是一片不肯落地的叶子。",
      images: ["/images/leaf-classic.jpg", "/images/grain-macro.jpg"],
      featured: false, onSale: false, priceFen: 0, archivedAt: "2026.09.28",
      madeOn: "2026.09.28", traceCode: "BJ-WAH-260928-01", seqOfDay: 1,
      claimCode: "1101", owner: "local-user", claimedAt: "2026.09.30", orderId: "", claimer: "", claimAt: "", soldAt: "",
    },
    {
      _id: "local-0003", no: "0003", seriesId: "s-zhenzhi", name: "镇纸 · 听山",
      material: "交趾黄檀", materialId: "m-jzh", size: "18.0 × 3.2 × 2.1 cm", weight: "142 g",
      craft: "方料倒圆，通体细磨至 2000 目", highlight: "一道金线贯穿全身",
      story: "长条形制来自旧式镇尺。压得住纸，也压得住心。那道金线，是这块料最耐看的地方。",
      images: ["/images/paperweight.jpg", "/images/grain-macro.jpg"],
      featured: false, onSale: false, priceFen: 0, archivedAt: "2026.10.05",
      madeOn: "2026.10.05", traceCode: "ZZ-JZH-261005-01", seqOfDay: 1,
      claimCode: "3303", owner: "", claimedAt: "", orderId: "", claimer: "", claimAt: "", soldAt: "",
    },
    {
      _id: "local-0005", no: "0005", seriesId: "s-chaze", name: "茶则 · 一叶",
      material: "微凹黄檀", materialId: "m-wah", size: "14.5 × 5.8 × 2.4 cm", weight: "52 g",
      craft: "挖膛成型，内壁留刀痕，外壁镜面", highlight: "内壁的手刀痕迹，每一刀都看得见",
      story: "外壁磨到镜面，内壁却留下手刀的痕迹。手作的部分，藏在只有主人才看得到的地方。",
      images: ["/images/tea-scoop.jpg", "/images/grain-macro.jpg"],
      featured: false, onSale: true, priceFen: 12800, archivedAt: "2026.10.16",
      madeOn: "2026.10.16", traceCode: "CZ-WAH-261016-01", seqOfDay: 1,
      claimCode: "5505", owner: "", claimedAt: "", orderId: "", claimer: "", claimAt: "", soldAt: "",
    },
    {
      _id: "local-0006", no: "0006", seriesId: "s-xiangcha", name: "香插 · 圆",
      material: "大红酸枝", materialId: "m-dhs", size: "直径 6.2 × 1.6 cm", weight: "38 g",
      craft: "车旋成型，同心纹，蜂蜡一遍", highlight: "车旋留下的同心纹，像水面涟漪",
      story: "一枚圆盘，一个小孔，一缕青烟。车旋留下的同心纹打磨不掉，索性留着。",
      images: ["/images/incense.jpg", "/images/grain-macro.jpg"],
      featured: false, onSale: false, priceFen: 0, archivedAt: "2026.10.18",
      madeOn: "2026.10.18", traceCode: "XC-DHS-261018-01", seqOfDay: 1,
      claimCode: "6606", owner: "local-user", claimedAt: "2026.10.20", orderId: "", claimer: "", claimAt: "", soldAt: "",
    },
    {
      _id: "local-0007", no: "0007", seriesId: "s-guibeizhu", name: "龟背竹杯垫 · 双色",
      material: "大红酸枝", materialId: "m-dhs", size: "11.2 × 8.6 × 0.9 cm", weight: "68 g",
      craft: "整料开片，手工修形，蜂蜡三遍", highlight: "红金双色，分界像山水一样自然",
      story: "同一块料里，芯材的深红和边材的金黄在一枚叶子上相遇。双色不是拼出来的，是木头自己长出来的。留下这道分界，就是留下它独一无二的样子。",
      images: ["/images/leaf-duo.jpg", "/images/grain-macro.jpg", "/images/leaf-duo-daylight.jpg"],
      featured: true, onSale: true, priceFen: 16800, archivedAt: "2026.10.12",
      madeOn: "2026.10.12", traceCode: "BJ-DHS-261012-01", seqOfDay: 1,
      claimCode: "7707", owner: "", claimedAt: "", orderId: "", claimer: "", claimAt: "", soldAt: "",
    },
    {
      _id: "local-0008", no: "0008", seriesId: "s-guibeizhu", name: "龟背竹杯垫 · 流金",
      material: "大红酸枝", materialId: "m-dhs", size: "11.4 × 8.8 × 0.9 cm", weight: "70 g",
      craft: "整料开片，手工修形，蜂蜡三遍", highlight: "金纹沿着叶缘流了一圈",
      story: "和 No. 0007 是同一块料开出来的，金纹却走向了叶缘。同料不同相，说的就是这个。",
      images: ["/images/leaf-amber.jpg", "/images/grain-macro.jpg"],
      featured: false, onSale: true, priceFen: 14800, archivedAt: "2026.11.20",
      madeOn: "2026.11.20", traceCode: "BJ-DHS-261120-01", seqOfDay: 1,
      claimCode: "8808", owner: "", claimedAt: "", orderId: "", claimer: "", claimAt: "", soldAt: "",
    },
  ],

  // 首页轮播图：点图可以跳到系列或某一件
  banners: [
    { _id: "b1", image: "/images/leaf-duo.jpg", title: "龟背竹杯垫", subtitle: "一物一相，一件一档", linkType: "series", linkId: "s-guibeizhu", sort: 1, enabled: true },
    { _id: "b2", image: "/images/leaf-duo-daylight.jpg", title: "双色 · No. 0007", subtitle: "红金双色，分界像山水一样自然", linkType: "piece", linkId: "local-0007", sort: 2, enabled: true },
    { _id: "b3", image: "/images/tea-scoop.jpg", title: "茶则 · 一叶", subtitle: "外壁镜面，内壁留刀痕", linkType: "piece", linkId: "local-0005", sort: 3, enabled: true },
  ],

  // 演示用户的资料、地址簿、收藏
  user: { nickName: "林晚舟", avatarUrl: "/images/leaf-classic.jpg", phone: "13800002061" },
  addresses: [
    { _id: "a1", name: "林晚舟", phone: "13800002061", region: ["浙江省", "杭州市", "西湖区"], detail: "满觉陇路 12 号 3 幢 201 室", isDefault: true },
  ],
  favorites: ["local-0005"],

  // 演示用的物流信息
  logistics: { carrier: "顺丰速运", no: "SF 3062 4471 8205", latest: "快件已到达【杭州西湖营业点】，正在派送" },
};
