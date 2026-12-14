import type { ReactNode } from "react";

/**
 * A narrow column in the middle of the window, for the login and register
 * cards. The subtracted height is the app shell's padding, plus its top bar on
 * phones and upright tablets, so the page doesn't scroll when the content fits.
 */
export function CenteredPage({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-[calc(100svh-6.5rem)] items-center justify-center desktop:min-h-[calc(100svh-3rem)]">
      <div className="w-full max-w-sm">{children}</div>
    </div>
  );
}
