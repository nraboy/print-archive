import { useEffect } from "react";
import {
  Link,
  NavigationType,
  Outlet,
  useLocation,
  useNavigationType,
} from "react-router";
import { ErrorBoundary } from "@/components/error-boundary";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/use-mobile";
import { AppIcon } from "./app-icon";
import { AppSidebar } from "./app-sidebar";

export function AppShell() {
  const isMobile = useIsMobile();
  const { pathname } = useLocation();
  const navigationType = useNavigationType();

  // A new page starts at the top. Back/forward (POP) keeps the browser's own
  // scroll restoration.
  useEffect(() => {
    if (navigationType !== NavigationType.Pop) window.scrollTo(0, 0);
  }, [pathname, navigationType]);

  return (
    <SidebarProvider>
      {/* Fixed open on desktop; otherwise a drawer behind the menu button. */}
      <AppSidebar
        collapsible={isMobile ? "offcanvas" : "none"}
        className={isMobile ? undefined : "sticky top-0 h-svh border-r"}
      />
      <SidebarInset className="bg-canvas">
        {isMobile && (
          <header className="bg-background/95 sticky top-0 z-10 flex h-14 items-center gap-2 border-b px-4 backdrop-blur">
            <SidebarTrigger aria-label="Open menu" />
            <Link to="/" className="flex items-center gap-2 font-semibold">
              <AppIcon className="size-6" />
              Print Archive
            </Link>
          </header>
        )}
        <div className="mx-auto w-full max-w-7xl flex-1 px-4 pt-4 pb-8 md:px-8">
          {/* Keeps the sidebar, so another page can still be opened. */}
          <ErrorBoundary resetKey={pathname}>
            <Outlet />
          </ErrorBoundary>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
