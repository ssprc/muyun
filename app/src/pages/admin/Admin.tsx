import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowUpRight, LogOut, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/store/AppContext";

export default function Admin() {
  const { allPieces, isClaimed, unclaim, adminLogout } = useApp();
  const navigate = useNavigate();
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const sorted = [...allPieces].sort((a, b) => b.no.localeCompare(a.no));
  const claimedCount = allPieces.filter((p) => isClaimed(p.id)).length;

  const revoke = (pieceId: string, no: string) => {
    if (confirmId !== pieceId) {
      setConfirmId(pieceId);
      return;
    }
    unclaim(pieceId);
    setConfirmId(null);
    toast.success(`No. ${no} 已撤销认领`, {
      description: "该档案回到待认领状态，可再次被认领",
    });
  };

  return (
    <div className="page-enter px-6 pb-12 pt-10">
      <header>
        <div className="flex items-center justify-between">
          <p className="font-num text-[11px] uppercase tracking-[0.4em] text-gold">
            Merchant Studio
          </p>
          <button
            type="button"
            onClick={() => {
              adminLogout();
              navigate("/admin/login", { replace: true });
            }}
            className="flex min-h-[40px] items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:text-destructive focus-visible:outline-2 focus-visible:outline-primary"
          >
            <LogOut className="size-3.5" strokeWidth={1.6} />
            退出商家账号
          </button>
        </div>
        <h1 className="font-display mt-3 text-3xl font-semibold tracking-widest-cn">
          商家工作台
        </h1>
        <p className="mt-4 text-[13px] text-muted-foreground">
          档案 {allPieces.length} 份 · 待认领 {allPieces.length - claimedCount} ·
          已收藏 {claimedCount}
        </p>
        <div className="gold-hairline mt-6" />
      </header>

      <Link
        to="/admin/new"
        className="mt-7 flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary font-display text-base tracking-[0.25em] text-primary-foreground transition-all duration-200 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <Plus className="size-4" strokeWidth={1.8} />
        新建档案
      </Link>

      <section className="mt-8" aria-label="档案列表">
        <h2 className="font-display mb-4 text-lg tracking-[0.25em]">档案管理</h2>
        <ul className="space-y-4">
          {sorted.map((p) => {
            const owned = isClaimed(p.id);
            return (
              <li
                key={p.id}
                className="rounded-lg border border-border/70 bg-card/50 p-4"
              >
                <div className="flex items-center gap-4">
                  <Link
                    to={`/piece/${p.id}`}
                    aria-label={`查看 ${p.name}`}
                    className="shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <img
                      src={p.image}
                      alt={p.name}
                      className="size-16 rounded-md border border-border/60 object-cover"
                      loading="lazy"
                    />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <p className="font-num text-[11px] text-gold">No. {p.no}</p>
                    <h3 className="font-display mt-0.5 truncate text-[15px]">
                      {p.name}
                    </h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {owned ? (
                        <span className="text-gold">已收藏</span>
                      ) : (
                        "待认领"
                      )}
                      <span className="mx-1.5 text-border">·</span>
                      {p.series}
                    </p>
                  </div>
                  <Link
                    to={`/piece/${p.id}`}
                    aria-label={`打开 ${p.name} 档案`}
                    className="flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-gold focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <ArrowUpRight className="size-4" strokeWidth={1.6} />
                  </Link>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-border/50 pt-3 text-xs">
                  <span className="font-num tracking-[0.15em] text-muted-foreground">
                    {owned ? "认领码已使用" : `认领码 ${p.claimCode ?? "—"}`}
                  </span>
                  {owned && (
                    <button
                      type="button"
                      onClick={() => revoke(p.id, p.no)}
                      className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                        confirmId === p.id
                          ? "bg-destructive/15 text-destructive"
                          : "text-muted-foreground hover:text-destructive"
                      }`}
                    >
                      <RotateCcw className="size-3.5" strokeWidth={1.6} />
                      {confirmId === p.id ? "确认撤销？" : "撤销认领"}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <p className="mt-8 text-center text-xs leading-relaxed text-muted-foreground/70">
        演示版：录入与撤销即时同步买家端，数据仅存本机
      </p>
    </div>
  );
}
