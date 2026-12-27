// 商家处理认领和线下售出，仅主理人可调。一个函数管这几样，action 区分做哪件事：
//   confirm   { id }   确认入藏：认领人成为主人（owner = claimer，claimedAt = 今天），清空 claimer
//   revoke    { id }   撤销认领：认领中的清空 claimer，回到在售（标记过已售的回到已售）；
//                       已入藏的清空 owner、claimedAt 和 orderId（买家退货、认错了人）。
//                       orderId 要一起清：站内交易的作品付款时锁着订单号，只清主人它会一直卡在「已售」
//   markSold  { id }   标记已售：线下卖掉了，公开显示「已售出」、不显示价格
//   unmarkSold { id }  撤销已售：回到在售
//   remove    { id, force? }  删作品：商家建错档案、清示例数据用。硬删 pieces 那条文档，云存储里的图不删（以后统一清）。
//                      作品有主人 / 认领人 / 锁着的订单 / 标过已售 的任一个时，必须传 force: true 才删，
//                      没传就拒绝并说明是因为哪一个；返回 had 里写明这四样的有无
//   backfill  {}       给老数据补上 claimer / claimAt / soldAt 三个字段，并把老形态的「线下已售、等待认领」
//                       （没上架、没主人、没锁订单）标成已售，不让新状态表把它们当成下架藏掉（部署后跑一次，可重复跑）
const cloud = require("wx-server-sdk");
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const ADMIN_OPENIDS = ["o3I5dxvDAU1DpZzjRG5coczWWQOA"];
const fail = (code, msg) => ({ ok: false, code, msg });
const today = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ".");

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!ADMIN_OPENIDS.includes(OPENID)) return fail("NO_AUTH", "此微信账号无商家权限");
  const d = event || {};
  const id = String(d.id || "");

  const read = async () => {
    const { data } = await db.collection("pieces").doc(id).get().catch(() => ({ data: null }));
    return data;
  };

  switch (d.action) {
    case "confirm": {
      const p = await read();
      if (!p) return fail("NOT_FOUND", "没有找到这件作品");
      if (p.owner) return fail("STATE", p.owner === p.claimer ? "这件作品已经入藏了" : "这件作品已经入藏到别人名下，先撤销再确认");
      if (!p.claimer) return fail("STATE", "这件作品还没有人认领");
      // 只改认领人没变的那一件：期间被撤销、又被别人认领的，这一下写不进去
      const { stats } = await db
        .collection("pieces")
        .where({ _id: id, owner: "", claimer: p.claimer })
        .update({ data: { owner: p.claimer, claimedAt: today(), claimer: "", claimAt: "" } });
      if (stats.updated !== 1) return fail("STATE", "认领刚刚发生了变化，请刷新后重试");
      return { ok: true };
    }

    case "revoke": {
      const p = await read();
      if (!p) return fail("NOT_FOUND", "没有找到这件作品");
      if (p.claimer && !p.owner) {
        const { stats } = await db
          .collection("pieces")
          .where({ _id: id, owner: "", claimer: p.claimer })
          .update({ data: { claimer: "", claimAt: "" } });
        if (stats.updated !== 1) return fail("STATE", "认领刚刚发生了变化，请刷新后重试");
        return { ok: true };
      }
      if (p.owner) {
        const { stats } = await db.collection("pieces").where({ _id: id, owner: p.owner }).update({ data: { owner: "", claimedAt: "", orderId: "" } });
        if (stats.updated !== 1) return fail("STATE", "入藏刚刚发生了变化，请刷新后重试");
        return { ok: true };
      }
      return fail("STATE", "这件作品没有被认领，不用撤销");
    }

    case "markSold": {
      const p = await read();
      if (!p) return fail("NOT_FOUND", "没有找到这件作品");
      if (p.owner) return fail("STATE", "这件作品已经入藏，不用标记已售");
      if (p.soldAt) return fail("STATE", "这件作品已经标记过已售");
      await db.collection("pieces").doc(id).update({ data: { soldAt: today() } });
      return { ok: true };
    }

    case "unmarkSold": {
      const p = await read();
      if (!p) return fail("NOT_FOUND", "没有找到这件作品");
      if (!p.soldAt) return fail("STATE", "这件作品没有标记过已售");
      await db.collection("pieces").doc(id).update({ data: { soldAt: "" } });
      return { ok: true };
    }

    // 删作品。有主人 / 认领人 / 锁着的订单 / 标过已售 的任一个时要 force: true，拒绝时说明是哪一个；
    // 删的时候按读到的状态做条件，期间被认领、被标记的那一件删不掉
    case "remove": {
      if (!id) return fail("INVALID", "缺少作品 id");
      const p = await read();
      if (!p) return fail("NOT_FOUND", "没有找到这件作品");
      const had = { owner: !!p.owner, claimer: !!p.claimer, orderId: !!p.orderId, soldAt: !!p.soldAt };
      const reasons = [["owner", "已入藏"], ["claimer", "有人认领"], ["orderId", "锁着订单"], ["soldAt", "标记过已售"]].filter(([k]) => had[k]).map(([, why]) => why);
      if (reasons.length && d.force !== true) {
        return { ...fail("FORCE_REQUIRED", `这件作品${reasons.join("、")}，确认要删请传 force: true`), had };
      }
      const { stats } = await db
        .collection("pieces")
        .where({ _id: id, owner: p.owner || "", claimer: p.claimer || "", orderId: p.orderId || "", soldAt: p.soldAt || "" })
        .remove();
      if (stats.removed !== 1) return fail("STATE", "作品刚刚发生了变化，请刷新后重试");
      return { ok: true, removed: id, had, reasons };
    }

    // 和 catalog 补新结构一个做法：只写缺字段的作品，已有的不动，可以重复跑。
    // 顺手把老形态的「线下已售、等待认领」标成已售：老数据里这类作品是没上架、没主人、没锁订单、没标过已售，
    // 按新状态表会被当成下架藏掉（详情「没有找到」、品类里被藏空）。soldAt 记它的入档日期，没有就用生产日期，再没有用今天。
    // 有人认领的（claimer 有值）不碰
    case "backfill": {
      const { data } = await db.collection("pieces").limit(1000).get();
      let filled = 0;
      let markedSold = 0;
      for (const p of data) {
        const patch = {};
        if (p.claimer === undefined) patch.claimer = "";
        if (p.claimAt === undefined) patch.claimAt = "";
        if (p.soldAt === undefined) patch.soldAt = "";
        if (!p.onSale && !p.owner && !p.orderId && !p.claimer && !p.soldAt) {
          patch.soldAt = p.archivedAt || p.madeOn || today();
          markedSold += 1;
        }
        if (!Object.keys(patch).length) continue;
        await db.collection("pieces").doc(p._id).update({ data: patch });
        filled += 1;
      }
      return { ok: true, total: data.length, filled, markedSold };
    }

    default:
      return fail("UNKNOWN", `未知的操作：${d.action}`);
  }
};
