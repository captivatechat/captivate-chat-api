// A form's fields as the backend sends them in an offer (its ActionOffer's `fields`, src/shared/
// bot-actions/types.ts at backend dev 45018020), and the newer kinds an app draws with
// draws: ['form-kinds'] (sdk-parity spec D6 (a)). Without that word the backend sends each newer
// kind as a kind every app draws (its plainOffer): a date and time as `text`, pick several and a
// rating as `choice`, a stepper as `choice` or `number`. `address` is never sent to an app as its
// own kind: it comes as `text` until a later decision (D6).

/** A form field's kind. The last four come only to an app whose draws hold 'form-kinds'. */
export type BlueFieldKind =
  | 'text'
  | 'long_text'
  | 'email'
  | 'phone'
  | 'number'
  | 'date'
  | 'choice'
  | 'yes_no'
  | 'date_time'
  | 'multi_choice'
  | 'stepper'
  | 'rating';

interface BlueFieldBase {
  /** The value's key in sendAction's `values`; never shown. */
  name: string;
  /** What the customer is asked, at most 60 characters. */
  label: string;
  required: boolean;
  /** A prefilled value, only while the offer is open. */
  value?: string;
  /** A look-up's address part. */
  slot?: true;
}

/** A date and a time, kept as wall time: the press value "2026-11-14T10:00" (an <input type="datetime-local">'s). */
export interface BlueDateTimeField extends BlueFieldBase {
  kind: 'date_time';
}

/** Pick several: one or more of `options`, at most `max`. Pressed as a list of picks (or one a line). */
export interface BlueMultiChoiceField extends BlueFieldBase {
  kind: 'multi_choice';
  /** 2 to 20, at most 60 characters each. */
  options: string[];
  /** The most picks; all of them when missing. */
  max?: number;
}

/** A whole number with − and +, from `min` to `max` by `step` (the backend's 1, 10 and 1 when missing). */
export interface BlueStepperField extends BlueFieldBase {
  kind: 'stepper';
  min?: number;
  max?: number;
  step?: number;
}

/** 1 to 5 stars, pressed as the figure ("4"). */
export interface BlueRatingField extends BlueFieldBase {
  kind: 'rating';
}

/** Pick one of `options`. */
export interface BlueChoiceField extends BlueFieldBase {
  kind: 'choice';
  options: string[];
}

/** Every other kind: a text box of its kind; a yes or no pressed as "yes" or "no" (or true and false). */
export interface BluePlainField extends BlueFieldBase {
  kind: 'text' | 'long_text' | 'email' | 'phone' | 'number' | 'date' | 'yes_no';
}

/** One field of an offer's form, as the backend sends it. */
export type BlueOfferField =
  | BluePlainField
  | BlueChoiceField
  | BlueDateTimeField
  | BlueMultiChoiceField
  | BlueStepperField
  | BlueRatingField;

/**
 * One value in sendAction's `values`: text; a number as its digits; true and false as "yes" and
 * "no"; and, while the app draws 'form-kinds', a pick several field's picks as a list.
 */
export type BlueFormValue = string | number | boolean | readonly string[];

/** The earliest year a date and time takes (the backend's FIRST_YEAR): a native box gives "0026-…" while its year is half typed. */
const FIRST_YEAR = 1900;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * Whether a value is a date and time as the backend keeps it: wall time "YYYY-MM-DDTHH:MM", a real
 * day from 1900 on, a real time. A port of the backend's dateTimeParts (src/shared/bot-actions/
 * utils.ts): what its check takes for a `date_time` field.
 */
export function isDateTimeValue(value: string): boolean {
  const m = DATE_TIME.exec(value);
  if (!m) return false;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  // Its year as given: Date.UTC would read a year under 100 as 19xx.
  const date = new Date(0);
  date.setUTCFullYear(y, mo - 1, d);
  return y >= FIRST_YEAR && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d && h < 24 && mi < 60;
}

/**
 * Pick several's picks as the backend takes them: one a line (its picksOf reads them back). Null
 * when a pick isn't text or holds a line break, which would read as two picks.
 */
export function picksValue(picks: readonly unknown[]): string | null {
  if (!picks.every((p): p is string => typeof p === 'string' && !/[\r\n]/.test(p))) return null;
  return picks.join('\n');
}
