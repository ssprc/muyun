import { Link } from "react-router";
import type { Piece } from "@/data/pieces";

export default function PieceCard({
  piece,
  index = 0,
}: {
  piece: Piece;
  index?: number;
}) {
  return (
    <Link
      to={`/piece/${piece.id}`}
      className="rise-in group block rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
      style={{ animationDelay: `${index * 70}ms` }}
    >
      <div className="aspect-square overflow-hidden rounded-lg border border-border/60 bg-card">
        <img
          src={piece.image}
          alt={piece.name}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
        />
      </div>
      <div className="mt-3 space-y-0.5 px-0.5">
        <p className="font-num text-[11px] text-gold">No. {piece.no}</p>
        <h3 className="font-display text-[15px] font-medium leading-snug">
          {piece.name}
        </h3>
        <p className="text-xs text-muted-foreground">
          {piece.material} · {piece.series}
        </p>
      </div>
    </Link>
  );
}
