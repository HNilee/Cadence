"use client";

import * as React from "react";
import { addDays, addHours } from "date-fns";
import { ArrowsClockwise, Bell, Check, MapPin, Trash } from "@phosphor-icons/react";
import { useLocale } from "./providers";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Button } from "./ui/button";
import { Input, Textarea } from "./ui/input";
import { Label, Switch } from "./ui/form-controls";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { EVENT_COLOR_OPTIONS } from "@/lib/colors";
import { getEventDates, getPrimaryReminderMinutes } from "@/lib/calendar-dates";
import type { CalendarEvent, CreateEventInput, UpdateEventInput } from "@/lib/types";
import {
  cn,
  getLocalTimezone,
  parseDateOnly,
  parseDateTimeLocal,
  toDateOnlyString,
  toDateTimeLocal,
  toIsoWithOffset,
} from "@/lib/utils";

interface EventModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  initialDate?: Date;
  initialEvent?: CalendarEvent | null;
  onCreate: (input: CreateEventInput) => Promise<void>;
  onUpdate: (input: UpdateEventInput) => Promise<void>;
  onDelete?: (event: CalendarEvent, scope: "instance" | "series") => Promise<void>;
}

const REMINDER_PRESETS = [
  { value: "default", minutes: null },
  { value: "0", minutes: 0 },
  { value: "5", minutes: 5 },
  { value: "10", minutes: 10 },
  { value: "15", minutes: 15 },
  { value: "30", minutes: 30 },
  { value: "60", minutes: 60 },
  { value: "1440", minutes: 1440 },
];

