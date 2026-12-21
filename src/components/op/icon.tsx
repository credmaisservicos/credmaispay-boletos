import { ICON_PATHS } from "./icon-paths";

/** Prototype icon: fixed SVG paths from icon-paths.ts (trusted constants, never user data). */
export function Icon({ name, size = 17 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] ?? ICON_PATHS.file }} />;
}
