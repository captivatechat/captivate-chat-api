import { CaptivateChatAPI } from './api/CaptivateChatAPI';
import { CaptivateChatManager } from './api/CaptivateChatManager';
import { CaptivateChatFileManager, TtlDays } from './api/CaptivateChatFileManager';
import { isBlueKey } from './api/blue/keys';
import { renumber } from './api/blue/citations';
import { leadSplit } from './api/blue/layout';
import { isDateTimeValue } from './api/blue/forms';
import { tellMoreText, youtubeId } from './api/blue/visual-links';
import type { BlueAnswer, BlueDeltaInfo, BlueStepInfo } from './api/blue/answer';
import type { BlueDraw, BlueStage } from './api/blue/layout';
import type {
  BlueAnsweredBy,
  BlueLevel,
  BlueLevelChoice,
  BlueLevelLimit,
  BlueLevelLimited,
  BlueModelChoice,
  BlueModelMark,
  BlueSendOptions,
} from './api/blue/models';
import type { BlueModelChoiceKept, TranscriptEntry } from './api/blue/shapes';
import type { BlueTranscriptFile, BlueTranscriptFormat } from './api/blue/transport';
import type { BlueCourse, BlueOfferResult, BlueSubmission } from './api/blue/results';
import type { BlueOffer, BluePicture, BlueSource } from './api/blue/ndjson';
import type {
  BlueChoiceField,
  BlueDateTimeField,
  BlueFieldKind,
  BlueFormValue,
  BlueMultiChoiceField,
  BlueOfferField,
  BluePlainField,
  BlueRatingField,
  BlueStepperField,
} from './api/blue/forms';
import type {
  BlueDiagram,
  BlueNumbers,
  BlueOptions,
  BluePlace,
  BlueSteps,
  BlueTable,
  BlueUnknownVisual,
  BlueVideo,
  BlueVisual,
} from './api/blue/visuals';
import type { MessageContent, MessagePart, MessageSender } from './api/Conversation';



// Attach to window for browser global usage
if (typeof window !== 'undefined') {
  // @ts-ignore
  window.CaptivateChatAPI = CaptivateChatAPI;
  // @ts-ignore
  window.CaptivateChatManager = CaptivateChatManager;
  // @ts-ignore
  window.CaptivateChatFileManager = CaptivateChatFileManager;
}

export type { TtlDays, BlueAnswer, BluePicture, BlueSource, MessageContent, MessagePart, MessageSender };
export type { BlueDraw, BlueStage, BlueDeltaInfo, BlueStepInfo };
// Choose the AI and how carefully: getChoices(), sendMessage's options, and the three events.
export type { BlueLevel, BlueLevelChoice, BlueModelChoice, BlueModelMark, BlueSendOptions, BlueAnsweredBy, BlueLevelLimited, BlueLevelLimit, BlueModelChoiceKept };
// A chat opened again: getTranscript()'s entries, and what became of a sent form.
export type { TranscriptEntry as BlueTranscriptEntry, BlueSubmission, BlueOfferResult, BlueCourse, BlueTranscriptFile, BlueTranscriptFormat };
// BlueOptions is the plan cards' model (spec §3.2); Blue mode's own options are CaptivateChatAPIOptions' members.
export type { BlueVisual, BlueTable, BlueNumbers, BlueSteps, BlueOptions, BluePlace, BlueVideo, BlueDiagram, BlueUnknownVisual };
// A form's fields (sdk-parity spec D6 (a)): the newer kinds with draws: ['form-kinds'].
export type { BlueOffer, BlueOfferField, BlueFieldKind, BlueFormValue, BluePlainField, BlueChoiceField, BlueDateTimeField, BlueMultiChoiceField, BlueStepperField, BlueRatingField };
export { CaptivateChatAPI, CaptivateChatManager, CaptivateChatFileManager, isBlueKey, renumber, tellMoreText, leadSplit, youtubeId, isDateTimeValue };