export function EventModal({
  open,
  onOpenChange,
  mode,
  initialDate,
  initialEvent,
  onCreate,
  onUpdate,
  onDelete,
}: EventModalProps) {
  const { locale, t } = useLocale();
  const [summary, setSummary] = React.useState("");
  const [isAllDay, setIsAllDay] = React.useState(false);
  const [startValue, setStartValue] = React.useState("");
  const [endValue, setEndValue] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [reminderValue, setReminderValue] = React.useState("default");
  const [colorId, setColorId] = React.useState("");
  const [recurringScope, setRecurringScope] = React.useState<"instance" | "series">("instance");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);

  const isRecurring = Boolean(initialEvent?.recurringEventId);

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmDelete(false);
    setRecurringScope("instance");

    if (mode === "edit" && initialEvent) {
      const dates = getEventDates(initialEvent);
      setSummary(initialEvent.summary || "");
      setIsAllDay(dates.allDay);
      if (dates.allDay) {
        setStartValue(toDateOnlyString(dates.start));
        setEndValue(toDateOnlyString(dates.end));
      } else {
        setStartValue(toDateTimeLocal(dates.start));
        setEndValue(toDateTimeLocal(dates.end));
      }
      setLocation(initialEvent.location || "");
      setDescription(initialEvent.description || "");
      setColorId(initialEvent.colorId || "");
      const rem = getPrimaryReminderMinutes(initialEvent);
      setReminderValue(rem === null ? "default" : String(rem));
    } else {
      const base = initialDate ? new Date(initialDate) : new Date();
      if (!initialDate || (base.getHours() === 0 && base.getMinutes() === 0)) {
        const now = new Date();
        base.setHours(Math.min(22, now.getHours() + 1), 0, 0, 0);
      }
      const end = addHours(base, 1);
      setSummary("");
      setIsAllDay(false);
      setStartValue(toDateTimeLocal(base));
      setEndValue(toDateTimeLocal(end));
      setLocation("");
      setDescription("");
      setColorId("");
      setReminderValue("default");
    }
  }, [open, mode, initialDate, initialEvent]);

  const handleToggleAllDay = (checked: boolean) => {
    setIsAllDay(checked);
    if (checked) {
      const s = startValue.includes("T") ? parseDateTimeLocal(startValue) : parseDateOnly(startValue);
      const e = endValue.includes("T") ? parseDateTimeLocal(endValue) : parseDateOnly(endValue);
      setStartValue(toDateOnlyString(s));
      setEndValue(toDateOnlyString(e < s ? s : e));
    } else {
      const s = startValue.includes("T") ? parseDateTimeLocal(startValue) : parseDateOnly(startValue);
      if (!startValue.includes("T")) s.setHours(9, 0, 0, 0);
      const e = addHours(s, 1);
      setStartValue(toDateTimeLocal(s));
      setEndValue(toDateTimeLocal(e));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedTitle = summary.trim();
    if (!trimmedTitle) {
      setError(t.validationTitle);
      return;
    }

    let startIso: string;
    let endIso: string;

    if (isAllDay) {
      const startDate = parseDateOnly(startValue);
      const endDate = parseDateOnly(endValue);
      if (endDate < startDate) {
        setError(t.validationEndAfterStart);
        return;
      }
      startIso = toDateOnlyString(startDate);
      // Google Calendar API expects exclusive end date for all-day events
      endIso = toDateOnlyString(addDays(endDate, 1));
    } else {
      const startDate = parseDateTimeLocal(startValue);
      const endDate = parseDateTimeLocal(endValue);
      if (endDate <= startDate) {
        setError(t.validationEndAfterStart);
        return;
      }
      startIso = toIsoWithOffset(startDate);
      endIso = toIsoWithOffset(endDate);
    }

    const reminderMinutes =
      reminderValue === "default" ? null : Number.parseInt(reminderValue, 10);

    setSubmitting(true);
    try {
      const payload: CreateEventInput = {
        summary: trimmedTitle,
        description: description.trim(),
        location: location.trim(),
        isAllDay,
        start: startIso,
        end: endIso,
        timeZone: getLocalTimezone(),
        colorId,
        reminderMinutes,
      };

      if (mode === "edit" && initialEvent) {
        await onUpdate({
          id: initialEvent.id,
          ...payload,
          recurringScope: isRecurring ? recurringScope : "instance",
          recurringEventId: initialEvent.recurringEventId,
        });
      } else {
        await onCreate(payload);
      }
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.toastError);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!initialEvent || !onDelete) return;
    setDeleting(true);
    setError(null);
    try {
      await onDelete(initialEvent, isRecurring ? recurringScope : "instance");
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.toastError);
    } finally {
      setDeleting(false);
    }
  };

  const getReminderOptionLabel = (minutes: number | null) => {
    if (minutes === null) return t.reminderDefault;
    if (minutes === 0) return t.reminderNone;
    if (minutes === 60) return `1 ${t.reminderHour}`;
    if (minutes === 1440) return `1 ${t.reminderDay}`;
    return `${minutes} ${t.reminderMin}`;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-semibold tracking-[-0.02em]">
            {mode === "edit" ? t.editEvent : t.newEvent}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {mode === "edit" ? t.editEvent : t.newEvent}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-title">{t.fieldTitle}</Label>
            <Input
              id="event-title"
              autoFocus
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t.fieldTitlePlaceholder}
            />
          </div>

          <div className="flex items-center justify-between rounded-md border border-border bg-surface-subtle/60 px-3 py-2.5">
            <Label htmlFor="event-allday" className="text-sm font-medium text-ink cursor-pointer">
              {t.fieldAllDay}
            </Label>
            <Switch id="event-allday" checked={isAllDay} onCheckedChange={handleToggleAllDay} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="event-start">{t.fieldStart}</Label>
              <Input
                id="event-start"
                type={isAllDay ? "date" : "datetime-local"}
                value={startValue}
                onChange={(e) => {
                  const next = e.target.value;
                  setStartValue(next);
                  if (!next) return;
                  if (isAllDay && endValue < next) {
                    setEndValue(next);
                  } else if (!isAllDay && endValue <= next) {
                    setEndValue(toDateTimeLocal(addHours(parseDateTimeLocal(next), 1)));
                  }
                }}
                className="font-mono text-xs tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="event-end">{t.fieldEnd}</Label>
              <Input
                id="event-end"
                type={isAllDay ? "date" : "datetime-local"}
                value={endValue}
                onChange={(e) => setEndValue(e.target.value)}
                className="font-mono text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="event-location" className="inline-flex items-center gap-1.5">
                <MapPin size={13} weight="bold" />
                {t.fieldLocation}
              </Label>
              <Input
                id="event-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={t.fieldLocationPlaceholder}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="event-reminder" className="inline-flex items-center gap-1.5">
                <Bell size={13} weight="bold" />
                {t.fieldReminder}
              </Label>
              <Select value={reminderValue} onValueChange={setReminderValue}>
                <SelectTrigger id="event-reminder" className="h-10 w-full text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REMINDER_PRESETS.map((preset) => (
                    <SelectItem key={preset.value} value={preset.value}>
                      {getReminderOptionLabel(preset.minutes)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>{t.fieldColor}</Label>
            <div className="flex flex-wrap items-center gap-2">
              {EVENT_COLOR_OPTIONS.map((opt) => {
                const selected = colorId === opt.id;
                return (
                  <button
                    key={opt.id || "default"}
                    type="button"
                    title={locale === "id" ? opt.labelId : opt.labelEn}
                    aria-label={locale === "id" ? opt.labelId : opt.labelEn}
                    aria-pressed={selected}
                    onClick={() => setColorId(opt.id)}
                    className={cn(
                      "inline-flex h-8 w-8 items-center justify-center rounded-full border transition-transform cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
                      selected ? "border-ink scale-105" : "border-border hover:scale-105"
                    )}
                    style={{ backgroundColor: opt.tone.swatch }}
                  >
                    {selected && <Check size={14} weight="bold" className="text-white" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="event-description">{t.fieldDescription}</Label>
            <Textarea
              id="event-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t.fieldDescriptionPlaceholder}
            />
          </div>

          {mode === "edit" && isRecurring && (
            <div className="rounded-md border border-border bg-surface-subtle/60 p-3 flex flex-col gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
                <ArrowsClockwise size={13} weight="bold" />
                {t.recurringTitle}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setRecurringScope("instance")}
                  className={cn(
                    "px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer",
                    recurringScope === "instance"
                      ? "bg-primary text-primary-ink border-primary"
                      : "bg-surface text-ink-secondary border-border hover:bg-surface-hover"
                  )}
                >
                  {t.recurringInstance}
                </button>
                <button
                  type="button"
                  onClick={() => setRecurringScope("series")}
                  className={cn(
                    "px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer",
                    recurringScope === "series"
                      ? "bg-primary text-primary-ink border-primary"
                      : "bg-surface text-ink-secondary border-border hover:bg-surface-hover"
                  )}
                >
                  {t.recurringSeries}
                </button>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger"
            >
              {error}
            </div>
          )}

          {confirmDelete && mode === "edit" && initialEvent && (
            <div className="rounded-md border border-danger/40 bg-danger-soft p-3 flex flex-col gap-2">
              <p className="text-xs font-semibold text-danger">{t.confirmDeleteTitle}</p>
              <p className="text-xs text-ink-secondary">{t.confirmDeleteBody}</p>
              <div className="flex items-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={deleting}
                  onClick={handleDelete}
                >
                  {deleting ? t.deleting : t.delete}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmDelete(false)}
                >
                  {t.cancel}
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
            <div>
              {mode === "edit" && onDelete && !confirmDelete && (
                <Button
                  type="button"
                  variant="ghost"
                  className="text-danger hover:bg-danger-soft hover:text-danger"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash size={15} weight="bold" />
                  {t.delete}
                </Button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t.cancel}
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? t.saving : mode === "edit" ? t.save : t.create}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
