import { Landmark, QrCode, UserRound } from "lucide-react";
import { NavLink } from "react-router";

const tabs = [
  { to: "/", label: "展馆", icon: Landmark },
  { to: "/claim", label: "认领", icon: QrCode },
  { to: "/profile", label: "我的", icon: UserRound },
];

export default function BottomNav() {
  return (
    <nav
      aria-label="主导航"
      className="border-t border-border/70 bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <div className="grid grid-cols-3">
        {tabs.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={({ isActive }) =>
              `group relative flex min-h-[60px] flex-col items-center justify-center gap-1 transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary ${
                isActive
                  ? "text-gold"
                  : "text-muted-foreground hover:text-secondary-foreground"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={`absolute top-0 h-px w-8 bg-primary transition-opacity duration-200 ${
                    isActive ? "opacity-100" : "opacity-0"
                  }`}
                />
                <Icon className="size-5" strokeWidth={1.6} />
                <span className="text-[11px] tracking-[0.2em]">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
