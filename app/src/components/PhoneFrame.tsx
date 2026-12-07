import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "react-router";
import BottomNav from "./BottomNav";

/**
 * 移动端：全屏 App。
 * 桌面端：左侧品牌陈列，右侧手机画幅。
 */
export default function PhoneFrame({ children }: { children: ReactNode }) {
  const location = useLocation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const isDetail =
    location.pathname.startsWith("/piece/") ||
    location.pathname.startsWith("/admin") ||
    location.pathname === "/login";

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [location.pathname]);

  return (
    <div className="surface-grain min-h-dvh bg-background lg:flex lg:items-center lg:justify-center lg:gap-24 lg:px-12 lg:py-10">
      {/* 桌面端品牌区 */}
      <aside className="hidden max-w-sm lg:block">
        <p className="font-num text-xs uppercase tracking-[0.5em] text-gold">
          Wuxiang Archive
        </p>
        <h1 className="font-display mt-6 text-7xl font-semibold leading-tight tracking-widest-cn">
          物相
        </h1>
        <div className="gold-hairline mt-8 w-40" />
        <p className="font-display mt-8 text-xl leading-relaxed text-secondary-foreground">
          一物一相，一件一档。
        </p>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          每一件木作都有专属的数字档案。
          <br />
          认领之后，它便在你的私人展馆里常住。
        </p>
        <p className="font-num mt-16 text-xs tracking-[0.3em] text-muted-foreground/70">
          EST. 2026 · HANDCRAFTED IN WOOD
        </p>
      </aside>

      {/* 手机画幅 */}
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[420px] flex-col overflow-hidden bg-background lg:mx-0 lg:h-[880px] lg:max-h-[94vh] lg:min-h-0 lg:rounded-[2.2rem] lg:border lg:border-border/80 lg:shadow-[0_40px_120px_-20px_rgba(0,0,0,0.85)]">
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto overscroll-contain"
        >
          {children}
        </div>
        {!isDetail && <BottomNav />}
      </div>
    </div>
  );
}
