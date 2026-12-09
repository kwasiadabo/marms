/**
 * One recording: the player and the segment-by-segment workspace.
 *
 * - Whoever manages the work adds the video or sound file, changes the details and assigns the transcriber and the
 *   translator.
 * - The transcriber divides the recording into segments as it plays ("End segment here" closes a segment at the
 *   current time), writes the speaker and the Twi text of each, and submits the transcription.
 * - A reviewer (never the transcriber) approves each segment or returns it with a note; returned segments go back to
 *   the transcriber, and once all are approved the recording moves to translation.
 * - The translator writes the English for each approved Twi segment, and the same review follows.
 *
 * Clicking a segment's time plays the recording from there. Every change and decision is kept and can be seen from
 * each segment's history. The transcript can be downloaded as text or as subtitles.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Check,
  CornerUpLeft,
  Download,
  History,
  Pencil,
  Play,
  Plus,
  Rewind,
  Send,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { useApi, useApiMutation, post, patch, put, del } from '../../lib/query.js';
import { api, API_BASE, download, errorMessage, fieldErrors } from '../../lib/api.js';
import { PageHeader } from '../../components/layout/PageHeader.jsx';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  MetaList,
  PageLoader,
  Select,
  StatusBadge,
  Textarea,
  cn,
} from '../../components/ui/index.js';
import { fmtDate, fmtDateTime } from '../../utils/format.js';
import { RECORDING_STATUS, RECORDING_TONE, REVISION_ACTION, TEXT_STATUS, clock, hours, parseClock } from './labels.js';

const TEXT_TONE = { draft: 'draft', submitted: 'submitted', approved: 'approved', returned: 'rejected' };

/**
 * Reads the length of a media file in the browser, so it can be stored with the upload.
 *
 * @param {File} file The chosen file.
 * @returns {Promise<number|null>} Seconds, or null when the browser cannot read it.
 */
function mediaLength(file) {
  return new Promise((resolve) => {
    const el = document.createElement(file.type.startsWith('audio') ? 'audio' : 'video');
    const url = URL.createObjectURL(file);
    const done = (v) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    el.preload = 'metadata';
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? el.duration : null);
    el.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    el.src = url;
  });
}

/**
 * The file panel: the player, or an upload form when there is no file yet (or to replace it).
 *
 * @param {object} props
 * @param {object} props.r The recording.
 * @param {import('react').RefObject<HTMLMediaElement>} props.player The media element.
 * @param {Array<object>} props.queryKey
 * @returns {JSX.Element}
 */
