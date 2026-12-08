/**
 * Explicit state machines for transcribing and translating recordings.
 *
 * recordingWorkflow, the stage of a recording:
 *
 *   awaiting_transcriber ─▶ transcription ─▶ transcription_review ─▶ translation ─▶ translation_review ─▶ completed
 *                               ▲                   │                    ▲                  │
 *                               └──── returned ─────┘                    └──── returned ────┘
 *
 * The person managing the work assigns a transcriber (and a translator). The transcriber divides the recording into
 * segments, transcribes each in Twi and submits the transcription. A reviewer approves each segment or returns it with
 * a note; once every segment has been decided, the recording goes back to the transcriber if any were returned,
 * otherwise on to translation. Translation into English follows the same pattern. The review outcomes are system
 * steps, taken when the last submitted segment is decided.
 *
 * textWorkflow, the state of one segment's Twi or English text:
 *
 *   draft ─▶ submitted ─▶ approved
 *     ▲          │
 *     └─ returned ◀┘
 *
 * @author Kwasi Adabo Boakye
 */

import { defineMachine } from '../utils/stateMachine.js';
import { RECORDING_STATUSES, TEXT_STATUSES } from '../database/models/audiovisual.js';

export const recordingWorkflow = defineMachine({
  name: 'recording',
  states: RECORDING_STATUSES,
  transitions: {
    assign: { from: ['awaiting_transcriber'], to: 'transcription', perm: 'av.manage' },
    submit_transcription: { from: ['transcription'], to: 'transcription_review', perm: 'av.transcribe' },
    submit_translation: { from: ['translation'], to: 'translation_review', perm: 'av.translate' },

    // Steps the application takes once the last submitted segment is decided.
    transcription_returned: { from: ['transcription_review'], to: 'transcription', system: true },
    transcription_approved: { from: ['transcription_review'], to: 'translation', system: true },
    translation_returned: { from: ['translation_review'], to: 'translation', system: true },
    translation_approved: { from: ['translation_review'], to: 'completed', system: true },
  },
});

export const textWorkflow = defineMachine({
  name: 'segment',
  states: TEXT_STATUSES,
  transitions: {
    // Editing a returned text makes it a draft again; the reviewer's note stays until it is resubmitted.
    edit: { from: ['draft', 'returned'], to: 'draft', system: true },
    submit: { from: ['draft', 'returned'], to: 'submitted', system: true },
    approve: { from: ['submitted'], to: 'approved', perm: 'av.review' },
    return: { from: ['submitted'], to: 'returned', perm: 'av.review', noteRequired: true },
  },
});

// The recording stages in which each layer is worked on and reviewed.
export const LAYER_STAGES = {
  twi: { work: 'transcription', review: 'transcription_review', perm: 'av.transcribe', assignee: 'transcriberId' },
  english: { work: 'translation', review: 'translation_review', perm: 'av.translate', assignee: 'translatorId' },
};
