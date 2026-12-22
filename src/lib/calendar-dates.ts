import {
  addDays,
  differenceInCalendarDays,
  differenceInMinutes,
  endOfDay,
  endOfMonth,
  endOfWeek,
  isSameDay,
  isWithinInterval,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import type { CalendarEvent, CalendarView } from "./types";
import { parseDateOnly } from "./utils";

export function getVisibleRange(anchorDate: Date, view: CalendarView): { start: Date; end: Date } {
  if (view === "day") {
    return { start: startOfDay(anchorDate), end: endOfDay(anchorDate) };
  }
  if (view === "week") {
    const start = startOfWeek(anchorDate, { weekStartsOn: 1 });
    return { start, end: endOfDay(addDays(start, 6)) };
  }
  const monthStart = startOfMonth(anchorDate);
  const monthEnd = endOfMonth(anchorDate);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 1 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 1 });
  return { start: gridStart, end: endOfDay(gridEnd) };
}

export function getMonthGridDays(anchorDate: Date): Date[] {
  const { start, end } = getVisibleRange(anchorDate, "month");
  const days: Date[] = [];
  let cursor = startOfDay(start);
  while (cursor <= end) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return days;
}

export function getWeekDays(anchorDate: Date): Date[] {
  const start = startOfWeek(anchorDate, { weekStartsOn: 1 });
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export function isAllDayEvent(event: CalendarEvent): boolean {
  return Boolean(event.start.date && !event.start.dateTime);
}

export function getEventDates(event: CalendarEvent): { start: Date; end: Date; allDay: boolean } {
  if (isAllDayEvent(event)) {
    const start = parseDateOnly(event.start.date!);
    const rawEnd = event.end.date ? parseDateOnly(event.end.date) : addDays(start, 1);
    // Google Calendar all-day end date is exclusive
    const inclusiveEnd =
      differenceInCalendarDays(rawEnd, start) > 0 ? addDays(rawEnd, -1) : start;
    return { start, end: endOfDay(inclusiveEnd), allDay: true };
  }

  const start = new Date(event.start.dateTime || new Date().toISOString());
  const end = new Date(event.end.dateTime || start.getTime() + 60 * 60 * 1000);
  return { start, end, allDay: false };
}

export function eventOccursOnDay(event: CalendarEvent, day: Date): boolean {
  const { start, end, allDay } = getEventDates(event);
  if (allDay) {
    return isWithinInterval(startOfDay(day), {
      start: startOfDay(start),
      end: startOfDay(end),
    });
  }
  const dayStart = startOfDay(day);
  const dayEnd = endOfDay(day);
  return start <= dayEnd && end > dayStart;
}

export interface PositionedTimedEvent {
  event: CalendarEvent;
  start: Date;
  end: Date;
  topPct: number;
  heightPct: number;
  column: number;
  totalColumns: number;
}

/**
 * Simple greedy column layout so overlapping events in Week/Day views stay readable.
 */
export function layoutTimedEventsForDay(
  events: CalendarEvent[],
  day: Date
): PositionedTimedEvent[] {
  const dayStart = startOfDay(day);
  const dayEnd = endOfDay(day);

  const items = events
    .filter((ev) => !isAllDayEvent(ev) && eventOccursOnDay(ev, day))
    .map((event) => {
      const raw = getEventDates(event);
      const clampedStart = raw.start < dayStart ? dayStart : raw.start;
      const clampedEnd = raw.end > dayEnd ? dayEnd : raw.end;
      const startMin = Math.max(0, differenceInMinutes(clampedStart, dayStart));
      const rawDuration = Math.max(25, differenceInMinutes(clampedEnd, clampedStart));
      const endMin = Math.min(1440, startMin + rawDuration);
      return {
        event,
        start: raw.start,
        end: raw.end,
        startMin,
        endMin,
      };
    })
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  if (items.length === 0) return [];

  // Group overlapping clusters
  const clusters: Array<typeof items> = [];
  let currentCluster: typeof items = [];
  let clusterEnd = -1;

  for (const item of items) {
    if (currentCluster.length === 0 || item.startMin < clusterEnd) {
      currentCluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.endMin);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterEnd = item.endMin;
    }
  }
  if (currentCluster.length > 0) clusters.push(currentCluster);

  const positioned: PositionedTimedEvent[] = [];

  for (const cluster of clusters) {
    const colEnds: number[] = [];
    const assigned = cluster.map((item) => {
      let col = colEnds.findIndex((endMin) => endMin <= item.startMin);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(item.endMin);
      } else {
        colEnds[col] = item.endMin;
      }
      return { ...item, column: col };
    });

    const totalColumns = Math.max(1, colEnds.length);
    for (const item of assigned) {
      positioned.push({
        event: item.event,
        start: item.start,
        end: item.end,
        topPct: (item.startMin / 1440) * 100,
        heightPct: Math.max((25 / 1440) * 100, ((item.endMin - item.startMin) / 1440) * 100),
        column: item.column,
        totalColumns,
      });
    }
  }

  return positioned;
}

export function formatTimeShort(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function getPrimaryReminderMinutes(event: CalendarEvent): number | null {
  if (!event.reminders || event.reminders.useDefault) return null;
  const first = event.reminders.overrides?.[0];
  if (!first) return 0;
  return first.minutes;
}

export function sortEventsForDay(events: CalendarEvent[]): CalendarEvent[] {
  return [...events].sort((a, b) => {
    const allA = isAllDayEvent(a);
    const allB = isAllDayEvent(b);
    if (allA && !allB) return -1;
    if (!allA && allB) return 1;
    const da = getEventDates(a).start.getTime();
    const db = getEventDates(b).start.getTime();
    return da - db;
  });
}

export { isSameDay };
