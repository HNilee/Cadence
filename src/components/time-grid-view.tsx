"use client";

import * as React from "react";
import { isToday } from "date-fns";
import { useLocale } from "./providers";
import {
  eventOccursOnDay,
  formatTimeShort,
  getWeekDays,
  isAllDayEvent,
  layoutTimedEventsForDay,
} from "@/lib/calendar-dates";
import { getEventTone } from "@/lib/colors";
import type { CalendarEvent } from "@/lib/types";
import { cn, toDateOnlyString } from "@/lib/utils";

interface TimeGridViewProps {
  mode: "week" | "day";
  anchorDate: Date;
  events: CalendarEvent[];
  onCreateAtSlot: (date: Date) => void;
  onSelectEvent: (event: CalendarEvent) => void;
  onMoveEventToSlot: (event: CalendarEvent, targetDate: Date) => void;
}

const HOUR_HEIGHT = 56;
const HOURS = Array.from({ length: 24 }, (_, i) => i);

export function TimeGridView({
  mode,
  anchorDate,
  events,
  onCreateAtSlot,
  onSelectEvent,
  onMoveEventToSlot,
}: TimeGridViewProps) {
  const { t } = useLocale();
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const [now, setNow] = React.useState<Date>(() => new Date());
  const [dragOverSlot, setDragOverSlot] = React.useState<string | null>(null);

  const days = React.useMemo(
    () => (mode === "day" ? [anchorDate] : getWeekDays(anchorDate)),
    [mode, anchorDate]
  );

  // Update current time indicator line every 60 seconds
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Scroll to 07:00 on initial mount or mode change
  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 7 * HOUR_HEIGHT;
    }
  }, [mode]);

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nowTopPx = (nowMinutes / 60) * HOUR_HEIGHT;

  return (
    <div className="apple-card overflow-hidden flex flex-col flex-1 min-h-[540px]">
      <div className="overflow-x-auto cadence-scroll flex flex-col flex-1 min-h-0">
        <div className={cn("flex flex-col flex-1 min-h-0", mode === "week" ? "min-w-[680px]" : "min-w-0")}>
          {/* Header row with dates */}
          <div
            className="grid border-b border-border bg-surface-subtle/40 shrink-0"
            style={{
              gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))`,
            }}
          >
            <div className="px-2 py-2.5 border-r border-border/70 text-[10px] font-mono text-ink-muted flex items-end justify-end">
              {t.allDay}
            </div>
            {days.map((day) => {
              const today = isToday(day);
              const allDayEvents = events.filter(
                (ev) => isAllDayEvent(ev) && eventOccursOnDay(ev, day)
              );
              return (
                <div
                  key={toDateOnlyString(day)}
                  className="px-2 py-2 border-r last:border-r-0 border-border/70 flex flex-col gap-1 min-w-0"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-muted">
                      {t.weekdaysShort[day.getDay()]}
                    </span>
                    <span
                      className={cn(
                        "inline-flex h-6.5 min-w-6.5 items-center justify-center rounded-full px-1 text-xs font-medium tabular-nums",
                        today
                          ? "bg-system-red text-white font-semibold shadow-[0_1px_4px_rgba(255,59,48,0.35)]"
                          : "text-ink"
                      )}
                    >
                      {day.getDate()}
                    </span>
                  </div>
                  {allDayEvents.length > 0 && (
                    <div className="flex flex-col gap-1">
                      {allDayEvents.slice(0, 2).map((ev) => {
                        const tone = getEventTone(ev.colorId);
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => onSelectEvent(ev)}
                            className={cn(
                              "w-full truncate rounded-[7px] border px-2 py-0.5 text-left text-[11px] font-medium apple-press cursor-pointer",
                              tone.bg,
                              tone.text,
                              tone.border
                            )}
                          >
                            {ev.summary || "(Untitled)"}
                          </button>
                        );
                      })}
                      {allDayEvents.length > 2 && (
                        <span className="text-[10px] text-ink-muted px-1">
                          +{allDayEvents.length - 2} {t.moreEvents}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Scrollable 24-hour time grid */}
          <div ref={scrollRef} className="overflow-y-auto flex-1 max-h-[calc(100vh-230px)] cadence-scroll">
            <div
              className="grid relative"
              style={{
                gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))`,
                height: `${HOURS.length * HOUR_HEIGHT}px`,
              }}
            >
              {/* Time labels column */}
              <div className="relative border-r border-border bg-surface-subtle/20 select-none">
                {HOURS.map((hour) => (
                  <div
                    key={hour}
                    style={{ height: `${HOUR_HEIGHT}px` }}
                    className="relative pr-2 text-right"
                  >
                    <span className="block -translate-y-2 font-mono text-[10px] text-ink-muted tabular-nums">
                      {hour === 0 ? "" : `${String(hour).padStart(2, "0")}:00`}
                    </span>
                  </div>
                ))}
              </div>

              {/* Day columns */}
              {days.map((day) => {
                const dayKey = toDateOnlyString(day);
                const positioned = layoutTimedEventsForDay(events, day);
                const today = isToday(day);

                return (
                  <div
                    key={dayKey}
                    className="relative border-r last:border-r-0 border-border min-w-0"
                  >
                    {HOURS.map((hour) => {
                      const slotKey = `${dayKey}-${hour}`;
                      const isOver = dragOverSlot === slotKey;
                      return (
                        <div
                          key={hour}
                          style={{ height: `${HOUR_HEIGHT}px` }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                            if (dragOverSlot !== slotKey) setDragOverSlot(slotKey);
                          }}
                          onDragLeave={() => {
                            if (dragOverSlot === slotKey) setDragOverSlot(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragOverSlot(null);
                            const eventId = e.dataTransfer.getData("text/cadence-event-id");
                            if (!eventId) return;
                            const ev = events.find((item) => item.id === eventId);
                            if (!ev) return;
                            const target = new Date(day);
                            target.setHours(hour, 0, 0, 0);
                            onMoveEventToSlot(ev, target);
                          }}
                          onClick={() => {
                            const slotDate = new Date(day);
                            slotDate.setHours(hour, 0, 0, 0);
                            onCreateAtSlot(slotDate);
                          }}
                          className={cn(
                            "border-b border-border/70 transition-colors cursor-pointer hover:bg-surface-subtle/50",
                            isOver && "bg-accent-soft/80"
                          )}
                        />
                      );
                    })}

                    {/* Current time indicator */}
                    {today && (
                      <div
                        aria-hidden="true"
                        style={{ top: `${nowTopPx}px` }}
                        className="pointer-events-none absolute left-0 right-0 z-20 flex items-center"
                      >
                        <span className="-ml-1.5 h-2.5 w-2.5 rounded-full bg-system-red shrink-0 shadow-[0_0_0_2px_var(--surface)]" />
                        <div className="h-[1.5px] w-full bg-system-red" />
                      </div>
                    )}

                    {/* Timed events */}
                    {positioned.map((item) => {
                      const tone = getEventTone(item.event.colorId);
                      const widthPct = 100 / item.totalColumns;
                      const leftPct = item.column * widthPct;
                      return (
                        <button
                          key={`${item.event.id}-${dayKey}`}
                          type="button"
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("text/cadence-event-id", item.event.id);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectEvent(item.event);
                          }}
                          style={{
                            top: `${item.topPct}%`,
                            height: `${item.heightPct}%`,
                            left: `calc(${leftPct}% + 2px)`,
                            width: `calc(${widthPct}% - 4px)`,
                          }}
                          className={cn(
                            "absolute z-10 overflow-hidden rounded-[9px] border px-2 py-1 text-left apple-press hover:opacity-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                            tone.bg,
                            tone.text,
                            tone.border
                          )}
                        >
                          <p className="text-xs font-semibold leading-tight truncate">
                            {item.event.summary || "(Untitled)"}
                          </p>
                          <p className="font-mono text-[10px] tabular-nums opacity-80 truncate">
                            {formatTimeShort(item.start)} - {formatTimeShort(item.end)}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
