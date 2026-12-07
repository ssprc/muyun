import { Link } from "react-router";
import { ArrowUpRight, Plus } from "lucide-react";
import { useApp } from "@/store/AppContext";
import PieceCard from "@/components/PieceCard";

export default function Gallery() {
  const { user, claimedIds, allPieces } = useApp();
  const collected = allPieces.filter((p) => claimedIds.includes(p.id));
  const featured = collected.find((p) => p.featured);
  const rest = collected.filter((p) => p.id !== featured?.id);
  const seriesCount = new Set(collected.map((p) => p.series)).size;

  return (
    <div className="page-enter px-6 pb-12 pt-12">
      {/* 馆首 */}
      <header>
        <div className="flex items-baseline justify-between">
          <p className="font-num text-[11px] uppercase tracking-[0.4em] text-gold">
            Private Collection
          </p>
          <p className="text-xs text-muted-foreground">
            {user?.name ?? "藏家"} 藏
          </p>
        </div>
        <h1 className="font-display mt-4 text-4xl font-semibold tracking-widest-cn">
          我的展馆
        </h1>
        <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
          典藏 {collected.length} 件 · {seriesCount} 个系列 · 始于 2026 年秋
        </p>
        <div className="gold-hairline mt-6" />
      </header>

      {/* 镇馆 */}
      {featured && (
        <section className="rise-in mt-8" aria-label="镇馆之宝">
          <Link
            to={`/piece/${featured.id}`}
            className="group block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
          >
            <div className="relative overflow-hidden rounded-xl border border-border/60">
              <img
                src={featured.image}
                alt={featured.name}
                className="aspect-[4/3] w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-background/85 via-transparent to-transparent" />
              <span className="absolute left-4 top-4 rounded-sm border border-primary/40 bg-background/55 px-2 py-0.5 font-display text-[11px] tracking-[0.3em] text-gold backdrop-blur-sm">
                镇馆
              </span>
              <div className="absolute inset-x-5 bottom-4 flex items-end justify-between gap-3">
                <div>
                  <p className="font-num text-xs text-gold">
                    No. {featured.no}
                  </p>
                  <h2 className="font-display mt-1 text-2xl font-semibold">
                    {featured.name}
                  </h2>
                </div>
                <ArrowUpRight
                  className="mb-1 size-5 shrink-0 text-gold transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                  strokeWidth={1.5}
                />
              </div>
            </div>
            <p className="mt-3 px-1 text-[13px] leading-relaxed text-muted-foreground">
              {featured.highlight}
            </p>
          </Link>
        </section>
      )}

      {/* 展墙 */}
      <section className="mt-10" aria-label="全部藏品">
        <div className="mb-5 flex items-baseline justify-between">
          <h2 className="font-display text-lg tracking-[0.25em]">展墙</h2>
          <span className="font-num text-xs text-muted-foreground">
            {rest.length} PIECES
          </span>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-8">
          {rest.map((p, i) => (
            <PieceCard key={p.id} piece={p} index={i} />
          ))}
        </div>
      </section>

      {/* 认领入口 */}
      <Link
        to="/claim"
        className="mt-12 flex h-12 w-full items-center justify-center gap-2 rounded-md border border-primary/45 font-display text-[15px] tracking-[0.25em] text-gold transition-colors duration-200 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <Plus className="size-4" strokeWidth={1.6} />
        认领新藏品
      </Link>
      <p className="mt-4 text-center text-xs text-muted-foreground/70">
        每件藏品对应一份专属档案，编号唯一
      </p>
    </div>
  );
}
