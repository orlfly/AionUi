/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

const pad = (value: number): string => String(value).padStart(2, '0');

/** Parse a Kaneo timestamp or date-only string into a local Date. */
export const parseKaneoDate = (value?: string | null): Date | null => {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Kaneo date fields are calendar dates serialized at midnight UTC. Parse
  // both the bare date and that timestamp shape as a local calendar date so
  // negative timezones do not shift it to the previous day.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.000)?Z)?$/.exec(trimmed);
  if (dateOnly) {
    return new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/** `YYYY-MM-DD` for an `<input type="date">`. */
export const toDateInputValue = (value?: string | null): string => {
  const date = parseKaneoDate(value);
  if (!date) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** `YYYY-MM-DDTHH:mm` for an `<input type="datetime-local">`. */
export const toDateTimeInputValue = (value?: string | null): string => {
  const date = parseKaneoDate(value);
  if (!date) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(
    date.getMinutes()
  )}`;
};

/** Convert a date input value to an ISO timestamp Kaneo accepts. */
export const toKaneoDate = (value?: string | null): string | undefined => {
  if (!value) return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  return `${match[1]}-${match[2]}-${match[3]}T00:00:00.000Z`;
};

export const isSameDay = (left: Date, right: Date): boolean =>
  left.getFullYear() === right.getFullYear() &&
  left.getMonth() === right.getMonth() &&
  left.getDate() === right.getDate();

export const isToday = (date: Date): boolean => isSameDay(date, new Date());

export const startOfDay = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), date.getDate());

export const addDays = (date: Date, days: number): Date => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

export const startOfMonth = (date: Date): Date => new Date(date.getFullYear(), date.getMonth(), 1);

export const endOfMonth = (date: Date): Date => new Date(date.getFullYear(), date.getMonth() + 1, 0);

export const formatShortDate = (value: string | null | undefined, locale: string): string => {
  const date = parseKaneoDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(date);
};

export const formatDateTime = (value: string | null | undefined, locale: string): string => {
  const date = parseKaneoDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(
    date
  );
};

export const isOverdue = (value?: string | null): boolean => {
  const date = parseKaneoDate(value);
  if (!date) return false;
  const today = startOfDay(new Date());
  return startOfDay(date).getTime() < today.getTime();
};

export const isDueSoon = (value?: string | null): boolean => {
  const date = parseKaneoDate(value);
  if (!date) return false;
  const today = startOfDay(new Date());
  const due = startOfDay(date);
  const diffDays = Math.round((due.getTime() - today.getTime()) / 86_400_000);
  return diffDays >= 0 && diffDays <= 2;
};
