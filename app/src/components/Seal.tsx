import { cn } from "@/lib/utils";

/** 「物相典藏」方印 */
export default function Seal({
  className,
  animated = false,
}: {
  className?: string;
  animated?: boolean;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "grid size-16 rotate-[-12deg] grid-cols-2 place-items-center rounded-[5px] border-[1.5px] border-primary/80 p-1 font-display text-lg font-semibold leading-none text-gold",
        animated && "seal-stamp",
        className,
      )}
    >
      <span>物</span>
      <span>相</span>
      <span>典</span>
      <span>藏</span>
    </div>
  );
}
