"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import {
  CalendarBlank,
  ChatCircleText,
  ClockCounterClockwise,
  Moon,
  SidebarSimple,
  SignOut,
  Sun,
  Wallet,
} from "@phosphor-icons/react";
import { useTheme } from "next-themes";
import { useLocale } from "./providers";
import { CadenceLogo } from "./cadence-logo";
import { APPLE_SPRING, APPLE_SPRING_SNAPPY } from "@/lib/springs";
import { cn } from "@/lib/utils";

interface AppShellProps {
  children: React.ReactNode;
  onDisconnect: () => Promise<void> | void;
  lockedViewport?: boolean;
}

const SIDEBAR_STORAGE_KEY = "cadence_sidebar_collapsed";

export function AppShell({ children, onDisconnect, lockedViewport = false }: AppShellProps) {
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
      shortLabel: t.navCalendar,
      active: pathname === "/",
      icon: CalendarBlank,
    },
    {
      href: "/money",
      label: t.navMoney,
      shortLabel: t.navMoney,
      active: pathname?.startsWith("/money") ?? false,
      icon: Wallet,
    },
    {
      href: "/conversations",
      label: t.navAi,
      shortLabel: t.navAiShort,
      active: pathname?.startsWith("/conversations") ?? false,
      icon: ChatCircleText,
    },
    {
      href: "/history",
      label: t.navHistory,
      shortLabel: t.navHistory,
      active: pathname?.startsWith("/history") ?? false,
      icon: ClockCounterClockwise,
    },
  ];

  return (
    <div
      className={cn(
        "flex bg-canvas text-ink",
        lockedViewport ? "h-dvh overflow-hidden" : "min-h-screen"
      )}
    >
      {/* Desktop translucent macOS-style collapsible sidebar */}
      <motion.aside
        aria-label="Primary navigation"
        initial={false}
        animate={{ width: collapsed ? 68 : 232 }}
        transition={APPLE_SPRING}
        className={cn(
          "hidden md:flex flex-col shrink-0 border-r border-border apple-sidebar select-none z-30 overflow-hidden",
          lockedViewport ? "h-full" : "sticky top-0 h-screen"
        )}
      >
        <div
          className={cn(
            "h-14 flex items-center shrink-0 border-b border-border/70",
            collapsed ? "justify-center px-2" : "justify-between px-3.5"
          )}
        >
          <Link
            href="/"
            className="flex items-center gap-2.5 min-w-0 apple-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-lg"
          >
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-border bg-surface text-ink shadow-[0_1px_4px_rgba(0,0,0,0.06)]">
              <CadenceLogo size={20} />
            </span>
            {!collapsed && (
              <span className="text-[17px] font-semibold tracking-[-0.025em] text-ink truncate">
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
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-hover/70 hover:text-ink apple-press cursor-pointer shrink-0"
            >
              <SidebarSimple size={16} weight="bold" />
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
                  "relative isolate flex items-center gap-3 rounded-xl px-2.5 h-10 text-[13.5px] font-medium apple-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  collapsed && "justify-center px-0",
                  item.active ? "text-ink" : "text-ink-muted hover:text-ink"
                )}
              >
                {item.active && (
                  <motion.span
                    layoutId="sidebar-active-pill"
                    transition={APPLE_SPRING_SNAPPY}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl apple-thumb z-0"
                  />
                )}
                <Icon
                  size={18}
                  weight={item.active ? "fill" : "bold"}
                  className={cn(
                    "relative z-10 shrink-0 transition-colors",
                    item.active ? "text-accent" : "text-ink-muted"
                  )}
                />
                {!collapsed && <span className="relative z-10 truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="p-2.5 border-t border-border/70 flex flex-col gap-0.5">
          {collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={t.sidebarExpand}
              title={t.sidebarExpand}
              className="flex items-center justify-center h-9 rounded-xl text-ink-muted hover:bg-surface-hover/70 hover:text-ink apple-press cursor-pointer"
            >
              <SidebarSimple size={16} weight="bold" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setLocale(locale === "id" ? "en" : "id")}
            aria-label={t.toggleLocale}
            title={t.toggleLocale}
            className={cn(
              "flex items-center gap-3 h-9 rounded-xl px-2.5 text-xs font-medium text-ink-secondary hover:bg-surface-hover/70 hover:text-ink apple-press cursor-pointer",
              collapsed && "justify-center px-0"
            )}
          >
            <span className="font-mono font-semibold text-[11px] w-[18px] text-center shrink-0">
              {locale === "id" ? "EN" : "ID"}
            </span>
            {!collapsed && (
              <span className="truncate">
                {locale === "id" ? "English" : "Bahasa Indonesia"}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            aria-label={t.toggleTheme}
            title={t.toggleTheme}
            className={cn(
              "flex items-center gap-3 h-9 rounded-xl px-2.5 text-xs font-medium text-ink-secondary hover:bg-surface-hover/70 hover:text-ink apple-press cursor-pointer",
              collapsed && "justify-center px-0"
            )}
          >
            {mounted && resolvedTheme === "dark" ? (
              <Sun size={17} weight="bold" className="shrink-0" />
            ) : (
              <Moon size={17} weight="bold" className="shrink-0" />
            )}
            {!collapsed && (
              <span className="truncate">
                {mounted && resolvedTheme === "dark" ? t.themeLight : t.themeDark}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => void onDisconnect()}
            aria-label={t.disconnect}
            title={t.disconnect}
            className={cn(
              "flex items-center gap-3 h-9 rounded-xl px-2.5 text-xs font-medium text-ink-muted hover:bg-danger-soft hover:text-danger apple-press cursor-pointer",
              collapsed && "justify-center px-0"
            )}
          >
            <SignOut size={17} weight="bold" className="shrink-0" />
            {!collapsed && <span className="truncate">{t.disconnect}</span>}
          </button>
        </div>
      </motion.aside>

      {/* Main workspace column */}
      <div
        className={cn(
          "flex-1 flex flex-col min-w-0",
          lockedViewport ? "min-h-0 h-full overflow-hidden" : "min-h-screen"
        )}
      >
        {children}
      </div>

      {/* Mobile iOS-style translucent bottom tab bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 apple-glass-top pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 h-16 px-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                className={cn(
                  "relative isolate flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-medium apple-press",
                  item.active ? "text-accent" : "text-ink-muted"
                )}
              >
                {item.active && (
                  <motion.span
                    layoutId="mobile-tab-indicator"
                    transition={APPLE_SPRING_SNAPPY}
                    aria-hidden="true"
                    className="absolute top-1.5 h-8 w-12 rounded-full bg-accent-soft z-0"
                  />
                )}
                <Icon size={20} weight={item.active ? "fill" : "bold"} className="relative z-10" />
                <span className="relative z-10 truncate max-w-full px-1">{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
