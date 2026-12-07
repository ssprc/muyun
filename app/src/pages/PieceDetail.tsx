import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, Check, Share2 } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/store/AppContext";
import Seal from "@/components/Seal";

export default function PieceDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isClaimed, claimedIds, claimedDates, allPieces } = useApp();
  const piece = allPieces.find((p) => p.id === id);

  if (!piece) {
    return (
      <div className="page-enter flex min-h-dvh flex-col items-center justify-center gap-6 px-8 lg:min-h-full">
        <p className="font-display text-xl">没有找到这份档案</p>
        <Link
          to="/"
          className="rounded-md border border-primary/50 px-6 py-2.5 text-sm text-gold transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
        >
          返回展馆
        </Link>
      </div>
    );
  }

  const owned = isClaimed(piece.id);
  const claimedIndex = claimedIds.indexOf(piece.id);
  const claimedDate = owned
    ? (claimedDates[piece.id] ?? piece.claimedAt ?? new Date().toISOString().slice(0, 10))
    : null;

  const share = async () => {
    const text = `物相档案 No. ${piece.no} · ${piece.name} —— ${piece.highlight}`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("档案文案已复制，可粘贴分享", {
        description: `No. ${piece.no} · ${piece.name}`,
      });
    } catch {
      toast("分享文案", { description: text });
    }
  };

  const rows: Array<[string, string]> = [
    ["材质", piece.material],
    ["尺寸", piece.size],
    ["重量", piece.weight],
    ["工艺", piece.craft],
    ["所属系列", piece.series],
    ["入档日期", piece.archivedAt],
    ...(claimedDate ? ([["认领日期", claimedDate]] as Array<[string, string]>) : []),
  ];

  return (
    <div className="page-enter pb-14">
      {/* 大图 */}
      <div className="relative">
        <img
          src={piece.image}
          alt={piece.name}
          className="aspect-square w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-transparent to-background/40" />
        <div className="absolute inset-x-0 top-0 flex items-center justify-between p-4">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="返回"
            className="flex size-11 items-center justify-center rounded-full border border-border/60 bg-background/55 text-foreground backdrop-blur-md transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
          >
            <ArrowLeft className="size-5" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={share}
            aria-label="分享档案"
            className="flex size-11 items-center justify-center rounded-full border border-border/60 bg-background/55 text-foreground backdrop-blur-md transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Share2 className="size-[18px]" strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {/* 展签 */}
      <section className="relative -mt-10 px-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-num text-sm tracking-[0.2em] text-gold">
              No. {piece.no}
            </p>
            <h1 className="font-display mt-2 text-3xl font-semibold leading-snug">
              {piece.name}
            </h1>
          </div>
          {owned && <Seal className="mt-1 shrink-0" />}
        </div>
        <p className="font-display mt-4 text-[15px] leading-relaxed text-secondary-foreground">
          {piece.highlight}
        </p>
        {owned && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-gold/90">
            <Check className="size-3.5" strokeWidth={2} />
            已由你收藏{claimedIndex === 0 ? " · 本馆首件" : ""}
          </p>
        )}
      </section>

      {/* 档案 */}
      <section className="mt-8 px-6" aria-label="档案信息">
        <div className="gold-hairline" />
        <h2 className="font-num mt-6 text-[11px] uppercase tracking-[0.4em] text-muted-foreground">
          Archive Record
        </h2>
        <dl className="mt-4 space-y-3.5">
          {rows.map(([label, value]) => (
            <div key={label} className="flex gap-6 text-sm">
              <dt className="w-16 shrink-0 text-muted-foreground">{label}</dt>
              <dd className="flex-1 text-foreground/90">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* 一物一相 */}
      <section className="mt-10 px-6">
        <div className="overflow-hidden rounded-lg border border-border/60">
          <img
            src="/images/grain-macro.jpg"
            alt="此件木纹微距，天然纹理即防伪指纹"
            className="aspect-[16/9] w-full object-cover"
            loading="lazy"
          />
        </div>
        <h2 className="font-display mt-5 text-lg tracking-[0.2em]">一物一相</h2>
        <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
          天然木纹是此件独有的指纹。档案留存入档时的纹理影像，
          任何一件仿品，都无法复刻这道生长的痕迹。
        </p>
      </section>

      {/* 物语 */}
      <section className="mt-10 px-6">
        <h2 className="font-display text-lg tracking-[0.2em]">物语</h2>
        <p className="mt-3 text-sm leading-[1.9] text-secondary-foreground">
          {piece.story}
        </p>
        <p className="font-num mt-8 text-center text-[11px] tracking-[0.35em] text-muted-foreground/60">
          WUXIANG ARCHIVE · No. {piece.no}
        </p>
      </section>
    </div>
  );
}
