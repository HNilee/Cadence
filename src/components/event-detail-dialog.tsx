"use client";

import * as React from "react";
import {
  ArrowSquareOut,
  ArrowsClockwise,
  Bell,
  Clock,
  MapPin,
  Note,
  PencilSimple,
  Trash,
} from "@phosphor-icons/react";
import { useLocale } from "./providers";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Button } from "./ui/button";
import { getEventTone } from "@/lib/colors";
import { formatTimeShort, getEventDates, getPrimaryReminderMinutes } from "@/lib/calendar-dates";
import { formatReminderLabel } from "@/lib/i18n";
import type { CalendarEvent } from "@/lib/types";
import { cn } from "@/lib/utils";

interface EventDetailDialogProps {
  event: CalendarEvent | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (event: CalendarEvent) => void;
  onDelete: (event: CalendarEvent, scope: "instance" | "series") => Promise<void>;
}

export function EventDetailDialog({
  event,
  open,
  onOpenChange,
  onEdit,
  onDelete,
}: EventDetailDialogProps) {
  const { t } = useLocale();
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [scope, setScope] = React.useState<"instance" | "series">("instance");
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setConfirmDelete(false);
      setScope("instance");
    }
  }, [open]);

  if (!event) return null;

  const tone = getEventTone(event.colorId);
  const { start, end, allDay } = getEventDates(event);
  const isRecurring = Boolean(event.recurringEventId);
  const reminderMin = getPrimaryReminderMinutes(event);

  const dateLine = `${t.weekdaysLong[start.getDay()]}, ${start.getDate()} ${
    t.months[start.getMonth()]
  } ${start.getFullYear()}`;
  const timeLine = allDay ? t.allDay : `${formatTimeShort(start)} - ${formatTimeShort(end)}`;

  const handleConfirmDelete = async () => {
    setDeleting(true);
    try {
      await onDelete(event, isRecurring ? scope : "instance");
      onOpenChange(false);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <span
              className={cn(
                "inline-block h-2.5 w-2.5 rounded-full border",
                tone.bg,
                tone.border
              )}
              aria-hidden="true"
            />
            {isRecurring && (
              <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                <ArrowsClockwise size={12} weight="bold" />
                {t.recurringTitle}
              </span>
            )}
          </div>
          <DialogTitle className="text-xl font-semibold tracking-[-0.02em] leading-snug">
            {event.summary || "(Untitled)"}
          </DialogTitle>
          <DialogDescription className="sr-only">{dateLine}</DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex flex-col gap-3 text-sm text-ink-secondary">
          <div className="flex items-start gap-2.5">
            <Clock size={16} weight="bold" className="mt-0.5 shrink-0 text-ink-muted" />
            <div>
              <p className="text-ink font-medium">{dateLine}</p>
              <p className="font-mono text-xs text-ink-muted tabular-nums mt-0.5">{timeLine}</p>
            </div>
          </div>

          {event.location && (
            <div className="flex items-start gap-2.5">
              <MapPin size={16} weight="bold" className="mt-0.5 shrink-0 text-ink-muted" />
              <p className="break-words">{event.location}</p>
            </div>
          )}

          <div className="flex items-start gap-2.5">
            <Bell size={16} weight="bold" className="mt-0.5 shrink-0 text-ink-muted" />
            <p>{formatReminderLabel(reminderMin, t)}</p>
          </div>

          {event.description && (
            <div className="flex items-start gap-2.5 pt-1">
              <Note size={16} weight="bold" className="mt-0.5 shrink-0 text-ink-muted" />
              <p className="whitespace-pre-wrap break-words leading-relaxed">{event.description}</p>
            </div>
          )}

          {event.htmlLink && (
            <a
              href={event.htmlLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink underline underline-offset-4 w-fit mt-1"
            >
              <ArrowSquareOut size={14} weight="bold" />
              {t.openGoogle}
            </a>
          )}
        </div>

        {confirmDelete && (
          <div className="mt-4 rounded-md border border-danger/40 bg-danger-soft p-3 flex flex-col gap-2">
            <p className="text-xs font-semibold text-danger">{t.confirmDeleteTitle}</p>
            <p className="text-xs text-ink-secondary">{t.confirmDeleteBody}</p>
            {isRecurring && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setScope("instance")}
                  className={cn(
                    "px-2.5 py-1 rounded text-xs font-medium border cursor-pointer",
                    scope === "instance"
                      ? "bg-primary text-primary-ink border-primary"
                      : "bg-surface text-ink-secondary border-border"
                  )}
                >
                  {t.recurringInstance}
                </button>
                <button
                  type="button"
                  onClick={() => setScope("series")}
                  className={cn(
                    "px-2.5 py-1 rounded text-xs font-medium border cursor-pointer",
                    scope === "series"
                      ? "bg-primary text-primary-ink border-primary"
                      : "bg-surface text-ink-secondary border-border"
                  )}
                >
                  {t.recurringSeries}
                </button>
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={deleting}
                onClick={handleConfirmDelete}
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

        <div className="mt-5 flex items-center justify-between gap-2 border-t border-border pt-3">
          {!confirmDelete ? (
            <Button
              type="button"
              variant="ghost"
              className="text-danger hover:bg-danger-soft hover:text-danger"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash size={15} weight="bold" />
              {t.delete}
            </Button>
          ) : (
            <div />
          )}

          <Button
            type="button"
            variant="default"
            onClick={() => {
              onOpenChange(false);
              onEdit(event);
            }}
          >
            <PencilSimple size={15} weight="bold" />
            {t.edit}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
