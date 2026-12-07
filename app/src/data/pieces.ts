export interface Piece {
  id: string;
  no: string; // 档案编号数字部分，如 "0007"
  name: string;
  series: string;
  material: string;
  size: string;
  weight: string;
  craft: string;
  highlight: string;
  story: string;
  image: string;
  archivedAt: string;
  claimedAt?: string;
  featured?: boolean;
  /** 待认领的演示凭证 */
  claimCode?: string;
}

export const pieces: Piece[] = [
  {
    id: "p0007",
    no: "0007",
    name: "叶形杯垫 · 双色",
    series: "叶系列",
    material: "大红酸枝",
    size: "11.2 × 8.6 × 0.9 cm",
    weight: "68 g",
    craft: "整料开片，手工修形，蜂蜡三遍",
    highlight: "红金双色，分界如山水自然流淌",
    story:
      "同一块料里，芯材的深红与边材的金黄在一枚叶子上相遇。双色不是拼出来的，是木头自己长出来的。保留这道分界，就是保留它独一无二的样子。",
    image: "/images/leaf-duo.jpg",
    archivedAt: "2026-10-12",
    claimedAt: "2026-10-20",
    featured: true,
  },
  {
    id: "p0001",
    no: "0001",
    name: "叶形杯垫 · 经典",
    series: "叶系列",
    material: "大红酸枝",
    size: "11.0 × 8.4 × 0.9 cm",
    weight: "65 g",
    craft: "整料开片，叶脉浅雕，蜂蜡两遍",
    highlight: "第一件入档的作品，叶脉清晰，色泽沉稳",
    story:
      "物相档案的 No. 0001。叶形取自秋日落叶，边缘手工修出自然的起伏，放在茶席上，像一片不愿离开的叶子。",
    image: "/images/leaf-classic.jpg",
    archivedAt: "2026-09-28",
    claimedAt: "2026-10-02",
  },
  {
    id: "p0003",
    no: "0003",
    name: "镇纸 · 听山",
    series: "案头系列",
    material: "交趾黄檀",
    size: "18.0 × 3.2 × 2.1 cm",
    weight: "142 g",
    craft: "方料倒圆，通体细磨至 2000 目",
    highlight: "一道金线贯穿全身，如山脊远眺",
    story:
      "压得住纸，也压得住心。长条形制来自旧式镇尺，倒圆的四棱握在手里是温的。那道金线，是这块料最耐看的地方。",
    image: "/images/paperweight.jpg",
    archivedAt: "2026-10-05",
    claimedAt: "2026-10-09",
  },
  {
    id: "p0005",
    no: "0005",
    name: "茶则 · 一叶",
    series: "茶事系列",
    material: "微凹黄檀",
    size: "14.5 × 5.8 × 2.4 cm",
    weight: "52 g",
    craft: "挖膛成型，内壁留刀痕，外壁镜面",
    highlight: "内壁手刀痕迹，每一刀都看得见",
    story:
      "茶则是茶席上最沉默的器物。外壁磨到镜面，内壁却故意留下手刀的痕迹——手作的温度，藏在只有主人才看得见的地方。",
    image: "/images/tea-scoop.jpg",
    archivedAt: "2026-10-16",
    claimedAt: "2026-10-25",
  },
  {
    id: "p0006",
    no: "0006",
    name: "香插 · 圆",
    series: "茶事系列",
    material: "大红酸枝",
    size: "Ø 6.2 × 1.6 cm",
    weight: "38 g",
    craft: "车旋成型，同心纹，蜂蜡一遍",
    highlight: "车旋留下的同心纹，像水面涟漪",
    story:
      "一枚圆盘，一个小孔，一缕青烟。车旋时留下的同心纹打磨不掉，索性留着，点香的时候，烟和纹都是圆的。",
    image: "/images/incense.jpg",
    archivedAt: "2026-10-18",
    claimedAt: "2026-11-01",
  },
  {
    id: "p0008",
    no: "0008",
    name: "叶形杯垫 · 流金",
    series: "叶系列",
    material: "大红酸枝",
    size: "11.4 × 8.8 × 0.9 cm",
    weight: "70 g",
    craft: "整料开片，手工修形，蜂蜡三遍",
    highlight: "金纹沿叶缘流淌，如暮色里的河",
    story:
      "与 No. 0007 同料开出，金纹却走向了叶缘。同料不同相，正是一物一相的意思。",
    image: "/images/leaf-amber.jpg",
    archivedAt: "2026-11-20",
    claimCode: "6688",
  },
];

export const getPieceByNo = (no: string) =>
  pieces.find((p) => p.no === no.replace(/^No\.\s*/i, "").trim());
