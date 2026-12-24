// What a read-back says of the bot's forms (GET /v1/chat/:id): the offer under an answer as it
// stands now, the customer's message that sent one, and the bot's reply with what became of it.
// Read leniently: a part of another type is left out, and a value a newer backend adds passes through.
import type { BlueOffer } from './ndjson';
import { isRecord } from './shapes';

/** A form the customer sent, on the message that sent it. */
export interface BlueSubmission {
  offerId: string;
  title: string;
  /** What was sent, by the form's own labels, only while Blue keeps the request. */
  values?: { label: string; value: string }[];
}

/** A course the bot is having made, or has made, for this customer. */
export interface BlueCourse {
  state?: 'making' | 'ready' | 'refused' | 'failed' | (string & {});
  /** What the course is about; there once its subject has been checked. */
  card?: { title: string; description?: string; category?: string; image?: string; createdAt?: string };
  /** How far along it is while it is being made: `step`, from 0 to `of`. */
  progress?: { step: number; of: number };
  /** Not moving as it should: 'waiting' to start, or 'slow'. */
  delay?: 'waiting' | 'slow' | (string & {});
  /** Why it was turned down: 'off_topic' or 'nothing_in_documents'. */
  refused?: 'off_topic' | 'nothing_in_documents' | (string & {});
  /** The course's own page, open to anyone with the address. */
  page?: string;
}

/** What became of a sent form, on the bot's reply to it. */
export interface BlueOfferResult {
  offerId: string;
  /** 'sent', 'running' while someone or something works on it, then 'done' or 'failed'. */
  status: 'sent' | 'running' | 'done' | 'failed' | (string & {});
  /** How it ended, in the bot's words; already part of the reply's `text`. */
  outcome?: string;
  link?: string;
  /** A look-up found something, and when. What it found is never kept with the chat. */
  lookup?: { at: string };
  course?: BlueCourse;
  /** With a `course` you draw as a card: the words to show above it in place of the reply's `text` ("" for the card alone). */
  withCard?: string;
}

const text = (value: unknown): value is string => typeof value === 'string';
const some = (value: unknown): value is string => text(value) && value !== '';

/** An offer the app can show and press: never one the bot asks for in the chat itself (`inChat`), whose press is always refused. */
export function pressable(offer: unknown): offer is BlueOffer {
  return isRecord(offer) && some(offer.id) && offer.inChat !== true;
}

export function readSubmission(value: unknown): BlueSubmission | undefined {
  if (!isRecord(value) || !some(value.offerId)) return undefined;
  const values = Array.isArray(value.values)
    ? value.values.flatMap((v: unknown) => (isRecord(v) && text(v.label) && text(v.value) ? [{ label: v.label, value: v.value }] : []))
    : undefined;
  return { offerId: value.offerId, title: text(value.title) ? value.title : '', ...(values ? { values } : {}) };
}

function readCourse(value: unknown): BlueCourse | undefined {
  if (!isRecord(value)) return undefined;
  const { state, card, progress, delay, refused, page } = value;
  return {
    ...(some(state) ? { state } : {}),
    ...(isRecord(card) && some(card.title)
      ? {
          card: {
            title: card.title,
            ...(some(card.description) ? { description: card.description } : {}),
            ...(some(card.category) ? { category: card.category } : {}),
            ...(some(card.image) ? { image: card.image } : {}),
            ...(some(card.createdAt) ? { createdAt: card.createdAt } : {}),
          },
        }
      : {}),
    ...(isRecord(progress) && typeof progress.step === 'number' && typeof progress.of === 'number' ? { progress: { step: progress.step, of: progress.of } } : {}),
    ...(some(delay) ? { delay } : {}),
    ...(some(refused) ? { refused } : {}),
    ...(some(page) && /^https?:\/\//i.test(page) ? { page } : {}),
  };
}

export function readOfferResult(value: unknown): BlueOfferResult | undefined {
  if (!isRecord(value) || !some(value.offerId) || !some(value.status)) return undefined;
  const { lookup } = value;
  const course = readCourse(value.course);
  return {
    offerId: value.offerId,
    status: value.status,
    ...(some(value.outcome) ? { outcome: value.outcome } : {}),
    ...(some(value.link) ? { link: value.link } : {}),
    ...(isRecord(lookup) && some(lookup.at) ? { lookup: { at: lookup.at } } : {}),
    ...(course ? { course } : {}),
    ...(course && text(value.withCard) ? { withCard: value.withCard } : {}),
  };
}
