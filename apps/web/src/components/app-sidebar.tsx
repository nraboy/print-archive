import {
  Bookmark,
  ChartColumn,
  FolderTree,
  LayoutDashboard,
  Library,
  Lock,
  Tags,
  Trash2,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { ComponentProps } from "react";
import { Link, useLocation } from "react-router";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useCurrentUser } from "@/lib/auth";
import { APP_VERSION } from "@/lib/version";
import { AppIcon } from "./app-icon";
import { ModeToggle } from "./mode-toggle";
import { NavUser } from "./nav-user";

interface NavItem {
  title: string;
  to: string;
  icon: LucideIcon;
  isActive: (pathname: string) => boolean;
}

const BROWSE: NavItem = {
  title: "Projects",
  to: "/",
  icon: Library,
  // Project pages, the "new project" form included, belong to the library.
  isActive: (p) => p === "/" || p.startsWith("/projects/"),
};

const DASHBOARD: NavItem = {
  title: "Dashboard",
  to: "/dashboard",
  icon: LayoutDashboard,
  isActive: (p) => p === "/dashboard",
};

const MEMBER_ITEMS: NavItem[] = [
  {
    title: "Collections",
    to: "/collections",
    icon: Bookmark,
    isActive: (p) => p.startsWith("/collections"),
  },
  {
    title: "Trash",
    to: "/trash",
    icon: Trash2,
    isActive: (p) => p === "/trash",
  },
];

const ADMIN_ITEMS: NavItem[] = [
  {
    title: "Admin Dashboard",
    to: "/admin",
    icon: ChartColumn,
    isActive: (p) => p === "/admin",
  },
  {
    title: "Users",
    to: "/admin/users",
    icon: Users,
    isActive: (p) => p.startsWith("/admin/users"),
  },
  {
    title: "Categories",
    to: "/admin/categories",
    icon: FolderTree,
    isActive: (p) => p.startsWith("/admin/categories"),
  },
  {
    title: "Tags",
    to: "/admin/tags",
    icon: Tags,
    isActive: (p) => p.startsWith("/admin/tags"),
  },
  {
    title: "All Trash",
    to: "/admin/trash",
    icon: Trash2,
    isActive: (p) => p === "/admin/trash",
  },
];

const ACCOUNT_ITEMS: NavItem[] = [
  {
    title: "Security",
    to: "/account",
    icon: Lock,
    isActive: (p) => p === "/account",
  },
];

/**
 * The app's navigation: always open on desktop (never collapses), a drawer on
 * small screens. Everyday items sit in one unlabeled group; signed-in users
 * also get an "Account" group, and the admin an "Admin" group before it.
 */
export function AppSidebar(props: ComponentProps<typeof Sidebar>) {
  const { data: user } = useCurrentUser();
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();
  const close = () => setOpenMobile(false);

  const items = user ? [DASHBOARD, BROWSE, ...MEMBER_ITEMS] : [BROWSE];

  const menu = (list: NavItem[]) => (
    <SidebarMenu>
      {list.map((item) => {
        const active = item.isActive(pathname);
        return (
          <SidebarMenuItem key={item.to}>
            <SidebarMenuButton
              asChild
              isActive={active}
              // Slightly larger than shadcn's default (h-8, text-sm, 16px icons).
              className="h-9 gap-2.5 text-[15px] [&>svg]:size-4.5"
            >
              <Link
                to={item.to}
                onClick={close}
                aria-current={active ? "page" : undefined}
              >
                <item.icon aria-hidden />
                <span>{item.title}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );

  return (
    <Sidebar {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link to="/" onClick={close}>
                <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                  <AppIcon className="size-5.5" />
                </div>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-semibold">Print Archive</span>
                  <span className="text-muted-foreground truncate text-xs">
                    3D print library
                  </span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Main" className="contents">
          {/* Everyday items need no heading; only the admin's get one. */}
          <SidebarGroup>{menu(items)}</SidebarGroup>
          {user?.role === "admin" && (
            <SidebarGroup>
              <SidebarGroupLabel className="tracking-wide uppercase">
                Admin
              </SidebarGroupLabel>
              {menu(ADMIN_ITEMS)}
            </SidebarGroup>
          )}
          {user && (
            <SidebarGroup>
              <SidebarGroupLabel className="tracking-wide uppercase">
                Account
              </SidebarGroupLabel>
              {menu(ACCOUNT_ITEMS)}
            </SidebarGroup>
          )}
        </nav>
      </SidebarContent>
      <SidebarFooter className="gap-0">
        <div className="flex items-center justify-between px-2 pb-1">
          <Link
            to="/about"
            onClick={close}
            aria-current={pathname === "/about" ? "page" : undefined}
            aria-label={`VER ${APP_VERSION}, about Print Archive`}
            title="About Print Archive"
            className="text-muted-foreground hover:text-foreground focus-visible:ring-sidebar-ring rounded-sm text-xs underline-offset-4 outline-none hover:underline focus-visible:ring-2"
          >
            VER {APP_VERSION}
          </Link>
          <ModeToggle />
        </div>
        <div className="border-t p-2">
          <NavUser onNavigate={close} />
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
