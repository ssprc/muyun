import { useRef, useState } from "react";
import { Link } from "react-router";
import { ArrowLeft, Camera, Check, ImagePlus, LoaderCircle } from "lucide-react";
import { useApp } from "@/store/AppContext";
import { compressImage } from "@/lib/image";
import type { Piece } from "@/data/pieces";

const inputCls =
  "h-12 w-full rounded-md border border-input bg-card/70 px-4 text-[15px] text-foreground placeholder:text-sm placeholder:text-muted-foreground/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";
const labelCls = "mb-2 block text-xs tracking-[0.25em] text-muted-foreground";

export default function AdminNew() {
  const { addPiece } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);

  const [image, setImage] = useState<string>("");
  const [imageBusy, setImageBusy] = useState(false);
  const [form, setForm] = useState({
    name: "",
    series: "",
    material: "",
    size: "",
    weight: "",
    craft: "",
    highlight: "",
    story: "",
  });
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Piece | null>(null);

  const set = (key: keyof typeof form) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => setForm((prev) => ({ ...prev, [key]: e.target.value }));

  const pickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageBusy(true);
    setError("");
    try {
      setImage(await compressImage(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : "图片处理失败");
    } finally {
      setImageBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!image) return setError("请上传一张此件的档案标准照");
    if (!form.name.trim()) return setError("请填写藏品名称");
    if (!form.material.trim()) return setError("请填写材质（木种）");
    if (!form.highlight.trim()) return setError("请写一句此件的亮点");
    setError("");
    const piece = addPiece({
      name: form.name.trim(),
      series: form.series.trim() || "独立件",
      material: form.material.trim(),
      size: form.size.trim() || "—",
      weight: form.weight.trim() || "—",
      craft: form.craft.trim() || "手工制作",
      highlight: form.highlight.trim(),
      story: form.story.trim() || form.highlight.trim(),
      image,
    });
    setSaved(piece);
  };

  /* 保存成功：档案卡凭证 */
  if (saved) {
    return (
      <div className="page-enter flex min-h-dvh flex-col items-center px-8 pb-12 pt-12 lg:min-h-full">
        <p className="font-num text-[11px] uppercase tracking-[0.45em] text-gold">
          Archive Created
        </p>
        <h1 className="font-display mt-4 text-3xl font-semibold tracking-widest-cn">
          档案已建立
        </h1>

        <div className="rise-in mt-8 w-full rounded-xl border border-primary/30 bg-card/60 p-6">
          <div className="flex items-center gap-4">
            <img
              src={saved.image}
              alt={saved.name}
              className="size-20 rounded-lg border border-border/60 object-cover"
            />
            <div>
              <p className="font-display text-lg">{saved.name}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {saved.material} · {saved.series}
              </p>
            </div>
          </div>
          <div className="my-5 gold-hairline" />
          <div className="grid grid-cols-2 gap-4 text-center">
            <div>
              <p className="text-xs tracking-[0.25em] text-muted-foreground">档案编号</p>
              <p className="font-num mt-2 text-2xl text-gold">No. {saved.no}</p>
            </div>
            <div>
              <p className="text-xs tracking-[0.25em] text-muted-foreground">认领码</p>
              <p className="font-num mt-2 text-2xl tracking-[0.2em] text-gold">
                {saved.claimCode}
              </p>
            </div>
          </div>
        </div>

        <p className="mt-6 text-center text-[13px] leading-relaxed text-muted-foreground">
          把编号与认领码印在随货档案卡上。
          <br />
          买家认领后，这份档案会显示为「已收藏」。
        </p>

        <div className="mt-auto w-full space-y-3 pt-10">
          <Link
            to="/admin"
            className="flex h-12 w-full items-center justify-center gap-2 rounded-md bg-primary font-display text-base tracking-[0.25em] text-primary-foreground transition-all duration-200 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <Check className="size-4" strokeWidth={1.8} />
            返回工作台
          </Link>
          <button
            type="button"
            onClick={() => {
              setSaved(null);
              setImage("");
              setForm({ name: "", series: "", material: "", size: "", weight: "", craft: "", highlight: "", story: "" });
            }}
            className="h-11 w-full text-[13px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            再录一件
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-enter px-6 pb-12 pt-10">
      <header>
        <Link
          to="/admin"
          className="inline-flex min-h-[44px] items-center gap-2 text-[13px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <ArrowLeft className="size-4" strokeWidth={1.6} />
          返回工作台
        </Link>
        <h1 className="font-display mt-4 text-3xl font-semibold tracking-widest-cn">
          新建档案
        </h1>
        <p className="mt-3 text-[13px] text-muted-foreground">
          编号与认领码保存后自动生成
        </p>
        <div className="gold-hairline mt-6" />
      </header>

      {/* 拍照指引 */}
      <aside className="mt-6 rounded-lg border border-border/70 bg-accent/30 p-4">
        <p className="flex items-center gap-2 text-[13px] text-gold">
          <Camera className="size-4" strokeWidth={1.6} />
          档案标准照规范
        </p>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          黑色底 · 单顶光 · 深色哑面 · 45° 俯拍。
          与展馆现有照片保持同一风格，一物一相，纹理清晰。
        </p>
      </aside>

      <form onSubmit={submit} className="mt-7 space-y-5" noValidate>
        {/* 照片 */}
        <div>
          <span className={labelCls}>档案照片 *</span>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={pickImage}
            aria-label="上传档案照片"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border border-dashed border-input bg-card/50 transition-colors hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-primary"
          >
            {image ? (
              <>
                <img src={image} alt="档案照片预览" className="h-full w-full object-cover" />
                <span className="absolute bottom-3 rounded-sm bg-background/70 px-3 py-1 text-xs text-gold backdrop-blur-sm">
                  点击更换照片
                </span>
              </>
            ) : (
              <span className="flex flex-col items-center gap-3 text-muted-foreground">
                {imageBusy ? (
                  <LoaderCircle className="size-7 animate-spin text-gold" />
                ) : (
                  <ImagePlus className="size-7 text-gold" strokeWidth={1.4} />
                )}
                <span className="text-[13px]">
                  {imageBusy ? "处理照片中…" : "上传此件的标准照"}
                </span>
              </span>
            )}
          </button>
        </div>

        <div>
          <label htmlFor="f-name" className={labelCls}>藏品名称 *</label>
          <input id="f-name" className={inputCls} placeholder="如：叶形杯垫 · 凝香" value={form.name} onChange={set("name")} maxLength={20} />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="f-series" className={labelCls}>系列</label>
            <input id="f-series" className={inputCls} placeholder="如：叶系列" value={form.series} onChange={set("series")} maxLength={12} />
          </div>
          <div>
            <label htmlFor="f-material" className={labelCls}>材质 *</label>
            <input id="f-material" className={inputCls} placeholder="如：大红酸枝" value={form.material} onChange={set("material")} maxLength={12} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="f-size" className={labelCls}>尺寸</label>
            <input id="f-size" className={inputCls} placeholder="长 × 宽 × 厚" value={form.size} onChange={set("size")} maxLength={24} />
          </div>
          <div>
            <label htmlFor="f-weight" className={labelCls}>重量</label>
            <input id="f-weight" className={inputCls} placeholder="如：68 g" value={form.weight} onChange={set("weight")} maxLength={12} />
          </div>
        </div>

        <div>
          <label htmlFor="f-craft" className={labelCls}>工艺</label>
          <input id="f-craft" className={inputCls} placeholder="开料、雕刻、打磨、上蜡方式" value={form.craft} onChange={set("craft")} maxLength={40} />
        </div>

        <div>
          <label htmlFor="f-highlight" className={labelCls}>一句亮点 *</label>
          <input id="f-highlight" className={inputCls} placeholder="如：红金双色，分界自然" value={form.highlight} onChange={set("highlight")} maxLength={40} />
        </div>

        <div>
          <label htmlFor="f-story" className={labelCls}>物语</label>
          <textarea
            id="f-story"
            rows={4}
            placeholder="这件作品的故事、用料、设计心思（选填）"
            value={form.story}
            onChange={set("story")}
            maxLength={300}
            className="w-full resize-none rounded-md border border-input bg-card/70 p-4 text-[15px] leading-relaxed text-foreground placeholder:text-sm placeholder:text-muted-foreground/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>

        <div className="min-h-5" aria-live="polite">
          {error && <p className="text-[13px] text-destructive">{error}</p>}
        </div>

        <button
          type="submit"
          disabled={imageBusy}
          className="flex h-12 w-full items-center justify-center rounded-md bg-primary font-display text-base tracking-[0.3em] text-primary-foreground transition-all duration-200 hover:brightness-110 active:scale-[0.99] disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          保存并生成档案卡
        </button>
      </form>
    </div>
  );
}
