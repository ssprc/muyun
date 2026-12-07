import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { ArrowRight, LoaderCircle, LockKeyhole } from "lucide-react";
import { useApp } from "@/store/AppContext";

// 演示商家凭证：生产环境由服务端管理员白名单替代
export const ADMIN_ACCOUNT = "admin";
export const ADMIN_PASSWORD = "admin888";

const inputCls =
  "h-12 w-full rounded-md border border-input bg-card/70 px-4 text-[15px] text-foreground placeholder:text-sm placeholder:text-muted-foreground/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";
const labelCls = "mb-2 block text-xs tracking-[0.25em] text-muted-foreground";

export default function AdminLogin() {
  const { adminLogin } = useApp();
  const navigate = useNavigate();
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!account.trim() || !password) {
      setError("请输入商家账号与密码");
      return;
    }
    setError("");
    setSubmitting(true);
    // 模拟服务端鉴权
    setTimeout(() => {
      setSubmitting(false);
      if (account.trim() !== ADMIN_ACCOUNT || password !== ADMIN_PASSWORD) {
        setError("账号或密码不正确");
        return;
      }
      adminLogin(account.trim());
      navigate("/admin", { replace: true });
    }, 600);
  };

  return (
    <div className="page-enter relative flex min-h-dvh flex-col px-8 pb-10 pt-20 lg:min-h-full">
      <header className="rise-in">
        <p className="font-num text-[11px] uppercase tracking-[0.45em] text-gold">
          Merchant Access
        </p>
        <h1 className="font-display mt-5 text-4xl font-semibold tracking-widest-cn">
          商家通道
        </h1>
        <p className="mt-4 flex items-center gap-2 text-[13px] text-muted-foreground">
          <LockKeyhole className="size-3.5 text-gold" strokeWidth={1.6} />
          仅限品牌主理人登录，与买家账号互不相通
        </p>
        <div className="gold-hairline mt-8" />
      </header>

      <form onSubmit={submit} className="rise-in mt-10 space-y-5" style={{ animationDelay: "120ms" }} noValidate>
        <div>
          <label htmlFor="admin-account" className={labelCls}>商家账号</label>
          <input
            id="admin-account"
            className={inputCls}
            placeholder="请输入商家账号"
            autoComplete="username"
            value={account}
            onChange={(e) => setAccount(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="admin-password" className={labelCls}>密码</label>
          <input
            id="admin-password"
            type="password"
            className={inputCls}
            placeholder="请输入密码"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <div className="min-h-5" aria-live="polite">
          {error && <p className="text-[13px] text-destructive">{error}</p>}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary font-display text-base tracking-[0.3em] text-primary-foreground transition-all duration-200 hover:brightness-110 active:scale-[0.99] disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {submitting ? (
            <LoaderCircle className="size-5 animate-spin" />
          ) : (
            <>
              进入工作台
              <ArrowRight className="size-4" strokeWidth={1.8} />
            </>
          )}
        </button>
      </form>

      <aside className="mt-8 rounded-lg border border-dashed border-primary/30 bg-accent/30 p-4 text-[13px] leading-relaxed text-muted-foreground">
        演示账号 <span className="font-num text-foreground">admin</span>，密码{" "}
        <span className="font-num text-foreground">admin888</span>。
        <br />
        生产环境中，商家身份由服务端白名单校验。
      </aside>

      <div className="mt-auto pt-10 text-center">
        <Link
          to="/"
          className="text-[13px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          返回买家端 →
        </Link>
      </div>
    </div>
  );
}
