"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { addDays, addMonths, differenceInCalendarDays, differenceInMilliseconds } from "date-fns";
import {
  CalendarBlank,
  CaretLeft,
  CaretRight,
  CircleNotch,
  Moon,
  Plus,
  SignOut,
  Sun,
  TerminalWindow,
  WarningCircle,
} from "@phosphor-icons/react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { useLocale } from "./providers";
import { ConnectScreen } from "./connect-screen";
import { MonthView } from "./month-view";
import { TimeGridView } from "./time-grid-view";
import { EventModal } from "./event-modal";
import { EventDetailDialog } from "./event-detail-dialog";
import { CommandBar } from "./command-bar";
import { Button } from "./ui/button";
import { getEventDates, getVisibleRange, isAllDayEvent } from "@/lib/calendar-dates";
import type {
  CalendarEvent,
  CalendarView,
  CreateEventInput,
  SessionStatus,
  UpdateEventInput,
} from "@/lib/types";
import { cn, getLocalTimezone, toDateOnlyString, toIsoWithOffset } from "@/lib/utils";

interface CadenceAppProps {
  initialSession: SessionStatus;
  authError?: string | null;
}

class UnauthorizedError extends Error {}

export function CadenceApp({ initialSession, authError }: CadenceAppProps) {
  const { locale, setLocale, t } = useLocale();
  const { resolvedTheme, setTheme } = useTheme();
  const queryClient = useQueryClient();

  const [mounted, setMounted] = React.useState(false);
  const [session, setSession] = React.useState<SessionStatus>(initialSession);
  const [view, setView] = React.useState<CalendarView>("month");
  const [anchorDate, setAnchorDate] = React.useState<Date>(() => new Date());
  const [selectedDate, setSelectedDate] = React.useState<Date>(() => new Date());

  const [modalOpen, setModalOpen] = React.useState(false);
  const [modalMode, setModalMode] = React.useState<"create" | "edit">("create");
  const [modalInitialDate, setModalInitialDate] = React.useState<Date | undefined>(undefined);
  const [editingEvent, setEditingEvent] = React.useState<CalendarEvent | null>(null);

  const [detailEvent, setDetailEvent] = React.useState<CalendarEvent | null>(null);
  const [detailOpen, setDetailOpen] = React.useState(false);
  const [commandOpen, setCommandOpen] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  // Global Cmd+K / Ctrl+K shortcut for Agentic Command Bar
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (session.authenticated) {
          setCommandOpen((prev) => !prev);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [session.authenticated]);

  const range = React.useMemo(() => getVisibleRange(anchorDate, view), [anchorDate, view]);
  const queryKey = React.useMemo(
    () => ["calendar-events", range.start.toISOString(), range.end.toISOString()],
    [range]
  );

  const handleAuthRevoked = React.useCallback(() => {
    setSession((prev) => ({ ...prev, authenticated: false, reason: "revoked" }));
  }, []);

  const eventsQuery = useQuery<CalendarEvent[]>({
    queryKey,
    enabled: session.authenticated,
    queryFn: async () => {
      const params = new URLSearchParams({
        timeMin: toIsoWithOffset(range.start),
        timeMax: toIsoWithOffset(range.end),
      });
      const res = await fetch(`/api/calendar/events?${params.toString()}`, {
        cache: "no-store",
      });
      if (res.status === 401) {
        handleAuthRevoked();
        throw new UnauthorizedError("Session expired");
      }
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(data.message || t.errorLoadEvents);
      }
      const data = (await res.json()) as { events: CalendarEvent[] };
      return data.events || [];
    },
  });

  const events = eventsQuery.data || [];

  const invalidateEvents = React.useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
  }, [queryClient]);

  const handleCreate = async (input: CreateEventInput) => {
    const tempId = `temp-${Date.now()}`;
    const optimisticEvent: CalendarEvent = {
      id: tempId,
      summary: input.summary,
      description: input.description,
      location: input.location,
      colorId: input.colorId,
      start: input.isAllDay ? { date: input.start } : { dateTime: input.start },
      end: input.isAllDay ? { date: input.end } : { dateTime: input.end },
    };

    queryClient.setQueryData<CalendarEvent[]>(queryKey, (old = []) => [...old, optimisticEvent]);

    const res = await fetch("/api/calendar/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });

    if (res.status === 401) {
      handleAuthRevoked();
      throw new Error(t.authExpiredTitle);
    }

    if (!res.ok) {
      await invalidateEvents();
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(data.message || t.toastError);
    }

    toast.success(t.toastCreated);
    await invalidateEvents();
  };

  const handleUpdate = async (input: UpdateEventInput) => {
    const { id, ...patch } = input;
    const res = await fetch(`/api/calendar/events/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });

    if (res.status === 401) {
      handleAuthRevoked();
      throw new Error(t.authExpiredTitle);
    }

    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(data.message || t.toastError);
    }

    toast.success(t.toastUpdated);
    await invalidateEvents();
  };

  const handleDelete = async (event: CalendarEvent, scope: "instance" | "series") => {
    const params = new URLSearchParams();
    if (scope === "series" && event.recurringEventId) {
      params.set("scope", "series");
      params.set("recurringEventId", event.recurringEventId);
    }

    const previous = queryClient.getQueryData<CalendarEvent[]>(queryKey) || [];
    queryClient.setQueryData<CalendarEvent[]>(
      queryKey,
      previous.filter((item) => item.id !== event.id)
    );

    const res = await fetch(
      `/api/calendar/events/${encodeURIComponent(event.id)}?${params.toString()}`,
      { method: "DELETE" }
    );

    if (res.status === 401) {
      handleAuthRevoked();
      throw new Error(t.authExpiredTitle);
    }

    if (!res.ok) {
      queryClient.setQueryData<CalendarEvent[]>(queryKey, previous);
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(data.message || t.toastError);
    }

    toast.success(t.toastDeleted);
    await invalidateEvents();
  };

  const handleMoveEventToDay = async (event: CalendarEvent, targetDay: Date) => {
    const { start, end, allDay } = getEventDates(event);
    const dayDiff = differenceInCalendarDays(targetDay, start);
    if (dayDiff === 0) return;

    const newStart = addDays(start, dayDiff);
    const newEnd = addDays(end, dayDiff);

    const payload: UpdateEventInput = allDay
      ? {
          id: event.id,
          isAllDay: true,
          start: toDateOnlyString(newStart),
          end: toDateOnlyString(addDays(newEnd, 1)),
        }
      : {
          id: event.id,
          isAllDay: false,
          start: toIsoWithOffset(newStart),
          end: toIsoWithOffset(newEnd),
          timeZone: getLocalTimezone(),
        };

    // Optimistic update
    const previous = queryClient.getQueryData<CalendarEvent[]>(queryKey) || [];
    queryClient.setQueryData<CalendarEvent[]>(
      queryKey,
      previous.map((item) =>
        item.id === event.id
          ? {
              ...item,
              start: allDay ? { date: payload.start } : { dateTime: payload.start },
              end: allDay ? { date: payload.end } : { dateTime: payload.end },
            }
          : item
      )
    );

    try {
      const res = await fetch(`/api/calendar/events/${encodeURIComponent(event.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        handleAuthRevoked();
        return;
      }
      if (!res.ok) throw new Error();
      toast.success(t.toastMoved);
      await invalidateEvents();
    } catch {
      queryClient.setQueryData<CalendarEvent[]>(queryKey, previous);
      toast.error(t.toastError);
    }
  };

  const handleMoveEventToSlot = async (event: CalendarEvent, targetStart: Date) => {
    if (isAllDayEvent(event)) return;
    const { start, end } = getEventDates(event);
    const durationMs = Math.max(30 * 60 * 1000, differenceInMilliseconds(end, start));
    const newEnd = new Date(targetStart.getTime() + durationMs);

    const payload: UpdateEventInput = {
      id: event.id,
      isAllDay: false,
      start: toIsoWithOffset(targetStart),
      end: toIsoWithOffset(newEnd),
      timeZone: getLocalTimezone(),
    };

    const previous = queryClient.getQueryData<CalendarEvent[]>(queryKey) || [];
    queryClient.setQueryData<CalendarEvent[]>(
      queryKey,
      previous.map((item) =>
        item.id === event.id
          ? {
              ...item,
              start: { dateTime: payload.start },
              end: { dateTime: payload.end },
            }
          : item
      )
    );

    try {
      const res = await fetch(`/api/calendar/events/${encodeURIComponent(event.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        handleAuthRevoked();
        return;
      }
      if (!res.ok) throw new Error();
      toast.success(t.toastMoved);
      await invalidateEvents();
    } catch {
      queryClient.setQueryData<CalendarEvent[]>(queryKey, previous);
      toast.error(t.toastError);
    }
  };

  const handleDisconnect = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    queryClient.clear();
    setSession((prev) => ({ ...prev, authenticated: false, reason: "missing" }));
    toast.success(t.toastDisconnected);
  };

  const navigate = (direction: -1 | 1) => {
    setAnchorDate((prev) => {
      if (view === "month") return addMonths(prev, direction);
      if (view === "week") return addDays(prev, direction * 7);
      return addDays(prev, direction);
    });
  };

  const goToday = () => {
    const now = new Date();
    setAnchorDate(now);
    setSelectedDate(now);
  };

  const openCreateModal = (date?: Date) => {
    setModalMode("create");
    setEditingEvent(null);
    setModalInitialDate(date || selectedDate);
    setModalOpen(true);
  };

  const openEditModal = (event: CalendarEvent) => {
    setModalMode("edit");
    setEditingEvent(event);
    setModalOpen(true);
  };

  if (!session.authenticated) {
    return <ConnectScreen session={session} authError={authError} />;
  }

  const periodHeading =
    view === "day"
      ? `${anchorDate.getDate()} ${t.months[anchorDate.getMonth()]} ${anchorDate.getFullYear()}`
      : `${t.months[anchorDate.getMonth()]} ${anchorDate.getFullYear()}`;

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Top workspace bar */}
      <header className="sticky top-0 z-30 border-b border-border bg-canvas/95 backdrop-blur-sm">
        <div className="mx-auto max-w-[1440px] px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
          {/* Left: Brand + period navigation */}
          <div className="flex items-center gap-2 sm:gap-4 min-w-0">
            <div className="flex items-center gap-2 shrink-0">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-ink">
                <CalendarBlank size={17} weight="bold" />
              </span>
              <span className="hidden md:inline font-serif text-lg font-medium tracking-tight">
                {t.appName}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <Button type="button" variant="outline" size="sm" onClick={goToday} className="h-9">
                {t.today}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Previous"
                onClick={() => navigate(-1)}
                className="h-9 w-9"
              >
                <CaretLeft size={16} weight="bold" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Next"
                onClick={() => navigate(1)}
                className="h-9 w-9"
              >
                <CaretRight size={16} weight="bold" />
              </Button>
            </div>

            <h1 className="font-serif text-lg sm:text-2xl font-medium tracking-tight truncate">
              {periodHeading}
            </h1>

            {eventsQuery.isFetching && !eventsQuery.isLoading && (
              <CircleNotch
                size={14}
                weight="bold"
                className="animate-spin text-ink-muted shrink-0 hidden sm:block"
                aria-label={t.syncing}
              />
            )}
          </div>

          {/* Right: View switch + actions */}
          <div className="flex items-center gap-1.5 sm:gap-2 ml-auto">
            <div
              role="group"
              aria-label="Calendar view"
              className="inline-flex items-center rounded-md border border-border bg-surface-subtle p-0.5"
            >
              {(["month", "week", "day"] as CalendarView[]).map((v) => {
                const label = v === "month" ? t.month : v === "week" ? t.week : t.day;
                const active = view === v;
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setView(v)}
                    className={cn(
                      "h-8 px-2.5 sm:px-3 rounded-[5px] text-xs font-medium transition-colors cursor-pointer",
                      active
                        ? "bg-surface text-ink border border-border"
                        : "text-ink-muted hover:text-ink border border-transparent"
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCommandOpen(true)}
              className="hidden md:inline-flex h-9 gap-2"
            >
              <TerminalWindow size={15} weight="bold" className="text-ink-muted" />
              <span>{t.commandShortcut}</span>
              <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                Ctrl K
              </kbd>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => openCreateModal(selectedDate)}
              className="h-9 px-3"
            >
              <Plus size={15} weight="bold" />
              <span className="hidden sm:inline">{t.newEvent}</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t.toggleLocale}
              onClick={() => setLocale(locale === "id" ? "en" : "id")}
              className="h-9 w-9 font-mono text-xs"
            >
              {locale === "id" ? "EN" : "ID"}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t.toggleTheme}
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              className="h-9 w-9"
            >
              {mounted && resolvedTheme === "dark" ? (
                <Sun size={16} weight="bold" />
              ) : (
                <Moon size={16} weight="bold" />
              )}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t.disconnect}
              title={t.disconnect}
              onClick={handleDisconnect}
              className="h-9 w-9 text-ink-muted hover:text-ink"
            >
              <SignOut size={16} weight="bold" />
            </Button>
          </div>
        </div>
      </header>

      {/* Main calendar canvas */}
      <main className="flex-1 flex flex-col mx-auto w-full max-w-[1440px] px-3 sm:px-5 py-3 sm:py-4 pb-24 sm:pb-6 min-h-0">
        {eventsQuery.isError && !(eventsQuery.error instanceof UnauthorizedError) && (
          <div
            role="alert"
            className="mb-3 rounded-lg border border-danger/40 bg-danger-soft px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm text-danger"
          >
            <div className="inline-flex items-center gap-2">
              <WarningCircle size={17} weight="bold" />
              <span>
                {eventsQuery.error instanceof Error
                  ? eventsQuery.error.message
                  : t.errorLoadEvents}
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void eventsQuery.refetch()}
            >
              {t.retry}
            </Button>
          </div>
        )}

        {eventsQuery.isLoading ? (
          <div className="flex-1 rounded-lg border border-border bg-surface p-6 flex flex-col gap-3">
            <div className="h-5 w-40 rounded bg-surface-subtle animate-pulse" />
            <div className="grid grid-cols-7 gap-2 flex-1 min-h-[420px]">
              {Array.from({ length: 35 }).map((_, idx) => (
                <div key={idx} className="rounded bg-surface-subtle/60 animate-pulse" />
              ))}
            </div>
          </div>
        ) : view === "month" ? (
          <MonthView
            anchorDate={anchorDate}
            events={events}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            onCreateAtDate={(d) => openCreateModal(d)}
            onSelectEvent={(ev) => {
              setDetailEvent(ev);
              setDetailOpen(true);
            }}
            onMoveEventToDay={handleMoveEventToDay}
          />
        ) : (
          <TimeGridView
            mode={view}
            anchorDate={anchorDate}
            events={events}
            onCreateAtSlot={(d) => openCreateModal(d)}
            onSelectEvent={(ev) => {
              setDetailEvent(ev);
              setDetailOpen(true);
            }}
            onMoveEventToSlot={handleMoveEventToSlot}
          />
        )}
      </main>

      {/* Floating Command Bar button (always accessible on mobile & desktop) */}
      <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40">
        <Button
          type="button"
          onClick={() => setCommandOpen(true)}
          className="h-12 rounded-lg px-4 border border-border-strong/20 shadow-[0_8px_24px_rgba(0,0,0,0.16)] md:hidden"
        >
          <TerminalWindow size={18} weight="bold" />
          <span>{t.commandShortcut}</span>
        </Button>
      </div>

      <EventModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        mode={modalMode}
        initialDate={modalInitialDate}
        initialEvent={editingEvent}
        onCreate={handleCreate}
        onUpdate={handleUpdate}
        onDelete={handleDelete}
      />

      <EventDetailDialog
        event={detailEvent}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        onEdit={openEditModal}
        onDelete={handleDelete}
      />

      <CommandBar
        open={commandOpen}
        onOpenChange={setCommandOpen}
        agentConfigured={Boolean(session.agentConfigured)}
        onMutated={invalidateEvents}
        onAuthRevoked={handleAuthRevoked}
      />
    </div>
  );
}
