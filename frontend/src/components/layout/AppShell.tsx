import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  BarChart3,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  UploadCloud,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { useAuth } from "@/context/auth-context";
import { appConfig } from "@/lib/config";
import { dialogScrimVariants, drawerSlideVariants } from "@/lib/motion";
import { cn } from "@/lib/utils";

const SIDEBAR_COLLAPSED_STORAGE_KEY = "agentica.sidebar.collapsed";

interface Phase1NavItem {
  readonly to: string;
  readonly label: string;
  readonly icon: LucideIcon;
}

/**
 * Phase 1 Active Routes ONLY (`21_Phase1_Agentica_Overrides.md` §5).
 * Unbuilt Phase 2 routes (`Agents`, `Settings`, `Governance`, etc.) are omitted.
 */
const PHASE1_NAV_ITEMS: readonly Phase1NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/upload", label: "Upload", icon: UploadCloud },
  { to: "/results", label: "Results", icon: BarChart3 },
  { to: "/chat", label: "Chat", icon: MessageSquare },
];

function readCollapsedPreference(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AG";
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? "AG").toUpperCase();
  return `${parts[0]?.[0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase();
}

export interface AppShellProps {
  readonly useMock?: boolean;
}

export function AppShell({ useMock = appConfig.useMock }: AppShellProps = {}) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const prefersReducedMotion = useReducedMotion();

  const [collapsed, setCollapsed] = useState<boolean>(() =>
    readCollapsedPreference(),
  );
  const [drawerOpenPathname, setDrawerOpenPathname] = useState<string | null>(
    null,
  );
  const mobileDrawerOpen =
    drawerOpenPathname !== null && drawerOpenPathname === location.pathname;
  const drawerPanelRef = useRef<HTMLElement | null>(null);

  function openMobileDrawer() {
    setDrawerOpenPathname(location.pathname);
  }

  function closeMobileDrawer() {
    setDrawerOpenPathname(null);
  }

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          SIDEBAR_COLLAPSED_STORAGE_KEY,
          String(next),
        );
      } catch {
        // Ignore storage quota/privacy restrictions
      }
      return next;
    });
  }

  // Escape & outside-click dismissal for mobile off-canvas drawer
  useEffect(() => {
    if (!mobileDrawerOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setDrawerOpenPathname(null);
      }
    }

    function handleMouseDown(event: MouseEvent) {
      const target = event.target;
      if (
        drawerPanelRef.current &&
        target instanceof Node &&
        !drawerPanelRef.current.contains(target)
      ) {
        setDrawerOpenPathname(null);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleMouseDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleMouseDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileDrawerOpen]);

  function renderNavLinks(isCollapsedView: boolean) {
    return (
      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto p-3">
        {!isCollapsedView ? (
          <div className="mb-2 px-3 text-xs font-semibold tracking-wider text-fg-inverse-muted uppercase">
            Workspace
          </div>
        ) : (
          <div className="mb-3 border-b border-border-token-dark" />
        )}
        <ul className="flex flex-col gap-1">
          {PHASE1_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const linkElement = (
              <NavLink
                to={item.to}
                aria-label={isCollapsedView ? item.label : undefined}
                className={({ isActive }) =>
                  cn(
                    "group relative flex min-h-11 items-center rounded-md font-sans text-[13px] transition-colors duration-ag-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-dark focus-visible:ring-offset-2 focus-visible:ring-offset-navy-900",
                    isCollapsedView ? "justify-center px-0" : "gap-3 px-3 py-2.5",
                    isActive
                      ? "bg-navy-700 font-semibold text-surface-card"
                      : "font-medium text-fg-inverse-muted hover:bg-navy-800 hover:text-fg-inverse",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="absolute start-0 top-2 bottom-2 w-[3px] bg-gold-500"
                      />
                    ) : null}
                    <Icon
                      aria-hidden="true"
                      strokeWidth={1.75}
                      className={cn(
                        "h-5 w-5 shrink-0",
                        isActive
                          ? "text-fg-gold-accent"
                          : "text-fg-inverse-muted group-hover:text-fg-inverse",
                      )}
                    />
                    {!isCollapsedView ? <span>{item.label}</span> : null}
                  </>
                )}
              </NavLink>
            );

            return (
              <li key={item.to}>
                {isCollapsedView ? (
                  <Tooltip content={item.label} side="end">
                    {linkElement}
                  </Tooltip>
                ) : (
                  linkElement
                )}
              </li>
            );
          })}
        </ul>
      </nav>
    );
  }

  function renderProfileFooter(isCollapsedView: boolean) {
    const displayName = user?.name ?? "Agentica User";
    const displayRole = user?.role ?? "employee";

    return (
      <div
        className={cn(
          "border-t border-border-token-dark px-4 py-3",
          isCollapsedView && "flex flex-col items-center gap-2 px-2",
        )}
      >
        <div
          className={cn(
            "flex items-center gap-3",
            isCollapsedView && "justify-center",
          )}
        >
          <div
            aria-hidden="true"
            className="inline-flex h- w-8 shrink-0 items-center justify-center rounded-full border border-border-token-gold/40 bg-navy-800 font-sans text-xs font-semibold text-fg-inverse"
          >
            {getInitials(displayName)}
          </div>
          {!isCollapsedView ? (
            <div className="min-w-0 flex-1">
              <div className="truncate font-sans text-[13px] font-semibold text-fg-inverse">
                {displayName}
              </div>
              <div className="truncate font-sans text-xs text-fg-inverse-muted capitalize">
                {displayRole}
              </div>
            </div>
          ) : null}
          <Tooltip content="Sign out" side={isCollapsedView ? "end" : "top"}>
            <button
              type="button"
              onClick={logout}
              aria-label="Sign out"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-fg-inverse-muted transition-colors hover:bg-navy-800 hover:text-fg-inverse focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-dark focus-visible:ring-offset-2 focus-visible:ring-offset-navy-900 max-lg:min-h-11 max-lg:min-w-11"
            >
              <LogOut aria-hidden="true" strokeWidth={1.75} className="h-4 w-4" />
            </button>
          </Tooltip>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full bg-surface-app font-sans text-fg-primary">
      {/* First Tab Stop: WCAG 2.2 SC 2.4.1 Skip Navigation */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-70 focus:rounded-md focus:bg-navy-900 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-fg-inverse focus:shadow-ag-md focus:outline-none focus:ring-2 focus:ring-border-token-focus-dark"
      >
        Skip to main content
      </a>

      {/* Persistent Desktop Sidebar (>= 1024px) */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          "sticky top-0 z-30 hidden h-screen shrink-0 flex-col overflow-hidden border-e border-border-token-dark bg-surface-sidebar transition-[width] duration-ag-normal lg:flex",
          collapsed ? "w-sidebar-collapsed" : "w-[240px] xl:w-sidebar",
        )}
      >
        <div
          className={cn(
            "flex h-header shrink-0 items-center border-b border-border-token-dark",
            collapsed ? "justify-center px-2" : "ps-2 pe-2",
          )}
        >
          <Link
            to="/dashboard"
            aria-label="Agentica Dashboard"
            className="inline-flex items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-dark"
          >
            {collapsed ? (
              <img
                src="/assets/logos/logo-symbol.webp"
                alt="Agentica"
                className="h-10 w-auto object-contain"
              />
            ) : (
              <img
                src="/assets/logos/logo-horizontal-dark.png"
                alt="Agentica"
                className="h-12 w-auto max-w-full object-contain"
              />
            )}
          </Link>
        </div>

        {renderNavLinks(collapsed)}

        {!collapsed ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 260 90"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-x-0 bottom-14 h-24 w-full opacity-35"
          >
            <path
              d="M0 72 C65 38, 130 88, 260 44"
              fill="none"
              stroke="var(--ag-color-brand-gold-500)"
              strokeWidth="1.25"
            />
            <path
              d="M0 82 C85 52, 155 92, 260 56"
              fill="none"
              stroke="var(--ag-color-brand-gold-500)"
              strokeWidth="0.75"
              strokeOpacity="0.6"
            />
          </svg>
        ) : null}

        {renderProfileFooter(collapsed)}
      </aside>

      {/* Mobile & Tablet Off-Canvas Sidebar Drawer (< 1024px) */}
      <AnimatePresence>
        {mobileDrawerOpen ? (
          <motion.div
            key="mobile-drawer-scrim"
            variants={prefersReducedMotion ? undefined : dialogScrimVariants}
            initial={prefersReducedMotion ? false : "hidden"}
            animate="visible"
            exit={prefersReducedMotion ? undefined : "exit"}
            className="fixed inset-0 z-50 flex bg-surface-scrim lg:hidden"
          >
            <motion.aside
              ref={drawerPanelRef}
              role="dialog"
              aria-modal="true"
              aria-label="Mobile primary navigation"
              variants={prefersReducedMotion ? undefined : drawerSlideVariants}
              initial={prefersReducedMotion ? false : "hidden"}
              animate="visible"
              exit={prefersReducedMotion ? undefined : "exit"}
              className="flex h-full w-[280px] max-w-[85vw] flex-col border-e border-border-token-dark bg-surface-sidebar"
            >
              <div className="flex h-14 items-center justify-between border-b border-border-token-dark px-4">
                <Link
                  to="/dashboard"
                  onClick={closeMobileDrawer}
                  aria-label="Agentica Dashboard"
                  className="inline-flex items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-dark"
                >
                  <img
                    src="/assets/logos/logo-horizontal-dark.png"
                    alt="Agentica"
                    className="h-10 w-auto object-contain"
                  />
                </Link>
                <button
                  type="button"
                  onClick={closeMobileDrawer}
                  aria-label="Close navigation menu"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-md text-fg-inverse-muted hover:bg-navy-800 hover:text-fg-inverse focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-token-focus-dark"
                >
                  <X aria-hidden="true" strokeWidth={1.75} className="h-5 w-5" />
                </button>
              </div>

              {renderNavLinks(false)}
              {renderProfileFooter(false)}
            </motion.aside>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Main Workspace Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between border-b border-border-token-subtle bg-surface-header px-4 md:h-[60px] md:px-5 lg:h-header lg:px-6 xl:px-8">
          <div className="flex items-center gap-3">
            {/* Mobile & Tablet Drawer Trigger (< 1024px) */}
            <Button
              variant="ghost"
              size="icon-md"
              aria-label="Open navigation menu"
              aria-expanded={mobileDrawerOpen}
              onClick={openMobileDrawer}
              className="lg:hidden"
              leftIcon={<Menu strokeWidth={1.75} className="h-5 w-5" />}
            />

            {/* Desktop Sidebar Collapse Toggle (>= 1024px) */}
            <Tooltip
              content={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              side="bottom"
            >
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-expanded={!collapsed}
                onClick={toggleCollapsed}
                className="hidden lg:inline-flex"
                leftIcon={
                  collapsed ? (
                    <PanelLeftOpen
                      strokeWidth={1.75}
                      className="h-4 w-4 rtl:rotate-180"
                    />
                  ) : (
                    <PanelLeftClose
                      strokeWidth={1.75}
                      className="h-4 w-4 rtl:rotate-180"
                    />
                  )
                }
              />
            </Tooltip>

            <span className="font-sans text-[13px] font-medium text-fg-secondary">
              Enterprise AI Workspace
            </span>
          </div>

          <div className="flex items-center gap-3">
            {useMock ? (
              <Badge variant="warning" role="status" dot>
                Mock data
              </Badge>
            ) : null}
            {user?.department ? (
              <Badge variant="neutral" shape="tag" className="hidden sm:inline-flex">
                Scope: {user.department}
              </Badge>
            ) : null}
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-4 focus:outline-none md:px-5 md:py-5 lg:px-6 lg:py-6 xl:px-8"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
