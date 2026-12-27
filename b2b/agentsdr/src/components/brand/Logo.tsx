import { cn } from "@/utils/cn";
import { brandDisplayClass } from "./font";
import { Mascot } from "./Mascot";
import type { MascotCycle } from "./mascotFrames";

/**
 * The FieldDeal logo — the one source for the app chrome and the login
 * screen. The mascot's pixels live in ./mascotFrames.ts; the favicon
 * (src/app/icon.svg, apple-icon.png) and the recorder extension's icons are
 * this same tile drawn as static files; change them together.
 */

/** The icon tile's corner radius. */
export const ICON_RADIUS = "14%";

/** How a logo's mascot moves: a walk cycle, looping or only while its `.group` is hovered. */
export type Walk = { walk?: MascotCycle; walkOn?: "always" | "hover" };

/**
 * Shade, the mascot, on a glass app tile. `small` trims the glow for header
 * and footer sizes, where the headline's halo would read as a blur. `walk`
 * animates it (see Mascot); without it the tile is the still logo.
 */
export function AppIcon({ className }: { className?: string; small?: boolean } & Walk) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- one small file, the same for everyone
    <img src="/brand.svg" alt="" className={cn("inline-block shrink-0 select-none", className)} />
  );
}

/** The mascot alone, standing, in currentColor: the mark without its tile. */
export function AgentMark({ className }: { className?: string }) {
  return <Mascot className={className} />;
}

/**
 * Tile and name together. The name takes the surrounding text colour, so
 * it follows the theme; pass a colour in `className` on fixed backgrounds.
 */
export function Logo({
  className,
  iconClassName = "size-7",
  textClassName = "text-[19px]",
  walk,
  walkOn,
}: {
  className?: string;
  iconClassName?: string;
  textClassName?: string;
} & Walk) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <AppIcon small className={iconClassName} walk={walk} walkOn={walkOn} />
      <span className={cn(brandDisplayClass, "leading-none tracking-[-0.025em]", textClassName)}>FieldDeal</span>
    </span>
  );
}
