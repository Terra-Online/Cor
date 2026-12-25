import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  ApiClientError, appendSubmissionRevision, correctSubmissionReview, getHistoricalImageUrl,
  listSubmissionHistory, listSubmissionSnapshots,
  type HistoricalSnapshot, type HistoryEvent, type PendingSubmission, type ReviewStatus,
} from './api';
import SnapshotImage from './SnapshotImage';
import './submission-history.css';

type Props = { item: PendingSubmission; onRefresh: (outcome?: string) => Promise<void>; defaultOpen?: boolean };
type Panel = 'events' | 'versions';
type Decision = 'approved' | 'rejected';
type Write = (operation: () => Promise<string>, revision: boolean) => void;

const panels: Record<Panel, string> = { events: 'Activity', versions: 'Versions' };
const statuses: Record<ReviewStatus, string> = {
  approved: 'Approved', rejected: 'Rejected', unknown: 'Unknown', pending_audit: 'Pending manual review', pending_openai: 'Pending AI review',
};
const objects = { snapshot: 'Version', report: 'Report', submission: 'Submission' };
const actions = { created: 'Created', reviewed: 'Reviewed', deleted: 'Deleted', restored: 'Restored', activated: 'Activated', withdrawn: 'Withdrawn', cleared: 'Cleared' };

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Request failed';
}

function displayTime(value: string) {
  // Bayes also returns SQLite UTC timestamps without a timezone suffix.
  const date = new Date(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value) ? value.replace(' ', 'T') + 'Z' : value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('en', { hour12: false });
}

function usePages<T, C extends string | number>(read: (cursor: C | null) => Promise<{ items: T[]; next: C | null }>) {
  const [items, setItems] = useState<T[]>([]);
  const [next, setNext] = useState<C | null>(null);
  const [request, setRequest] = useState<{ cursor: C | null }>({ cursor: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    read(request.cursor).then(page => {
      if (!current) return;
      setItems(previous => request.cursor === null ? page.items : [...previous, ...page.items]);
      setNext(page.next);
      setLoading(false);
    }).catch(reason => {
      if (!current) return;
      setError(message(reason));
      setLoading(false);
    });
    return () => { current = false; };
  }, [request, read]);

  function loadMore() {
    setLoading(true);
    setRequest({ cursor: error ? request.cursor : next });
    setError('');
  }
  return { items, loading, error, more: next !== null, loadMore };
}

function PageFooter({ loading, error, more, loadMore, empty }: {
  loading: boolean; error: string; more: boolean; loadMore: () => void; empty: boolean;
}) {
  return <>
    {loading && <p role="status">Loading records…</p>}
    {error && <p role="alert">Could not load records · {error}</p>}
    {!loading && !error && empty && <p>No records.</p>}
    {!loading && (error || more) && <button type="button" onClick={loadMore}>{error ? 'Retry loading' : 'Load older records'}</button>}
  </>;
}

