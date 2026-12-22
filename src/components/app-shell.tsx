"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarBlank,
  Moon,
  SidebarSimple,
  SignOut,
  Sun,
  Wallet,
} from "@phosphor-icons/react";
import { useTheme } from "next-themes";
import { useLocale } from "./providers";
import { cn } from "@/lib/utils";

interface AppShellProps {
  children: React.ReactNode;
  onDisconnect: () => Promise<void> | void;
}

const SIDEBAR_STORAGE_KEY = "cadence_sidebar_collapsed";

export function AppShell({ children, onDisconnect }: AppShellProps) {
  const pathname = usePathname();
  const { locale, setLocale, t } = useLocale();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
    try {
      const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (saved === "1") setCollapsed(true);
    } catch {
      // Ignore storage error
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  const navItems = [
    {
      href: "/",
      label: t.navCalendar,
      active: pathname === "/",
      icon: CalendarBlank,
    },
    {
      href: "/money",
      label: t.navMoney,
      active: pathname?.startsWith("/money") ?? false,
      icon: Wallet,
    },
  ];

  return (
    <div className="min-h-screen flex bg-canvas text-ink">
      {/* Desktop collapsible sidebar */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          "hidden md:flex flex-col shrink-0 sticky top-0 h-screen border-r border-border bg-surface transition-[width] duration-200 ease-out select-none z-30",
          collapsed ? "w-16" : "w-56"
        )}
      >
        <div
          className={cn(
            "h-14 border-b border-border flex items-center shrink-0",
            collapsed ? "justify-center px-2" : "justify-between px-3.5"
          )}
        >
          <Link
            href="/"
            className="flex items-center gap-2.5 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-md"
          >
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-canvas text-ink">
              <CalendarBlank size={17} weight="bold" />
            </span>
            {!collapsed && (
              <span className="font-serif text-lg font-medium tracking-tight truncate">
                {t.appName}
              </span>
            )}
          </Link>

          {!collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={t.sidebarCollapse}
              title={t.sidebarCollapse}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-surface-subtle hover:text-ink transition-colors cursor-pointer"
            >
              <SidebarSimple size={17} weight="bold" />
            </button>
          )}
        </div>

        <nav className="flex-1 p-2.5 flex flex-col gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={collapsed ? item.label : undefined}
                aria-current={item.active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-md px-2.5 h-10 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  collapsed && "justify-center px-0",
                  item.active
                    ? "bg-surface-subtle text-ink border border-border"
                    : "text-ink-muted border border-transparent hover:bg-surface-subtle/60 hover:text-ink"
                )}
              >
                <Icon
                  size={18}
                  weight={item.active ? "fill" : "bold"}
                  className={cn("shrink-0", item.active ? "text-accent" : "text-ink-muted")}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="p-2.5 border-t border-border flex flex-col gap-1">
          {collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={t.sidebarExpand}
              title={t.sidebarExpand}
              className="flex items-center justify-center h-9 rounded-md text-ink-muted hover:bg-surface-subtle hover:text-ink transition-colors cursor-pointer"
            >
              <SidebarSimple size={17} weight="bold" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setLocale(locale === "id" ? "en" : "id")}
            aria-label={t.toggleLocale}
            title={t.toggleLocale}
            className={cn(
              "flex items-center gap-3 h-9 rounded-md px-2.5 text-xs font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink transition-colors cursor-pointer",
              collapsed && "justify-center px-0"
            )}
          >
            <span className="font-mono font-semibold text-[11px] w-[18px] text-center shrink-0">
              {locale === "id" ? "EN" : "ID"}
            </span>
            {!collapsed && (
              <span>{locale === "id" ? "Switch to English" : "Ganti ke Bahasa"}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            aria-label={t.toggleTheme}
            title={t.toggleTheme}
            className={cn(
              "flex items-center gap-3 h-9 rounded-md px-2.5 text-xs font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink transition-colors cursor-pointer",
              collapsed && "justify-center px-0"
            )}
          >
            {mounted && resolvedTheme === "dark" ? (
              <Sun size={17} weight="bold" className="shrink-0" />
            ) : (
              <Moon size={17} weight="bold" className="shrink-0" />
            )}
            {!collapsed && (
              <span>{mounted && resolvedTheme === "dark" ? t.themeLight : t.themeDark}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => void onDisconnect()}
            aria-label={t.disconnect}
            title={t.disconnect}
            className={cn(
              "flex items-center gap-3 h-9 rounded-md px-2.5 text-xs font-medium text-ink-muted hover:bg-danger-soft hover:text-danger transition-colors cursor-pointer",
              collapsed && "justify-center px-0"
            )}
          >
            <SignOut size={17} weight="bold" className="shrink-0" />
            {!collapsed && <span>{t.disconnect}</span>}
          </button>
        </div>
      </aside>

      {/* Main workspace column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">{children}</div>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-surface/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-2 h-16">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                className={cn(
                  "flex flex-col items-center justify-center gap-1 text-xs font-medium transition-colors",
                  item.active ? "text-ink" : "text-ink-muted"
                )}
              >
                <Icon
                  size={20}
                  weight={item.active ? "fill" : "bold"}
                  className={item.active ? "text-accent" : "text-ink-muted"}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
