"use client";

import * as React from "react";
import { isSameMonth, isToday } from "date-fns";
import { Plus } from "@phosphor-icons/react";
import { useLocale } from "./providers";
import {
  eventOccursOnDay,
  formatTimeShort,
  getEventDates,
  getMonthGridDays,
  isAllDayEvent,
  sortEventsForDay,
} from "@/lib/calendar-dates";
import { getEventTone } from "@/lib/colors";
import type { CalendarEvent } from "@/lib/types";
import { cn, toDateOnlyString } from "@/lib/utils";

interface MonthViewProps {
  anchorDate: Date;
  events: CalendarEvent[];
  selectedDate: Date;
  onSelectDate: (date: Date) => void;
  onCreateAtDate: (date: Date) => void;
  onSelectEvent: (event: CalendarEvent) => void;
  onMoveEventToDay: (event: CalendarEvent, targetDay: Date) => void;
}

export function MonthView({
  anchorDate,
  events,
  selectedDate,
  onSelectDate,
  onCreateAtDate,
  onSelectEvent,
  onMoveEventToDay,
}: MonthViewProps) {
  const { t } = useLocale();
  const days = React.useMemo(() => getMonthGridDays(anchorDate), [anchorDate]);
  const [dragOverKey, setDragOverKey] = React.useState<string | null>(null);
  const [draggingId, setDraggingId] = React.useState<string | null>(null);

  const orderedWeekdays = React.useMemo(
    () => [1, 2, 3, 4, 5, 6, 0].map((idx) => t.weekdaysShort[idx]),
    [t.weekdaysShort]
  );

  const selectedDayEvents = React.useMemo(
    () => sortEventsForDay(events.filter((ev) => eventOccursOnDay(ev, selectedDate))),
    [events, selectedDate]
  );

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="apple-card overflow-hidden flex flex-col flex-1">
        <div className="grid grid-cols-7 border-b border-border bg-surface-subtle/40">
          {orderedWeekdays.map((label) => (
            <div
              key={label}
              className="px-1.5 sm:px-3 py-2 text-center sm:text-left text-[11px] font-semibold uppercase tracking-[0.04em] text-ink-muted"
            >
              {label}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 auto-rows-[minmax(60px,1fr)] sm:auto-rows-[minmax(112px,1fr)] divide-x divide-y divide-border/70 flex-1">
          {days.map((day) => {
            const key = toDateOnlyString(day);
            const inMonth = isSameMonth(day, anchorDate);
            const today = isToday(day);
            const isSelected = toDateOnlyString(selectedDate) === key;
            const dayEvents = sortEventsForDay(events.filter((ev) => eventOccursOnDay(ev, day)));
            const visibleDesktop = dayEvents.slice(0, 3);
            const overflowCount = dayEvents.length - visibleDesktop.length;
            const isDragOver = dragOverKey === key;

            return (
              <div
                key={key}
                role="gridcell"
                aria-selected={isSelected}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dragOverKey !== key) setDragOverKey(key);
                }}
                onDragLeave={() => {
                  if (dragOverKey === key) setDragOverKey(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverKey(null);
                  const eventId = e.dataTransfer.getData("text/cadence-event-id");
                  if (!eventId) return;
                  const ev = events.find((item) => item.id === eventId);
                  if (ev) onMoveEventToDay(ev, day);
                }}
                onClick={() => onSelectDate(day)}
                onDoubleClick={() => onCreateAtDate(day)}
                className={cn(
                  "group relative flex flex-col p-1 sm:p-1.5 min-w-0 transition-colors cursor-pointer",
                  !inMonth && "bg-surface-subtle/35 text-ink-muted",
                  isSelected && "bg-accent-soft/45 sm:bg-surface",
                  isDragOver && "bg-accent-soft ring-2 ring-inset ring-accent"
                )}
              >
                <div className="flex items-center justify-between gap-1 mb-0.5 sm:mb-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectDate(day);
                    }}
                    className={cn(
                      "inline-flex h-6.5 min-w-6.5 items-center justify-center rounded-full px-1 text-[12px] font-medium tabular-nums apple-press cursor-pointer",
                      today
                        ? "bg-system-red text-white font-semibold shadow-[0_1px_4px_rgba(255,59,48,0.35)]"
                        : isSelected
                          ? "bg-ink text-surface font-semibold sm:bg-surface-subtle sm:text-ink"
                          : inMonth
                            ? "text-ink"
                            : "text-ink-muted"
                    )}
                  >
                    {day.getDate()}
                  </button>

                  <button
                    type="button"
                    aria-label={`${t.newEvent} (${key})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCreateAtDate(day);
                    }}
                    className="hidden sm:inline-flex h-5 w-5 items-center justify-center rounded-full text-ink-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-surface-hover hover:text-ink transition-opacity cursor-pointer"
                  >
                    <Plus size={11} weight="bold" />
                  </button>
                </div>

                {/* Desktop Apple Calendar event pills */}
                <div className="hidden sm:flex flex-col gap-1 min-w-0">
                  {visibleDesktop.map((ev) => {
                    const tone = getEventTone(ev.colorId);
                    const allDay = isAllDayEvent(ev);
                    const { start } = getEventDates(ev);
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        draggable
                        onDragStart={(e) => {
                          setDraggingId(ev.id);
                          e.dataTransfer.setData("text/cadence-event-id", ev.id);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => {
                          setDraggingId(null);
                          setDragOverKey(null);
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectEvent(ev);
                        }}
                        className={cn(
                          "w-full text-left truncate rounded-[7px] border px-2 py-0.5 text-[11px] leading-snug apple-press cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                          tone.bg,
                          tone.text,
                          tone.border,
                          draggingId === ev.id && "opacity-40 scale-[0.98]"
                        )}
                      >
                        {!allDay && (
                          <span className="font-mono text-[10px] tabular-nums opacity-75 mr-1">
                            {formatTimeShort(start)}
                          </span>
                        )}
                        <span className="font-medium">{ev.summary || "(Untitled)"}</span>
                      </button>
                    );
                  })}
                  {overflowCount > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectDate(day);
                      }}
                      className="text-left px-1.5 text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
                    >
                      +{overflowCount} {t.moreEvents}
                    </button>
                  )}
                </div>

                {/* Mobile compact event indicator dots */}
                {dayEvents.length > 0 && (
                  <div className="flex sm:hidden flex-wrap items-center justify-center gap-1 mt-1">
                    {dayEvents.slice(0, 3).map((ev) => {
                      const tone = getEventTone(ev.colorId);
                      return (
                        <span
                          key={ev.id}
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: tone.swatch }}
                        />
                      );
                    })}
                    {dayEvents.length > 3 && (
                      <span className="text-[9px] font-mono text-ink-muted leading-none">
                        +{dayEvents.length - 3}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobile selected-day inset grouped agenda card */}
      <div className="mt-3 sm:hidden apple-card p-3.5">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-border/70">
          <p className="text-[15px] font-semibold tracking-[-0.015em] text-ink">
            {t.weekdaysLong[selectedDate.getDay()]}, {selectedDate.getDate()}{" "}
            {t.monthsShort[selectedDate.getMonth()]}
          </p>
          <button
            type="button"
            onClick={() => onCreateAtDate(selectedDate)}
            className="inline-flex h-8 items-center gap-1 rounded-full bg-accent-soft px-3 text-xs font-semibold text-accent apple-press cursor-pointer"
          >
            <Plus size={12} weight="bold" />
            {t.newEvent}
          </button>
        </div>

        {selectedDayEvents.length === 0 ? (
          <p className="py-5 text-center text-xs text-ink-muted">{t.noEventsToday}</p>
        ) : (
          <div className="mt-2.5 flex flex-col gap-1.5">
            {selectedDayEvents.map((ev) => {
              const tone = getEventTone(ev.colorId);
              const { start, end, allDay } = getEventDates(ev);
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => onSelectEvent(ev)}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left min-h-[46px] apple-press cursor-pointer",
                    tone.bg,
                    tone.text,
                    tone.border
                  )}
                >
                  <span className="text-sm font-medium truncate">
                    {ev.summary || "(Untitled)"}
                  </span>
                  <span className="font-mono text-xs tabular-nums shrink-0 opacity-80">
                    {allDay ? t.allDay : `${formatTimeShort(start)}-${formatTimeShort(end)}`}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
