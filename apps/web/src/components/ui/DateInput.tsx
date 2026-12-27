'use client';

import { useEffect, useId, useRef, useState } from 'react';

import { formatCalendarDate, parseCalendarDate } from '@/lib/clinic-time';

type DateInputProps = {
  id?: string;
  value: string;
  onValueChange: (date: string) => void;
  min?: string | undefined;
  max?: string | undefined;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  calendarLabel?: string;
  clearOnInvalid?: boolean;
  'aria-label'?: string;
  'aria-invalid'?: boolean | undefined;
  'aria-describedby'?: string | undefined;
};

const DATE_FORMAT_MESSAGE = 'Enter a valid date in DD/MM/YYYY format.';

function parseEnteredDate(value: string): string | null {
  const input = value.trim();
  const parts =
    /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(input) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(input);
  const iso = parts
    ? `${parts[3]}-${parts[2]!.padStart(2, '0')}-${parts[1]!.padStart(2, '0')}`
    : input;
  return parseCalendarDate(iso) ? iso : null;
}

export function DateInput({
  value,
  onValueChange,
  min,
  max,
  disabled = false,
  required = false,
  className = '',
  calendarLabel = 'Open calendar',
  clearOnInvalid = false,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
  ...inputProps
}: DateInputProps) {
  const field = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const [draft, setDraft] = useState<{ text: string; value: string } | null>(null);
  const draftText = draft?.value === value ? draft.text : undefined;
  const invalid = draftText !== undefined;

  useEffect(() => {
    field.current?.setCustomValidity(invalid ? DATE_FORMAT_MESSAGE : '');
  }, [invalid]);

  function selectDate(date: string) {
    setDraft(null);
    if (date !== value) onValueChange(date);
  }

  function editDate(text: string) {
    const date = required || text.trim() ? parseEnteredDate(text) : '';
    if (date === null) {
      setDraft({ text, value: clearOnInvalid ? '' : value });
      if (clearOnInvalid && value) onValueChange('');
    } else {
      selectDate(date);
    }
  }

  function openCalendar() {
    const datePicker = picker.current;
    if (!datePicker) return;
    if (typeof datePicker.showPicker === 'function') {
      try {
        datePicker.showPicker();
        return;
      } catch {
        // Some browsers restrict showPicker in embedded contexts.
      }
    }
    datePicker.focus();
    datePicker.click();
  }

  return (
    <span
      className={`relative flex min-w-0 items-center data-[invalid=true]:border-red-400 ${className}`}
      data-invalid={invalid || ariaInvalid || undefined}
    >
      <input
        {...inputProps}
        ref={field}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="DD/MM/YYYY"
        maxLength={10}
        value={draftText ?? formatCalendarDate(value)}
        disabled={disabled}
        required={required}
        aria-invalid={invalid || ariaInvalid || undefined}
        aria-describedby={
          [ariaDescribedBy, invalid ? errorId : null].filter(Boolean).join(' ') || undefined
        }
        onChange={(event) => editDate(event.target.value)}
        onBlur={(event) => {
          if (invalid && !event.currentTarget.form && !clearOnInvalid) setDraft(null);
        }}
        className="w-full min-w-0 bg-transparent pr-6 text-inherit outline-none aria-invalid:text-red-700"
      />
      {/* Keep the picker out of the parent form's validation. */}
      <input
        ref={picker}
        type="date"
        form=""
        tabIndex={-1}
        aria-hidden="true"
        min={min}
        max={max}
        disabled={disabled}
        value={value}
        onChange={(event) => editDate(event.target.value)}
        className="pointer-events-none absolute right-0 top-0 h-full w-8 opacity-0"
      />
      <button
        type="button"
        aria-label={calendarLabel}
        onClick={openCalendar}
        disabled={disabled}
        className="absolute inset-y-0 right-0 inline-flex w-8 items-center justify-center rounded-lg text-slate-500 hover:text-brand-700 focus-visible:outline-brand-600 disabled:text-slate-300"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="h-4 w-4"
          aria-hidden="true"
        >
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 10h18M8 3v4m8-4v4" />
        </svg>
      </button>
      {invalid ? (
        <span id={errorId} className="sr-only">
          {DATE_FORMAT_MESSAGE}
        </span>
      ) : null}
    </span>
  );
}
