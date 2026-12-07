import { useState } from "react";
import { Link } from "react-router";
import { ArrowRight, LoaderCircle, ScanLine } from "lucide-react";
import { type Piece } from "@/data/pieces";
import { useApp } from "@/store/AppContext";
import Seal from "@/components/Seal";

type Phase = "form" | "success";

export default function Claim() {
  const { claim, isClaimed, allPieces } = useApp();
  const [no, setNo] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [shakeKey, setShakeKey] = useState(0);
  const [checking, setChecking] = useState(false);
  const [phase, setPhase] = useState<Phase>("form");
  const [claimedPiece, setClaimedPiece] = useState<Piece | null>(null);
  const [claimedToday, setClaimedToday] = useState("");

  const claimable = allPieces.filter((p) => p.claimCode && !isClaimed(p.id));

  const fail = (message: string) => {
    setError(message);
    setShakeKey((k) => k + 1);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!no.trim()) {
      fail("请输入档案卡上的编号");
      return;
    }
    if (code.trim().length < 4) {
      fail("请输入 4 位认领码");
      return;
    }
    const piece = allPieces.find(
      (p) => p.no === no.replace(/^No\.\s*/i, "").trim(),
    );
    if (!piece) {
      fail("没有找到这个编号的档案，请核对后重试");
      return;
    }
    if (isClaimed(piece.id)) {
      fail(`No. ${piece.no} 已在你的展馆中，无需重复认领`);
      return;
    }
    setChecking(true);
    // 模拟核验请求
    setTimeout(() => {
      setChecking(false);
      if (!piece.claimCode || piece.claimCode !== code.trim()) {
        fail("认领码与编号不匹配，请核对档案卡");
        return;
      }
      claim(piece.id);
      setClaimedPiece(piece);
      setClaimedToday(new Date().toISOString().slice(0, 10));
      setPhase("success");
    }, 800);
  };

  if (phase === "success" && claimedPiece) {
    return (
      <div className="relative flex min-h-dvh flex-col items-center px-8 pb-12 pt-16 lg:min-h-full">
        <div className="glow-in pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_70%_60%_at_50%_0%,hsl(38_44%_62%/0.14),transparent)]" />
        <p className="font-num relative text-[11px] uppercase tracking-[0.45em] text-gold">
          Archived
        </p>
        <h1 className="font-display relative mt-4 text-3xl font-semibold tracking-widest-cn">
          已入藏
        </h1>

        <div className="rise-in relative mt-10 w-full max-w-[280px]" style={{ animationDelay: "150ms" }}>
          <div className="overflow-hidden rounded-xl border border-primary/25">
            <img
              src={claimedPiece.image}
              alt={claimedPiece.name}
              className="aspect-square w-full object-cover"
            />
          </div>
          <Seal animated className="absolute -right-4 -top-5 size-20 bg-background/70 text-xl" />
        </div>

        <div className="rise-in relative mt-8 text-center" style={{ animationDelay: "300ms" }}>
          <p className="font-num text-sm text-gold">No. {claimedPiece.no}</p>
          <h2 className="font-display mt-1.5 text-2xl font-semibold">
            {claimedPiece.name}
          </h2>
          <p className="mt-3 text-[13px] text-muted-foreground">
            认领日期 {claimedToday} · 档案编号唯一，永久可溯
          </p>
        </div>

        <div className="rise-in relative mt-auto w-full space-y-3 pt-12" style={{ animationDelay: "420ms" }}>
          <Link
            to="/"
            className="flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary font-display text-base tracking-[0.3em] text-primary-foreground transition-all duration-200 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            前往展馆
            <ArrowRight className="size-4" strokeWidth={1.8} />
          </Link>
          <button
            type="button"
            onClick={() => {
              setPhase("form");
              setNo("");
              setCode("");
              setClaimedPiece(null);
            }}
            className="h-11 w-full text-[13px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            再认领一件
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-enter px-6 pb-12 pt-12">
      <header>
        <p className="font-num text-[11px] uppercase tracking-[0.4em] text-gold">
          Claim Your Piece
        </p>
        <h1 className="font-display mt-4 text-3xl font-semibold tracking-widest-cn">
          认领藏品
        </h1>
        <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
          输入随货档案卡上的编号与认领码，
          <br />
          让这件作品住进你的展馆。
        </p>
        <div className="gold-hairline mt-6" />
      </header>

      <form key={shakeKey} onSubmit={submit} className={`mt-8 space-y-6 ${error ? "shake-x" : ""}`} noValidate>
        <div>
          <label htmlFor="piece-no" className="mb-2 block text-xs tracking-[0.25em] text-muted-foreground">
            档案编号
          </label>
          <div className="flex items-center rounded-md border border-input bg-card/70 focus-within:border-primary focus-within:ring-1 focus-within:ring-primary">
            <span className="font-num pl-4 pr-1 text-base text-gold">No.</span>
            <input
              id="piece-no"
              type="text"
              inputMode="numeric"
              maxLength={4}
              placeholder="0008"
              value={no}
              onChange={(e) => setNo(e.target.value.replace(/\D/g, "").slice(0, 4))}
              className="h-13 min-w-0 flex-1 bg-transparent px-2 py-3 font-num text-lg tracking-[0.3em] text-foreground placeholder:text-muted-foreground/40 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="claim-code" className="mb-2 block text-xs tracking-[0.25em] text-muted-foreground">
            认领码
          </label>
          <input
            id="claim-code"
            type="text"
            inputMode="numeric"
            maxLength={4}
            placeholder="4 位数字"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
            className="h-12 w-full rounded-md border border-input bg-card/70 px-4 font-num text-lg tracking-[0.5em] text-foreground placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        <div className="min-h-5" aria-live="polite">
          {error && <p className="text-[13px] text-destructive">{error}</p>}
        </div>

        <button
          type="submit"
          disabled={checking}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary font-display text-base tracking-[0.3em] text-primary-foreground transition-all duration-200 hover:brightness-110 active:scale-[0.99] disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {checking ? (
            <>
              <LoaderCircle className="size-4 animate-spin" />
              核验档案中
            </>
          ) : (
            "确认认领"
          )}
        </button>
      </form>

      {/* 演示凭证 */}
      <aside className="mt-10 rounded-lg border border-dashed border-primary/30 bg-accent/40 p-5">
        <p className="flex items-center gap-2 text-[13px] text-gold">
          <ScanLine className="size-4" strokeWidth={1.6} />
          可认领的档案卡（演示）
        </p>
        <ul className="mt-3 space-y-3">
          {claimable.map((p) => (
            <li key={p.id} className="text-[13px] leading-relaxed text-muted-foreground">
              <span className="font-num text-foreground">No. {p.no}</span>
              <span className="mx-2 text-border">·</span>
              {p.name}
              <br />
              认领码 <span className="font-num tracking-[0.2em] text-gold">{p.claimCode}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground/70">
          商家端新建档案后，对应的凭证会出现在这里。
        </p>
      </aside>
    </div>
  );
}
