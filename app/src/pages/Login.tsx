import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { useApp } from "@/store/AppContext";

export default function Login() {
  const { user, login } = useApp();
  const navigate = useNavigate();
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (user) navigate("/", { replace: true });
  }, [user, navigate]);

  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current);
    },
    [],
  );

  const phoneValid = /^1\d{10}$/.test(phone);

  const sendCode = () => {
    if (!phoneValid) {
      setError("请输入 11 位手机号");
      return;
    }
    setError("");
    setCountdown(60);
    timerRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          if (timerRef.current) clearInterval(timerRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneValid) {
      setError("请输入 11 位手机号");
      return;
    }
    if (code.trim().length < 4) {
      setError("请输入至少 4 位验证码（演示版任意填写）");
      return;
    }
    setError("");
    setSubmitting(true);
    // 模拟认证请求
    setTimeout(() => {
      login(phone);
      navigate("/", { replace: true });
    }, 700);
  };

  return (
    <div className="page-enter relative flex min-h-dvh flex-col lg:min-h-full">
      {/* 木纹背景 */}
      <div className="absolute inset-0 overflow-hidden">
        <img
          src="/images/grain-macro.jpg"
          alt=""
          aria-hidden
          className="h-full w-full object-cover opacity-70"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-background/30 via-background/55 to-background" />
      </div>

      <div className="relative flex flex-1 flex-col px-8 pb-10 pt-20">
        <header className="rise-in">
          <p className="font-num text-[11px] uppercase tracking-[0.45em] text-gold">
            Wuxiang Archive
          </p>
          <h1 className="font-display mt-5 text-6xl font-semibold tracking-widest-cn">
            物相
          </h1>
          <p className="font-display mt-5 text-base leading-relaxed text-secondary-foreground">
            一物一相，一件一档。
          </p>
          <p className="mt-2 text-[13px] text-muted-foreground">
            登录，走进你的私人展馆。
          </p>
        </header>

        <form
          onSubmit={submit}
          className="rise-in mt-auto space-y-5 pt-16"
          style={{ animationDelay: "120ms" }}
          noValidate
        >
          <div>
            <label
              htmlFor="phone"
              className="mb-2 block text-xs tracking-[0.25em] text-muted-foreground"
            >
              手机号
            </label>
            <input
              id="phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              maxLength={11}
              placeholder="请输入 11 位手机号"
              value={phone}
              onChange={(e) =>
                setPhone(e.target.value.replace(/\D/g, "").slice(0, 11))
              }
              className="h-12 w-full rounded-md border border-input bg-card/70 px-4 font-num text-base tracking-[0.15em] text-foreground placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div>
            <label
              htmlFor="code"
              className="mb-2 block text-xs tracking-[0.25em] text-muted-foreground"
            >
              验证码
            </label>
            <div className="flex gap-3">
              <input
                id="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="任意 4 位数字"
                value={code}
                onChange={(e) =>
                  setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                className="h-12 min-w-0 flex-1 rounded-md border border-input bg-card/70 px-4 font-num text-base tracking-[0.3em] text-foreground placeholder:font-sans placeholder:text-sm placeholder:tracking-normal placeholder:text-muted-foreground/60 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <button
                type="button"
                onClick={sendCode}
                disabled={countdown > 0}
                className="h-12 shrink-0 rounded-md border border-primary/50 px-3 text-[13px] text-gold transition-colors duration-200 hover:bg-accent disabled:cursor-not-allowed disabled:border-border disabled:text-muted-foreground focus-visible:outline-2 focus-visible:outline-primary"
              >
                {countdown > 0 ? `${countdown}s 后重发` : "获取验证码"}
              </button>
            </div>
          </div>

          <div className="min-h-5" aria-live="polite">
            {error && <p className="text-[13px] text-destructive">{error}</p>}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary font-display text-base font-medium tracking-[0.3em] text-primary-foreground transition-all duration-200 hover:brightness-110 active:scale-[0.99] disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {submitting ? (
              <LoaderCircle className="size-5 animate-spin" />
            ) : (
              <>
                进入展馆
                <ArrowRight className="size-4" strokeWidth={1.8} />
              </>
            )}
          </button>

          <p className="text-center text-xs leading-relaxed text-muted-foreground/80">
            演示版本 · 验证码不发送，任意填写即可
          </p>
        </form>
      </div>
    </div>
  );
}
