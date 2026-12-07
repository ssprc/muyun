/* 演示数据：编号、价格、订单、地址都是示意，不对应真实交易。
   产品图是演示占位图（miniprogram/images 里的 AI 生成图），正式使用时换成实拍图。 */
const WX_DATA = {
  brand: "物相",
  motto: "一物一相，一件一档",
  pieces: [
    {
      id: "0001", name: "叶形杯垫 · 经典", series: "叶系列", status: "claimed",
      material: "大红酸枝", craft: "整料开片，叶脉浅雕，蜂蜡两遍",
      size: "11.0 × 8.4 × 0.9 cm", weight: "65 g", archived: "2026.09.28", claimedAt: "2026.09.30",
      highlight: "叶脉清晰，色泽沉稳", price: null, claimCode: "",
      story: "叶形取自秋日落叶，边缘手工修出自然的起伏。放在茶席上，它是一片不肯落地的叶子。",
      img: "assets/piece-0001-7b02.jpg", texture: "assets/texture-grain-a6e3.jpg", daylight: ""
    },
    {
      id: "0003", name: "镇纸 · 听山", series: "案头系列", status: "pendingClaim",
      material: "交趾黄檀", craft: "方料倒圆，通体细磨至 2000 目",
      size: "18.0 × 3.2 × 2.1 cm", weight: "142 g", archived: "2026.10.05", claimedAt: "",
      highlight: "一道金线贯穿全身", price: null, claimCode: "3303",
      story: "长条形制来自旧式镇尺。压得住纸，也压得住心。那道金线，是这块料最耐看的地方。",
      img: "assets/piece-0003-5c9f.jpg", texture: "assets/texture-grain-a6e3.jpg", daylight: ""
    },
    {
      id: "0005", name: "茶则 · 一叶", series: "茶事系列", status: "sale",
      material: "微凹黄檀", craft: "挖膛成型，内壁留刀痕，外壁镜面",
      size: "14.5 × 5.8 × 2.4 cm", weight: "52 g", archived: "2026.10.16", claimedAt: "",
      highlight: "内壁的手刀痕迹，每一刀都看得见", price: 128, claimCode: "",
      story: "外壁磨到镜面，内壁却留下手刀的痕迹。手作的部分，藏在只有主人才看得到的地方。",
      img: "assets/piece-0005-e8a4.jpg", texture: "assets/texture-grain-a6e3.jpg", daylight: ""
    },
    {
      id: "0006", name: "香插 · 圆", series: "茶事系列", status: "claimed",
      material: "大红酸枝", craft: "车旋成型，同心纹，蜂蜡一遍",
      size: "直径 6.2 × 1.6 cm", weight: "38 g", archived: "2026.10.18", claimedAt: "2026.10.20",
      highlight: "车旋留下的同心纹，像水面涟漪", price: null, claimCode: "",
      story: "一枚圆盘，一个小孔，一缕青烟。车旋留下的同心纹打磨不掉，索性留着。",
      img: "assets/piece-0006-2d71.jpg", texture: "assets/texture-grain-a6e3.jpg", daylight: ""
    },
    {
      id: "0007", name: "叶形杯垫 · 双色", series: "叶系列", status: "sale", featured: true,
      material: "大红酸枝", craft: "整料开片，手工修形，蜂蜡三遍",
      size: "11.2 × 8.6 × 0.9 cm", weight: "68 g", archived: "2026.10.12", claimedAt: "",
      highlight: "红金双色，分界像山水一样自然", price: 168, claimCode: "",
      story: "同一块料里，芯材的深红和边材的金黄在一枚叶子上相遇。双色不是拼出来的，是木头自己长出来的。留下这道分界，就是留下它独一无二的样子。",
      img: "assets/piece-0007-9d3a.jpg", texture: "assets/texture-grain-a6e3.jpg",
      daylight: "assets/piece-0007-daylight-4b1e.jpg"
    },
    {
      id: "0008", name: "叶形杯垫 · 流金", series: "叶系列", status: "sale",
      material: "大红酸枝", craft: "整料开片，手工修形，蜂蜡三遍",
      size: "11.4 × 8.8 × 0.9 cm", weight: "70 g", archived: "2026.11.20", claimedAt: "",
      highlight: "金纹沿着叶缘流了一圈", price: 148, claimCode: "",
      story: "和 No. 0007 是同一块料开出来的，金纹却走向了叶缘。同料不同相，说的就是这个。",
      img: "assets/piece-0008-c41e.jpg", texture: "assets/texture-grain-a6e3.jpg", daylight: ""
    }
  ],
  address: { name: "林晚舟", phone: "138 0000 2061", region: "浙江省 杭州市 西湖区", detail: "满觉陇路 12 号 3 幢 201 室" },
  orders: [
    { id: "WX20261128002", piece: "0005", state: "unpaid", placed: "11:42", left: "14:32" },
    { id: "WX20261127009", piece: "0008", state: "cancelled", placed: "昨天 19:08", left: "" }
  ],
  logistics: { carrier: "顺丰速运", no: "SF 3062 4471 8205", latest: "快件已到达【杭州西湖营业点】，正在派送" }
};
