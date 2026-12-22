"use client";

import * as React from "react";
import { Trash } from "@phosphor-icons/react";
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
import { Label } from "./ui/form-controls";
import type {
  CreateMoneyTransactionInput,
  MoneyTransaction,
  MoneyTransactionType,
  UpdateMoneyTransactionInput,
} from "@/lib/types";
import { cn, toDateOnlyString } from "@/lib/utils";

export const EXPENSE_CATEGORIES = [
  "Makan",
  "Transport",
  "Tagihan",
  "Belanja",
  "Kesehatan",
  "Hiburan",
  "Pendidikan",
  "Lainnya",
];

export const INCOME_CATEGORIES = [
  "Gaji",
  "Freelance",
  "Bonus",
  "Investasi",
  "Lainnya",
];

export function formatIdr(amount: number): string {
  const abs = Math.abs(Math.round(amount));
  const formatted = new Intl.NumberFormat("id-ID").format(abs);
  return amount < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

interface MoneyTransactionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  initialTx?: MoneyTransaction | null;
  onCreate: (input: CreateMoneyTransactionInput) => Promise<void>;
  onUpdate: (input: UpdateMoneyTransactionInput) => Promise<void>;
  onDelete?: (tx: MoneyTransaction) => Promise<void>;
}

export function MoneyTransactionModal({
  open,
  onOpenChange,
  mode,
  initialTx,
  onCreate,
  onUpdate,
  onDelete,
}: MoneyTransactionModalProps) {
  const { t } = useLocale();
  const [type, setType] = React.useState<MoneyTransactionType>("expense");
  const [date, setDate] = React.useState(() => toDateOnlyString(new Date()));
  const [amountInput, setAmountInput] = React.useState("");
  const [category, setCategory] = React.useState("Makan");
  const [note, setNote] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmDelete(false);

    if (mode === "edit" && initialTx) {
      setType(initialTx.type);
      setDate(initialTx.date);
      setAmountInput(String(initialTx.amount));
      setCategory(initialTx.category);
      setNote(initialTx.note || "");
    } else {
      setType("expense");
      setDate(toDateOnlyString(new Date()));
      setAmountInput("");
      setCategory(EXPENSE_CATEGORIES[0]);
      setNote("");
    }
  }, [open, mode, initialTx]);

  const categories = type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  const handleSwitchType = (next: MoneyTransactionType) => {
    setType(next);
    const nextList = next === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
    if (!nextList.includes(category)) {
      setCategory(nextList[0]);
    }
  };

  const parsedAmount = Number(amountInput.replace(/[^\d]/g, ""));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError(t.moneyValidationAmount);
      return;
    }
    const trimmedCategory = category.trim();
    if (!trimmedCategory) {
      setError(t.moneyValidationCategory);
      return;
    }

    setSubmitting(true);
    try {
      const payload: CreateMoneyTransactionInput = {
        date,
        type,
        amount: parsedAmount,
        category: trimmedCategory,
        note: note.trim(),
      };

      if (mode === "edit" && initialTx) {
        await onUpdate({ id: initialTx.id, ...payload });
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
    if (!initialTx || !onDelete) return;
    setDeleting(true);
    try {
      await onDelete(initialTx);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.toastError);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-semibold tracking-[-0.02em]">
            {mode === "edit" ? t.moneyEdit : t.moneyAdd}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {mode === "edit" ? t.moneyEdit : t.moneyAdd}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-1.5 rounded-md border border-border bg-surface-subtle p-1">
            <button
              type="button"
              onClick={() => handleSwitchType("expense")}
              aria-pressed={type === "expense"}
              className={cn(
                "h-9 rounded-[5px] text-xs font-semibold transition-colors cursor-pointer",
                type === "expense"
                  ? "bg-surface text-[#852926] dark:text-[#f2bbb9] border border-border"
                  : "text-ink-muted hover:text-ink border border-transparent"
              )}
            >
              {t.moneyExpense}
            </button>
            <button
              type="button"
              onClick={() => handleSwitchType("income")}
              aria-pressed={type === "income"}
              className={cn(
                "h-9 rounded-[5px] text-xs font-semibold transition-colors cursor-pointer",
                type === "income"
                  ? "bg-surface text-[#234d26] dark:text-[#b8deb9] border border-border"
                  : "text-ink-muted hover:text-ink border border-transparent"
              )}
            >
              {t.moneyIncome}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tx-amount">{t.moneyFieldAmount}</Label>
              <Input
                id="tx-amount"
                type="text"
                inputMode="numeric"
                autoFocus
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value.replace(/[^\d]/g, ""))}
                placeholder="50000"
                className="font-mono tabular-nums"
              />
              {parsedAmount > 0 && (
                <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                  {formatIdr(parsedAmount)}
                </span>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="tx-date">{t.moneyFieldDate}</Label>
              <Input
                id="tx-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="font-mono text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tx-category">{t.moneyFieldCategory}</Label>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={cn(
                    "px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer",
                    category === cat
                      ? "bg-primary text-primary-ink border-primary"
                      : "bg-surface text-ink-secondary border-border hover:bg-surface-subtle"
                  )}
                >
                  {cat}
                </button>
              ))}
            </div>
            <Input
              id="tx-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 h-9 text-xs"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tx-note">{t.moneyFieldNote}</Label>
            <Textarea
              id="tx-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.moneyFieldNotePlaceholder}
              className="min-h-[68px]"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger"
            >
              {error}
            </div>
          )}

          {confirmDelete && mode === "edit" && (
            <div className="rounded-md border border-danger/40 bg-danger-soft p-3 flex flex-col gap-2">
              <p className="text-xs font-semibold text-danger">{t.moneyConfirmDeleteTitle}</p>
              <p className="text-xs text-ink-secondary">{t.moneyConfirmDeleteBody}</p>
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

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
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
                {submitting ? t.saving : t.save}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