function EventHistory({ id, reports }: { id: string; reports: boolean }) {
  const read = useCallback(async (cursor: string | null) => {
    const page = await listSubmissionHistory(id, cursor, reports);
    return { items: page.items, next: page.nextCursor };
  }, [id, reports]);
  const page = usePages<HistoryEvent, string>(read);
  if (reports) return <>
    {page.items.length > 0 && <div className="report-history-table">
      <table>
        <thead><tr><th scope="col">Flag by</th><th scope="col">Event</th><th scope="col">At</th></tr></thead>
        <tbody>{page.items.map(event => <tr key={event.id}>
          <td>{event.reporterUserId ?? 'Unrecorded'}</td>
          <td>{event.action === 'activated' ? 'Flagged' : actions[event.action]}
            {event.actorUserId && event.actorUserId !== event.reporterUserId && <small>by {event.actorUserId}</small>}
            {event.note && <small>{event.note}</small>}
            {event.operationId && event.action === 'cleared' && <small>Operation {event.operationId}</small>}
          </td>
          <td><time dateTime={event.createdAt}>{displayTime(event.createdAt)}</time></td>
        </tr>)}</tbody>
      </table>
    </div>}
    <PageFooter {...page} empty={!page.items.length} />
  </>;
  return <>
    <ol className="sh-list">
      {page.items.map(event => <li key={event.id}>
        <div className="sh-line"><strong>{objects[event.object]} · {actions[event.action]}</strong><time dateTime={event.createdAt}>{displayTime(event.createdAt)}</time></div>
        <dl className="sh-facts">
          <dt>Actor</dt><dd>{event.actorUserId ?? 'Unrecorded'}</dd>
          {event.snapshotId && <><dt>Snapshot ID</dt><dd>{event.snapshotId}</dd></>}
          {event.reporterUserId && <><dt>Reporter</dt><dd>{event.reporterUserId}</dd></>}
          {(event.fromStatus || event.toStatus) && <><dt>Review change</dt><dd>{statuses[event.fromStatus as ReviewStatus] ?? event.fromStatus} → {statuses[event.toStatus as ReviewStatus] ?? event.toStatus}</dd></>}
          {event.deletedAt && <><dt>Deleted at</dt><dd>{displayTime(event.deletedAt)}</dd></>}
          {event.deletedBy && <><dt>Deleted by</dt><dd>{event.deletedBy}</dd></>}
          {event.operationId && <><dt>Operation ID</dt><dd>{event.operationId}</dd></>}
        </dl>
        {event.note && <p className="sh-content">{event.note}</p>}
      </li>)}
    </ol>
    <PageFooter {...page} empty={!page.items.length} />
  </>;
}

