import { useSyncExternalStore } from "react";

// Narrower than Tailwind's `md`, or a tablet held upright (up to the 11" iPad
// Pro). The `desktop:` variant in index.css is the exact opposite: change both.
const query = "(width < 48rem), (orientation: portrait) and (width <= 834px)";

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(query);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/** True on phones and upright tablets; follows resizes and rotation. */
export function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}