function MediaPanel({ r, player, queryKey }) {
  const [progress, setProgress] = useState(null);
  const upload = useApiMutation(
    async (file) => {
      const fd = new FormData();
      const secs = await mediaLength(file);
      if (secs) fd.append('durationSeconds', String(Math.round(secs)));
      fd.append('file', file);
      return api
        .post(`/recordings/${r.id}/media`, fd, {
          timeout: 0,
          onUploadProgress: (e) => setProgress(Math.round((e.loaded / (e.total || 1)) * 100)),
        })
        .then((res) => res.data);
    },
    {
      success: 'File added',
      invalidate: [queryKey, 'recordings'],
      onSuccess: () => setProgress(null),
      onError: () => setProgress(null),
    },
  );
  const src = `${API_BASE}/recordings/${r.id}/media`;
  const isAudio = r.mediaType?.startsWith('audio');
  const picker = (label) =>
    r.can.manage && (
      <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-brand-700 hover:underline">
        <Upload className="h-4 w-4" aria-hidden />
        {upload.isPending ? `Uploading… ${progress ?? 0}%` : label}
        <input
          type="file"
          className="sr-only"
          accept="video/*,audio/*,.mkv,.avi"
          disabled={upload.isPending}
          onChange={(e) => {
            const file = e.target.files[0];
            e.target.value = '';
            if (file) upload.mutate(file);
          }}
        />
      </label>
    );
  if (!r.hasMedia)
    return (
      <Card className="p-6 text-center">
        <p className="mb-2 font-semibold">No file yet</p>
        <p className="mb-3 text-sm text-ink-soft">
          MP4 or WebM video, or MP3, M4A, WAV or Ogg sound, play here. MOV, AVI and MKV are kept but must be downloaded.
        </p>
        {picker('Choose the video or sound file')}
      </Card>
    );
  return (
    <Card className="overflow-hidden">
      {r.playable ? (
        isAudio ? (
          <audio ref={player} src={src} controls preload="metadata" className="w-full p-3" />
        ) : (
          <video ref={player} src={src} controls preload="metadata" className="max-h-[42vh] w-full bg-black" />
        )
      ) : (
        <Alert className="m-3" title="This format does not play in the browser">
          Download it to play it, and write the times as you go.
        </Alert>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-xs text-ink-soft">
        <span className="truncate">{r.originalFilename}</span>
        {r.durationSeconds ? <span>{hours(r.durationSeconds)}</span> : null}
        {r.malwareStatus === 'skipped' && <Badge tone="amber">Not virus-checked</Badge>}
        <button
          type="button"
          className="font-semibold text-brand-700 hover:underline"
          onClick={() => download(`/recordings/${r.id}/media?download=1`).catch((e) => toast.error(errorMessage(e)))}
        >
          Download
        </button>
        <span className="ml-auto">{picker('Replace the file')}</span>
      </div>
    </Card>
  );
}

/**
 * Assigns the transcriber and the translator.
 *
 * @param {object} props
 * @param {object|null} props.r The recording, or null when closed.
 * @param {Array<object>} props.queryKey
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
function AssignDialog({ r, queryKey, onClose }) {
  const { data } = useApi('av-people', r ? '/recordings/people' : null);
  const people = data?.data || { transcribers: [], translators: [] };
  const [v, setV] = useState({ transcriberId: '', translatorId: '' });
  const [openedFor, setOpenedFor] = useState(null);
  if (r !== openedFor) {
    setOpenedFor(r);
    setV({ transcriberId: r?.transcriberId || '', translatorId: r?.translatorId || '' });
  }
  const save = useApiMutation(() => put(`/recordings/${r.id}/assignment`, v), {
    success: 'Assigned; they have been told',
    invalidate: [queryKey, 'recordings', 'recordings-backlog'],
    onSuccess: onClose,
  });
  return (
    <Dialog
      open={Boolean(r)}
      onClose={onClose}
      title="Assign the work"
      description="The translator is told when the transcription is approved."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!v.transcriberId} loading={save.isPending} onClick={() => save.mutate()}>
            Assign
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Transcriber (Twi)" required>
          <Select
            value={v.transcriberId}
            onChange={(e) => setV({ ...v, transcriberId: e.target.value })}
            placeholder="Choose a transcriber"
          >
            {people.transcribers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Translator (English)">
          <Select
            value={v.translatorId}
            onChange={(e) => setV({ ...v, translatorId: e.target.value })}
            placeholder="Choose later"
          >
            {people.translators.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Dialog>
  );
}

/**
 * Changes the recording's details.
 *
 * @param {object} props
 * @param {object|null} props.r
 * @param {Array<object>} props.queryKey
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
function DetailsDialog({ r, queryKey, onClose }) {
  const keys = ['recordedOn', 'event', 'parties', 'place', 'language', 'notes'];
  const [v, setV] = useState({});
  const [errors, setErrors] = useState({});
  const [openedFor, setOpenedFor] = useState(null);
  if (r !== openedFor) {
    setOpenedFor(r);
    setV(r ? Object.fromEntries(keys.map((k) => [k, r[k] ?? ''])) : {});
  }
  const save = useApiMutation(() => patch(`/recordings/${r.id}`, { ...v, version: r.version }), {
    success: 'Saved',
    invalidate: [queryKey, 'recordings'],
    onSuccess: onClose,
    onError: (err) => setErrors(fieldErrors(err)),
  });
  const bind = (k) => ({ value: v[k] ?? '', onChange: (e) => setV({ ...v, [k]: e.target.value }) });
  return (
    <Dialog
      open={Boolean(r)}
      onClose={onClose}
      size="lg"
      title="Recording details"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Date recorded" error={errors.recordedOn}>
          <Input type="date" {...bind('recordedOn')} />
        </Field>
        <Field label="Language spoken" error={errors.language}>
          <Input {...bind('language')} maxLength={100} />
        </Field>
        <Field label="Case or event" error={errors.event} className="sm:col-span-2">
          <Input {...bind('event')} maxLength={500} />
        </Field>
        <Field label="Parties" error={errors.parties} className="sm:col-span-2">
          <Input {...bind('parties')} maxLength={1000} />
        </Field>
        <Field label="Place" error={errors.place}>
          <Input {...bind('place')} maxLength={255} />
        </Field>
        <Field label="Notes" error={errors.notes} className="sm:col-span-2">
          <Textarea rows={2} {...bind('notes')} maxLength={2000} />
        </Field>
      </div>
    </Dialog>
  );
}

/**
 * Every change and decision on a segment.
 *
 * @param {object} props
 * @param {string} props.recordingId
 * @param {object|null} props.segment The segment, or null when closed.
 * @param {() => void} props.onClose
 * @returns {JSX.Element}
 */
function RevisionsDialog({ recordingId, segment, onClose }) {
  const { data, isLoading } = useApi(
    ['segment-revisions', segment?.id],
    segment ? `/recordings/${recordingId}/segments/${segment.id}/revisions` : null,
  );
  return (
    <Dialog
      open={Boolean(segment)}
      onClose={onClose}
      size="lg"
      title="Segment history"
      description={segment ? `${clock(segment.startMs)}–${clock(segment.endMs)}` : ''}
    >
      {isLoading ? (
        <PageLoader />
      ) : (
        <ol className="max-h-[60vh] space-y-3 overflow-y-auto">
          {(data?.data || []).map((h) => (
            <li key={h.id} className="rounded-lg border border-line p-3 text-sm">
              <p className="text-xs text-ink-soft">
                <span className="font-semibold text-ink">{REVISION_ACTION[h.action]}</span> ·{' '}
                {h.layer === 'twi' ? 'Twi' : 'English'} · {h.user?.fullName} · {fmtDateTime(h.createdAt)}
              </p>
              {h.note && <p className="mt-1 text-amber-800">Note: {h.note}</p>}
              {h.text && <p className="mt-1 whitespace-pre-wrap">{h.text}</p>}
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}

/**
 * One segment: its times (click to play from there), speaker and text, edited or reviewed according to the stage.
 *
 * @param {object} props
 * @param {object} props.r The recording.
 * @param {object} props.s The segment.
 * @param {(ms: number) => void} props.onSeek Plays from a time.
 * @param {() => number} props.now The player's current time in milliseconds.
 * @param {(s: object) => void} props.onHistory Opens the history.
 * @param {Array<object>} props.queryKey
 * @returns {JSX.Element}
 */
function SegmentRow({ r, s, onSeek, now, onHistory, queryKey }) {
  const layer = r.layer;
  const textKey = layer === 'english' ? 'englishText' : 'twiText';
  const statusKey = layer === 'english' ? 'englishStatus' : 'twiStatus';
  const noteKey = layer === 'english' ? 'englishNote' : 'twiNote';
  const status = layer ? s[statusKey] : null;
  const editable = r.can.work && ['draft', 'returned'].includes(status);
  const reviewing = r.can.review && status === 'submitted';
  const [v, setV] = useState({
    text: s[textKey] || '',
    speaker: s.speaker || '',
    start: clock(s.startMs),
    end: clock(s.endMs),
  });
  const [returning, setReturning] = useState(null);
  const dirty =
    v.text !== (s[textKey] || '') ||
    (layer === 'twi' &&
      (v.speaker !== (s.speaker || '') || parseClock(v.start) !== s.startMs || parseClock(v.end) !== s.endMs));
  const save = useApiMutation(
    () =>
      patch(`/recordings/${r.id}/segments/${s.id}`, {
        version: s.version,
        layer,
        text: v.text,
        ...(layer === 'twi'
          ? { speaker: v.speaker, startMs: parseClock(v.start) ?? s.startMs, endMs: parseClock(v.end) ?? s.endMs }
          : {}),
      }),
    { invalidate: [queryKey] },
  );
  const remove = useApiMutation(() => del(`/recordings/${r.id}/segments/${s.id}`), {
    success: 'Segment removed',
    invalidate: [queryKey],
  });
  const decide = useApiMutation((d) => post(`/recordings/${r.id}/review`, { decisions: [{ segmentId: s.id, ...d }] }), {
    success: (res) =>
      res.meta.outcome === 'returned'
        ? 'Review finished: returned segments go back for correction'
        : res.meta.outcome === 'approved'
          ? 'Review finished: all approved'
          : 'Decision saved',
    invalidate: [queryKey, 'recordings', 'recordings-backlog'],
    onSuccess: () => setReturning(null),
  });
  const ownText = (field, label) => (
    <div>
      <p className="mb-0.5 text-[11px] font-semibold text-ink-soft uppercase">{label}</p>
      <p className="whitespace-pre-wrap">{s[field] || <span className="text-ink-soft">—</span>}</p>
    </div>
  );
  return (
    <li className={cn('px-4 py-3', status === 'returned' && 'bg-amber-50/50')}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        <button
          type="button"
          className="inline-flex items-center gap-1 rounded-md bg-canvas px-2 py-0.5 font-mono text-xs font-semibold hover:bg-brand-50"
          onClick={() => onSeek(s.startMs)}
          title="Play from here"
        >
          <Play className="h-3 w-3" aria-hidden />
          {clock(s.startMs)}–{clock(s.endMs)}
        </button>
        {s.speaker && layer !== 'twi' && <span className="font-semibold">{s.speaker}</span>}
        {layer && <StatusBadge status={TEXT_TONE[status]} label={TEXT_STATUS[status]} />}
        {layer === 'english' && (
          <span className="text-xs text-ink-soft">Twi {TEXT_STATUS[s.twiStatus].toLowerCase()}</span>
        )}
        <span className="ml-auto flex gap-1">
          <Button size="sm" variant="ghost" icon={History} onClick={() => onHistory(s)}>
            History
          </Button>
          {r.can.segment && s.twiStatus !== 'approved' && (
            <Button size="sm" variant="ghost" icon={Trash2} loading={remove.isPending} onClick={() => remove.mutate()}>
              Remove
            </Button>
          )}
        </span>
      </div>
      {s[noteKey] && status !== 'approved' && (
        <p className="mb-2 rounded-md bg-amber-100/60 px-3 py-1.5 text-sm text-amber-900">
          <CornerUpLeft className="mr-1 inline h-3.5 w-3.5" aria-hidden />
          {s[noteKey]}
        </p>
      )}

      {editable ? (
        <div className="space-y-2">
          {layer === 'twi' ? (
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-24">
                <Field label="Start">
                  <Input
                    className="h-8 font-mono text-xs"
                    value={v.start}
                    onChange={(e) => setV({ ...v, start: e.target.value })}
                  />
                </Field>
              </div>
              <div className="w-24">
                <Field label="End">
                  <Input
                    className="h-8 font-mono text-xs"
                    value={v.end}
                    onChange={(e) => setV({ ...v, end: e.target.value })}
                  />
                </Field>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setV({ ...v, end: clock(now()) })}>
                End = now
              </Button>
              <div className="min-w-48 flex-1">
                <Field label="Speaker">
                  <Input
                    className="h-8 text-sm"
                    value={v.speaker}
                    onChange={(e) => setV({ ...v, speaker: e.target.value })}
                    maxLength={255}
                  />
                </Field>
              </div>
            </div>
          ) : (
            <div className="rounded-md bg-canvas px-3 py-2 text-sm">{ownText('twiText', 'Twi')}</div>
          )}
          <Textarea
            rows={3}
            lang={layer === 'twi' ? 'tw' : 'en'}
            aria-label={layer === 'twi' ? 'Twi text' : 'English translation'}
            placeholder={layer === 'twi' ? 'What is said, in Twi' : 'The English translation'}
            value={v.text}
            onChange={(e) => setV({ ...v, text: e.target.value })}
            maxLength={20000}
          />
          <div className="flex justify-end gap-2">
            {dirty && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setV({
                    text: s[textKey] || '',
                    speaker: s.speaker || '',
                    start: clock(s.startMs),
                    end: clock(s.endMs),
                  })
                }
              >
                Undo
              </Button>
            )}
            <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
              Save segment
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 text-sm md:grid-cols-2">
          {layer === 'twi' && s.speaker && <p className="font-semibold md:col-span-2">{s.speaker}</p>}
          {ownText('twiText', 'Twi')}
          {(layer === 'english' || r.status === 'completed' || s.englishText) && ownText('englishText', 'English')}
        </div>
      )}

      {reviewing && (
        <div className="mt-2 flex flex-wrap items-end justify-end gap-2">
          {returning !== null ? (
            <>
              <div className="min-w-64 flex-1">
                <Field label="What needs correcting" required>
                  <Input value={returning} onChange={(e) => setReturning(e.target.value)} maxLength={2000} autoFocus />
                </Field>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setReturning(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={returning.trim().length < 3}
                loading={decide.isPending}
                onClick={() => decide.mutate({ decision: 'return', note: returning })}
              >
                Return
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" variant="secondary" icon={CornerUpLeft} onClick={() => setReturning('')}>
                Return with a note
              </Button>
              <Button
                size="sm"
                icon={Check}
                loading={decide.isPending}
                onClick={() => decide.mutate({ decision: 'approve' })}
              >
                Approve
              </Button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Adds a segment at the end, from the last segment's end to the player's current time.
 *
 * @param {object} props
 * @param {object} props.r The recording.
 * @param {() => number} props.now The player's current time in milliseconds.
 * @param {Array<object>} props.queryKey
 * @returns {JSX.Element}
 */
function NewSegment({ r, now, queryKey }) {
  const last = r.segments.reduce((m, s) => Math.max(m, s.endMs), 0);
  const [v, setV] = useState({ start: '', end: '', speaker: '', text: '' });
  const start = v.start || clock(last);
  const add = useApiMutation(
    () =>
      post(`/recordings/${r.id}/segments`, {
        startMs: parseClock(start),
        endMs: parseClock(v.end),
        speaker: v.speaker || undefined,
        twiText: v.text || undefined,
      }),
    {
      invalidate: [queryKey],
      onSuccess: () => setV({ start: '', end: '', speaker: v.speaker, text: '' }),
    },
  );
  const ready = parseClock(start) !== null && parseClock(v.end) !== null && parseClock(v.end) > parseClock(start);
  return (
    <Card className="border-brand-200 bg-brand-50/30 p-4">
      <p className="mb-2 text-sm font-semibold">New segment</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-24">
          <Field label="Start">
            <Input
              className="h-9 font-mono text-xs"
              value={start}
              onChange={(e) => setV({ ...v, start: e.target.value })}
            />
          </Field>
        </div>
        <div className="w-24">
          <Field label="End">
            <Input
              className="h-9 font-mono text-xs"
              value={v.end}
              placeholder="0:00"
              onChange={(e) => setV({ ...v, end: e.target.value })}
            />
          </Field>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setV({ ...v, end: clock(now()) })}>
          End segment here
        </Button>
        <div className="min-w-48 flex-1">
          <Field label="Speaker">
            <Input
              className="h-9 text-sm"
              value={v.speaker}
              onChange={(e) => setV({ ...v, speaker: e.target.value })}
              maxLength={255}
            />
          </Field>
        </div>
      </div>
      <Textarea
        className="mt-2"
        rows={3}
        lang="tw"
        aria-label="Twi text of the new segment"
        placeholder="What is said, in Twi (can be written later)"
        value={v.text}
        onChange={(e) => setV({ ...v, text: e.target.value })}
        maxLength={20000}
      />
      <div className="mt-2 flex justify-end">
        <Button size="sm" icon={Plus} disabled={!ready} loading={add.isPending} onClick={() => add.mutate()}>
          Add segment
        </Button>
      </div>
    </Card>
  );
}

/**
 * Renders the recording.
 *
 * @returns {JSX.Element}
 */
export default function RecordingPage() {
  const { id } = useParams();
  const queryKey = ['recording', id];
  const { data, isLoading, error, refetch } = useApi(queryKey, `/recordings/${id}`);
  const player = useRef(null);
  const [assigning, setAssigning] = useState(null);
  const [editing, setEditing] = useState(null);
  const [history, setHistory] = useState(null);
  const invalidate = [queryKey, 'recordings', 'recordings-backlog', 'dashboard'];
  const submit = useApiMutation(() => post(`/recordings/${id}/submit`), {
    success: 'Submitted for review',
    invalidate,
    // Name the empty segments by their times.
    onError: (err) => {
      const details = err?.response?.data?.error?.details;
      toast.error(
        Array.isArray(details) && details.length
          ? `${errorMessage(err)}: ${details.map((d) => d.message).join(', ')}`
          : errorMessage(err),
      );
    },
    silentError: true,
  });
  const approveRest = useApiMutation(() => post(`/recordings/${id}/review/approve-remaining`), {
    success: 'Approved',
    invalidate,
  });
  useEffect(() => {
    if (data?.data) document.title = `${data.data.item.title} · Recording`;
  }, [data]);

  if (isLoading) return <PageLoader />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  const r = data.data;
  const now = () => Math.round((player.current?.currentTime || 0) * 1000);
  const seek = (ms) => {
    if (!player.current) return;
    player.current.currentTime = ms / 1000;
    player.current.play().catch(() => {});
  };
  const back5 = () => {
    if (player.current) player.current.currentTime = Math.max(0, player.current.currentTime - 5);
  };
  const p = r.progress;
  const waiting = r.layer ? p[r.layer].submitted : 0;
  const fetchTranscript = (layer, format) =>
    download(`/recordings/${id}/transcript?layer=${layer}&format=${format}`).catch((e) => toast.error(errorMessage(e)));

  return (
    <div className="max-w-7xl">
      <PageHeader
        breadcrumbs={[
          { label: 'Recordings', to: '/staff/recordings' },
          { label: r.item.archivalReference || r.item.referenceCode },
        ]}
        eyebrow={`${r.item.archivalReference || r.item.referenceCode}${r.recordedOn ? ` · recorded ${fmtDate(r.recordedOn)}` : ''}`}
        title={r.item.title}
        meta={<StatusBadge status={RECORDING_TONE[r.status]} label={RECORDING_STATUS[r.status]} />}
        actions={
          <>
            {r.can.manage && r.status !== 'completed' && (
              <Button size="sm" variant="secondary" icon={UserPlus} onClick={() => setAssigning(r)}>
                {r.transcriberId ? 'Reassign' : 'Assign'}
              </Button>
            )}
            {r.can.review && waiting > 0 && (
              <Button size="sm" icon={Check} loading={approveRest.isPending} onClick={() => approveRest.mutate()}>
                Approve all {waiting} waiting
              </Button>
            )}
            {r.can.submit && (
              <Button size="sm" icon={Send} loading={submit.isPending} onClick={() => submit.mutate()}>
                Submit {r.layer === 'twi' ? 'transcription' : 'translation'} for review
              </Button>
            )}
          </>
        }
      />

      {r.status === 'awaiting_transcriber' && (
        <Alert className="mb-4" title="Waiting for a transcriber">
          {r.can.manage ? 'Add the file and assign a transcriber to start.' : 'The work has not been assigned yet.'}
        </Alert>
      )}
      {r.layer && r.status.endsWith('_review') && !r.can.review && (
        <Alert className="mb-4" title="In review">
          A reviewer is checking each segment. You will be told if any are returned.
        </Alert>
      )}
      {r.layer && !r.status.endsWith('_review') && r.can.work && p[r.layer].returned > 0 && (
        <Alert tone="warning" className="mb-4" title={`${p[r.layer].returned} segment(s) returned`}>
          Read the reviewer&apos;s notes on the segments marked Returned, correct them and submit again.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
          <MediaPanel r={r} player={player} queryKey={queryKey} />
          {r.playable && r.hasMedia && (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" icon={Rewind} onClick={back5}>
                Back 5 s
              </Button>
            </div>
          )}
          <Card>
            <CardHeader
              title="Details"
              actions={
                r.can.manage && (
                  <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing(r)}>
                    Change
                  </Button>
                )
              }
            />
            <div className="px-5 pb-5">
              <MetaList
                items={[
                  { label: 'Case or event', value: r.event, wide: true },
                  { label: 'Parties', value: r.parties, wide: true },
                  { label: 'Place', value: r.place },
                  { label: 'Language', value: r.language },
                  { label: 'Transcriber', value: r.transcriber?.fullName },
                  { label: 'Translator', value: r.translator?.fullName },
                  {
                    label: 'Progress',
                    value: p.segments
                      ? `${p.segments} segments, ${clock(p.coveredMs)} covered · Twi ${p.twi.approved} approved · English ${p.english.approved} approved`
                      : 'No segments yet',
                    wide: true,
                  },
                  { label: 'Notes', value: r.notes, wide: true },
                ]}
              />
              <p className="mt-3 text-sm">
                <Link className="font-semibold text-brand-700 hover:underline" to={`/staff/items/${r.item.id}`}>
                  Open the record
                </Link>
              </p>
            </div>
          </Card>
          {p.segments > 0 && (
            <Card className="p-4 text-sm">
              <p className="mb-2 font-semibold">Download the transcript</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon={Download} onClick={() => fetchTranscript('both', 'txt')}>
                  Twi and English (text)
                </Button>
                <Button size="sm" variant="ghost" onClick={() => fetchTranscript('twi', 'srt')}>
                  Twi subtitles
                </Button>
                <Button size="sm" variant="ghost" onClick={() => fetchTranscript('english', 'srt')}>
                  English subtitles
                </Button>
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          {r.can.segment && <NewSegment r={r} now={now} queryKey={queryKey} />}
          <Card>
            <CardHeader
              title="Segments"
              description={
                r.layer === 'twi'
                  ? 'Transcription in Twi, with the speaker. Click a time to play from there.'
                  : r.layer === 'english'
                    ? 'Translation into English of each approved Twi segment.'
                    : 'Click a time to play from there.'
              }
            />
            {r.segments.length ? (
              <ul className="divide-y divide-line">
                {r.segments.map((s) => (
                  <SegmentRow
                    key={`${s.id}-${s.version}`}
                    r={r}
                    s={s}
                    onSeek={seek}
                    now={now}
                    onHistory={setHistory}
                    queryKey={queryKey}
                  />
                ))}
              </ul>
            ) : (
              <EmptyState
                title="No segments yet"
                description={
                  r.can.segment
                    ? 'Play the recording and press "End segment here" at each change of speaker or topic.'
                    : 'The transcriber divides the recording into segments.'
                }
              />
            )}
          </Card>
        </div>
      </div>

      <AssignDialog r={assigning} queryKey={queryKey} onClose={() => setAssigning(null)} />
      <DetailsDialog r={editing} queryKey={queryKey} onClose={() => setEditing(null)} />
      <RevisionsDialog recordingId={id} segment={history} onClose={() => setHistory(null)} />
    </div>
  );
}
