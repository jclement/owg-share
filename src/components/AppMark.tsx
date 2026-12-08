import { Share2 } from "lucide-react";

/** The app's tile: the share glyph on the mint accent. */
export function AppMark({ size = 26 }: { size?: number }) {
  return (
    <span
      className="inline-flex items-center justify-center bg-accent text-accent-ink shrink-0"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.27) }}
      aria-hidden="true"
    >
      <Share2 size={Math.round(size * 0.6)} strokeWidth={2.2} />
    </span>
  );
}