export function SubmissionReports({ item, revision, defaultOpen = false }: {
  item: PendingSubmission; revision: number; defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return <details className="submission-history submission-reports" open={defaultOpen} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Flag history <small>{item.flagCount} active</small></summary>
    {open && <EventHistory key={revision} id={item.id} reports />}
  </details>;
}

function versionLabel(snapshot: HistoricalSnapshot) {
  return `v${snapshot.revision} · ${snapshot.snapshotId}`;
}

function SnapshotDetails({ snapshot, baseline, item, write }: {
  snapshot: HistoricalSnapshot; baseline: HistoricalSnapshot; item: PendingSubmission; write: Write;
}) {
  const [mode, setMode] = useState<'review' | 'text' | 'reuse' | null>(null);
  const [content, setContent] = useState('');
  const [note, setNote] = useState('');
  const [decision, setDecision] = useState<Decision | ''>('');
  const [loadedImages, setLoadedImages] = useState(() => new Set<string>());
  const updatePreview = useCallback((key: string, loaded: boolean) => {
    setLoadedImages(previous => {
      const next = new Set(previous);
      if (loaded) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  const images = item.kind === 'image' ? [undefined] : snapshot.attachments;
  const approvalBlocked = decision === 'approved' && images.some(file => !loadedImages.has(file?.id ?? snapshot.snapshotId));
  const current = snapshot.snapshotId === baseline.snapshotId;
  const canAppend = baseline.reviewStatus !== 'pending_openai' && baseline.reviewStatus !== 'pending_audit';
  const hasReviewVersion = Number.isInteger(snapshot.reviewVersion) && snapshot.reviewVersion >= 0;
  const canCorrect = hasReviewVersion && (snapshot.reviewStatus === 'approved' || snapshot.reviewStatus === 'rejected');
  function edit(next: typeof mode) {
    setMode(next);
    setContent(baseline.content ?? '');
    setNote('');
    setDecision('');
  }
  function submit() {
    const reason = note.trim() ? { note: note.trim() } : {};
    if (mode === 'review' && decision && canCorrect && !approvalBlocked) {
      write(async () => {
        const result = await correctSubmissionReview(item.id, snapshot.snapshotId, {
          decision, expectedReviewStatus: snapshot.reviewStatus, expectedReviewVersion: snapshot.reviewVersion, ...reason,
        });
        return result.outcome === 'committed' ? 'Review corrected.' : 'Review already matched the decision.';
      }, false);
    } else if ((mode === 'reuse' || mode === 'text') && canAppend) {
      const change = mode === 'reuse' ? { sourceSnapshotId: snapshot.snapshotId } : { content };
      write(async () => {
        const result = await appendSubmissionRevision(item.id, { expectedSnapshotId: baseline.snapshotId, ...change, ...reason });
        return result.outcome === 'appended' ? `Revision appended · ${result.submission.snapshotId}` : 'Content matched the current version.';
      }, true);
    }
  }
  return <div className="sh-details">
    {snapshot.content !== null && <p className="sh-content">{snapshot.content || '(Empty text)'}</p>}
    {snapshot.filePath && <a href={getHistoricalImageUrl(item.id, snapshot.snapshotId)} target="_blank" rel="noreferrer">Open private image (new tab)</a>}
    {snapshot.attachments.map((file, index) => <a key={file.id} href={getHistoricalImageUrl(item.id, snapshot.snapshotId, file.id)}
      target="_blank" rel="noreferrer">Open screenshot {index + 1}{file.spoiler ? ' (spoiler)' : ''}</a>)}
    <dl className="sh-facts">
      <dt>Creator</dt><dd>{snapshot.creatorUserId} · {snapshot.creationSource === 'admin' ? 'Admin' : 'User'}</dd>
      <dt>Created</dt><dd>{displayTime(snapshot.createdAt)}</dd>
      <dt>Review version</dt><dd>{hasReviewVersion ? snapshot.reviewVersion : 'Unavailable'}</dd>
      {snapshot.baselineSnapshotId && <><dt>Baseline</dt><dd>{snapshot.baselineSnapshotId}</dd></>}
      {snapshot.sourceSnapshotId && <><dt>Source snapshot</dt><dd>{snapshot.sourceSnapshotId}</dd></>}
      {snapshot.note && <><dt>Revision note</dt><dd>{snapshot.note}</dd></>}
    </dl>
    {!mode && <div className="sh-controls">
      {canCorrect && <button type="button" onClick={() => edit('review')}>Correct review</button>}
      {canAppend && current && <button type="button" onClick={() => edit('text')}>{item.kind === 'image' ? 'Edit image caption' : 'Edit comment'}</button>}
      {canAppend && <button type="button" onClick={() => edit('reuse')}>Reuse this version</button>}
      {!canAppend && <small>New revisions are available after the current review.</small>}
    </div>}
    {mode && <form className="sh-editor" onSubmit={event => { event.preventDefault(); submit(); }}>
      {mode === 'review' ? <>
        <strong>Correct {versionLabel(snapshot)}</strong>
        <small>Current decision · {statuses[snapshot.reviewStatus]} · Review version {snapshot.reviewVersion}</small>
        {images.map(file => <div className="image-frame" key={file?.id ?? snapshot.snapshotId}>
          {file && <p>Screenshot spoiler: {file.spoiler ? 'On' : 'Off'}</p>}
          <SnapshotImage source={{ url: getHistoricalImageUrl(item.id, snapshot.snapshotId, file?.id), credentials: 'include' }}
            snapshotId={file?.id ?? snapshot.snapshotId} updatePreview={updatePreview} alt="Historical image under review" />
        </div>)}
        {approvalBlocked && <p role="status">Load every image before approving.</p>}
        <fieldset className="sh-decisions"><legend>New decision</legend>
          {(['approved', 'rejected'] as const).map(value => <label key={value}>
            <input type="radio" name="correctionDecision" checked={decision === value} value={value} onChange={() => setDecision(value)} />
            {value === 'approved' ? 'Approve' : 'Reject'}
          </label>)}
        </fieldset>
      </> : <>
        <strong>Append to {versionLabel(baseline)}</strong>
        {mode === 'reuse' ? <small>Reuse content from · {versionLabel(snapshot)}</small> :
          <label>{item.kind === 'image' ? 'Image caption (may be empty)' : 'Comment text'}
            <textarea rows={3} maxLength={item.kind === 'image' ? 1000 : undefined} value={content} onChange={event => setContent(event.target.value)} />
          </label>}
      </>}
      <label>Note (optional)<input maxLength={500} value={note} onChange={event => setNote(event.target.value)} /></label>
      <div className="sh-controls">
        <button type="submit" disabled={(mode === 'review' && (!decision || approvalBlocked)) || (mode === 'text' && item.kind === 'comment' && !content.trim())}>
          {mode === 'review' ? 'Save correction' : 'Append revision'}
        </button>
        <button type="button" onClick={() => edit(null)}>Cancel</button>
      </div>
    </form>}
  </div>;
}

function Versions({ item, write }: { item: PendingSubmission; write: Write }) {
  const read = useCallback(async (cursor: number | null) => {
    const page = await listSubmissionSnapshots(item.id, cursor);
    return { items: page.items, next: page.nextBeforeRevision };
  }, [item.id]);
  const page = usePages<HistoricalSnapshot, number>(read);
  const [selected, setSelected] = useState<string | null>(null);
  const prefix = useId();
  const baseline = page.items[0];
  return <>
    <ol className="sh-list">
      {page.items.map(snapshot => {
        const expanded = selected === snapshot.snapshotId;
        const detailId = prefix + snapshot.snapshotId;
        return <li key={snapshot.snapshotId}>
          <button type="button" className="sh-version" aria-expanded={expanded} aria-controls={detailId}
            onClick={() => setSelected(expanded ? null : snapshot.snapshotId)}>
            <strong>{versionLabel(snapshot)}</strong><span>{snapshot === baseline && 'Current · '}{statuses[snapshot.reviewStatus]}</span>
          </button>
          <div id={detailId} hidden={!expanded}>{expanded && <SnapshotDetails item={item} snapshot={snapshot} baseline={baseline} write={write} />}</div>
        </li>;
      })}
    </ol>
    <PageFooter {...page} empty={!page.items.length} />
  </>;
}

function Inspector({ item, onRefresh, defaultOpen = false }: Props) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [refreshError, setRefreshError] = useState('');
  const mounted = useRef(false);
  const writing = useRef(false);
  const regionId = useId();
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function refresh(outcome: string) {
    if (mounted.current) {
      setRefreshError('');
      setBusy(true);
    }
    try {
      // The queue still needs the new state when the moderator has opened a different row.
      await onRefresh(outcome);
      if (mounted.current) setGeneration(value => value + 1);
    } catch (error) {
      if (mounted.current) setRefreshError(`Could not refresh submission · ${message(error)}`);
    } finally {
      if (mounted.current) {
        setBusy(false);
        writing.current = false;
      }
    }
  }

  const write: Write = async (operation, revision) => {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setNotice('');
    let result: string;
    try {
      result = await operation();
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 409) {
        result = 'Version conflict. Inspect the refreshed version before taking another action.';
      } else if (revision && (!(error instanceof ApiClientError) || error.status >= 500)) {
        result = `Revision may already be saved. Check the refreshed versions before taking another action. ${message(error)}`;
      } else {
        result = `Action could not be confirmed · ${message(error)}`;
      }
    }
    if (mounted.current) setNotice(result);
    await refresh(result);
  };

  // Invalidate inspected data when external queue actions change this submission.
  const versionKey = JSON.stringify([generation, item.frontier.snapshotId, item.frontier.reviewStatus, item.frontier.reviewVersion,
    item.latestReviewAudit?.id, item.lifecycleVersion, item.updatedAt, item.flagCount]);
  return <details className="submission-history" open={defaultOpen} lang="en" aria-label="Submission history">
    <summary>Submission history</summary>
    <div className="sh-controls" role="group" aria-label="History views">
      {(Object.keys(panels) as Panel[]).map(key =>
        <button type="button" key={key} aria-expanded={panel === key} aria-controls={regionId} disabled={busy}
          onClick={() => setPanel(panel === key ? null : key)}>{panels[key]}</button>)}
    </div>
    {notice && <p role="status">{notice}</p>}
    {busy && <p role="status">Updating submission…</p>}
    {refreshError && <div><p role="alert">{refreshError}</p><button type="button" onClick={() => void refresh(notice)}>Retry refresh</button></div>}
    <div id={regionId} key={versionKey}>
      {panel && !busy && !refreshError && (panel === 'versions' ? <Versions item={item} write={write} /> :
        <EventHistory id={item.id} reports={false} />)}
    </div>
  </details>;
}

export default function SubmissionHistory(props: Props) {
  return <Inspector key={props.item.id} {...props} />;
}
