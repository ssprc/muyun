import { useState } from "react";
import { useNavigate } from "react-router";
import { Check, LogOut, Pencil } from "lucide-react";
import { useApp } from "@/store/AppContext";
import Seal from "@/components/Seal";

export default function Profile() {
  const { user, claimedIds, claimedDates, allPieces, logout, rename } = useApp();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const collected = allPieces.filter((p) => claimedIds.includes(p.id));
  const firstDate = collected
    .map((p) => claimedDates[p.id] ?? p.claimedAt)
    .filter(Boolean)
    .sort()[0];

  const saveName = () => {
    if (draft.trim()) rename(draft.trim().slice(0, 12));
    setEditing(false);
  };

  return (
    <div className="page-enter px-6 pb-12 pt-12">
      <header>
        <p className="font-num text-[11px] uppercase tracking-[0.4em] text-gold">
          Collector
        </p>
        <h1 className="font-display mt-4 text-3xl font-semibold tracking-widest-cn">
          我的
        </h1>
        <div className="gold-hairline mt-6" />
      </header>

      {/* 藏家卡 */}
      <section className="mt-8 rounded-xl border border-border/70 bg-card/60 p-6">
        <div className="flex items-start justify-between">
          <div>
            {editing ? (
              <div className="flex items-center gap-2">
                <input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && saveName()}
                  maxLength={12}
                  aria-label="藏家署名"
                  className="h-10 w-36 rounded-md border border-input bg-background px-3 font-display text-lg focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <button
                  type="button"
                  onClick={saveName}
                  aria-label="保存署名"
                  className="flex size-10 items-center justify-center rounded-md border border-primary/50 text-gold transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <Check className="size-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setDraft(user?.name ?? "");
                  setEditing(true);
                }}
                className="group flex items-center gap-2 rounded focus-visible:outline-2 focus-visible:outline-primary"
                aria-label="修改藏家署名"
              >
                <span className="font-display text-2xl font-semibold">
                  {user?.name ?? "木友"}
                </span>
                <Pencil className="size-3.5 text-muted-foreground transition-colors group-hover:text-gold" strokeWidth={1.6} />
              </button>
            )}
            <p className="font-num mt-2 text-[13px] tracking-[0.15em] text-muted-foreground">
              {user?.phone.replace(/(\d{3})\d{4}(\d{4})/, "$1 **** $2")}
            </p>
          </div>
          <Seal className="size-14 text-base" />
        </div>
        <div className="mt-6 grid grid-cols-2 gap-4 border-t border-border/60 pt-5">
          <div>
            <p className="font-num text-3xl text-gold">{collected.length}</p>
            <p className="mt-1 text-xs text-muted-foreground">典藏（件）</p>
          </div>
          <div>
            <p className="font-num text-lg pt-1.5 text-foreground/90">
              {firstDate ?? "—"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">首次入藏</p>
          </div>
        </div>
      </section>

      {/* 关于 */}
      <section className="mt-8">
        <h2 className="font-display text-lg tracking-[0.25em]">关于物相</h2>
        <p className="mt-3 text-[13px] leading-[1.9] text-muted-foreground">
          一物一相，一件一档。每件木作在离开发货台前都会留下专属档案：
          编号、纹理影像、材质与工艺。认领之后，档案随你常住，
          作品的故事也有了去处。
        </p>
      </section>

      <section className="mt-8 rounded-lg border border-border/60 p-4">
        <p className="text-xs leading-relaxed text-muted-foreground">
          当前为前端演示版：登录与认领数据仅保存在本机浏览器，
          清除浏览器数据后会重置，不会上传服务器。
        </p>
      </section>

      <button
        type="button"
        onClick={() => {
          logout();
          navigate("/login", { replace: true });
        }}
        className="mt-10 flex h-12 w-full items-center justify-center gap-2 rounded-md border border-border text-sm tracking-[0.25em] text-muted-foreground transition-colors duration-200 hover:border-destructive/60 hover:text-destructive focus-visible:outline-2 focus-visible:outline-primary"
      >
        <LogOut className="size-4" strokeWidth={1.6} />
        退出登录
      </button>
    </div>
  );
}
