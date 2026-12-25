import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  MODERATION_DATE_FETCH_LIMIT,
  MODERATION_STATUSES,
  type AdminUser,
  type DuplicateImageMarker,
  type ImageCoverageReport,
  type ModerationStatus,
  type OrphanImageReport,
  type PendingSubmission,
  type ReviewSubmissionStats,
  type SubmissionImage,
  archiveTestImages,
  getReviewImageUrl,
  getSnapshotImageSource,
  getImageCoverage,
  getOrphanImages,
  getSession,
  isDeleted,
  listDuplicateImageMarkers,
  listDuplicateMarkerImages,
  listPendingSubmissions,
  runModerationSelected,
  startGoogleSignIn,
  performModerationAction,
  ApiClientError,
  type ActionName,
  type ModerationAction,
} from './api';
import ImageCoverageView, { type CoverageRegionFilter } from './ImageCoverageView';
import OrphanImagesView from './OrphanImagesView';
import SnapshotImage from './SnapshotImage';
import ModerationActions, { actionLabel } from './ModerationActions';
import SubmissionHistory, { SubmissionReports } from './SubmissionHistory';
import ReviewWorkspace, { ReviewIcon, type WorkspaceView } from './ReviewWorkspace';
import './styles.css';

type AccessState =
  | { status: 'loading' }
  | { status: 'denied'; message: string }
  | { status: 'ready'; user: AdminUser };

type BusyAction = { id: string; action: ActionName | 'ai' } | null;

// Presentation eligibility only. Bayes validates every transition and concurrency guard.
function availableActions(item: PendingSubmission, isAdmin: boolean): ActionName[] {
  const actions: ActionName[] = [];
  if (!isDeleted(item)) {
    if (item.frontier.reviewStatus === 'pending_openai' || item.frontier.reviewStatus === 'pending_audit') {
      actions.push('approve', 'reject');
      if (item.frontier.reviewStatus === 'pending_openai') actions.push('send_to_manual');
    }
    actions.push('disable');
  } else if (isAdmin && typeof item.lifecycleVersion === 'number') {
    actions.push('restore');
  }
  if ((item.flagCount ?? 0) > 0) actions.push('clear_flags');
  return actions;
}
function captureAction(item: PendingSubmission, action: ActionName, note: string): ModerationAction {
  if (action === 'restore') {
    if (item.lifecycleVersion === undefined) throw new Error('Refresh to load the deletion version.');
    return { action, expectedLifecycleVersion: item.lifecycleVersion, ...(note.trim() ? { note: note.trim() } : {}) };
  }
  if (action === 'disable') return { action, snapshotId: item.frontier.snapshotId, expectedLifecycleVersion: item.lifecycleVersion ?? 0 };
  if (action === 'clear_flags') return { action };
  const phase = item.frontier.reviewStatus;
  if (phase !== 'pending_openai' && phase !== 'pending_audit') throw new Error('Refresh before reviewing this terminal version.');
  return { action, snapshotId: item.frontier.snapshotId, expectedReviewStatus: phase, ...(note.trim() ? { note: note.trim() } : {}) };
}
function actionError(error: unknown): string {
  if (error instanceof ApiClientError && error.status === 409) return 'Conflict: the submission changed. Inspect the refreshed row and click again.';
  if (error instanceof ApiClientError && error.status === 422) return 'Contract mismatch (422): the client command was rejected. Update the client/backend contract before trying again.';
  return `${error instanceof Error ? error.message : 'Action failed'}. Inspect the refreshed outcome before another action.`;
}

const QUEUE_STATUS_LABELS: Record<ModerationStatus, string> = {
  pending_openai: 'Pending AI', pending_audit: 'Pending audit', flagged: 'Flagged', active: 'Active', stale: 'Stale',
};

type DateRangePreset = 'today' | '7d' | '30d' | 'custom';
type AdminView = 'review' | 'duplicates' | 'coverage' | 'orphans';

const DATE_RANGE_PRESETS: { value: DateRangePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'custom', label: 'Custom' },
];

const COMPACT_REVIEW_LAYOUT = '(max-width: 760px)';

function observeReviewLayout(onChange: () => void) {
  const query = window.matchMedia?.(COMPACT_REVIEW_LAYOUT);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

function isDesktopReviewLayout() {
  return window.matchMedia?.(COMPACT_REVIEW_LAYOUT).matches === false;
}

export default function App() {
  const desktopInspector = useSyncExternalStore(observeReviewLayout, isDesktopReviewLayout);
  const [access, setAccess] = useState<AccessState>({ status: 'loading' });
  const isAdmin = access.status === 'ready' && isAdminRole(access.user.role);
  const [reportMode, setReportMode] = useState(false);
  const [reportOffset, setReportOffset] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [items, setItems] = useState<PendingSubmission[]>([]);
  const [loadedPreviews, setLoadedPreviews] = useState(() => new Set<string>());
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [error, setError] = useState<string | null>(null);
  const [submissionId, setSubmissionId] = useState(() => initialSubmissionId());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileInspector, setMobileInspector] = useState(Boolean(submissionId));
  const requestSequence = useRef(0);
  const [signInBusy, setSignInBusy] = useState(false);
  const [dimensions, setDimensions] = useState<{ snapshotId: string; label: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState<ModerationStatus | 'all'>('all');
  const [kindFilter, setKindFilter] = useState<PendingSubmission['kind'] | 'all'>('all');
  const [reportCommentsOnly, setReportCommentsOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [dateRangePreset, setDateRangePreset] = useState<DateRangePreset>('7d');
  const [customDateRange, setCustomDateRange] = useState(() => defaultDateRange());
  const [serverStats, setServerStats] = useState<ReviewSubmissionStats | null>(null);
  const [activeView, setActiveView] = useState<AdminView>(() => initialView());
  const [duplicateMarkers, setDuplicateMarkers] = useState<DuplicateImageMarker[]>([]);
  const [duplicateTotal, setDuplicateTotal] = useState(0);
  const [duplicateLoading, setDuplicateLoading] = useState(false);
  const [selectedDuplicateMarkerId, setSelectedDuplicateMarkerId] = useState<string | null>(() => initialDuplicateMarker());
  const [duplicateImages, setDuplicateImages] = useState<SubmissionImage[]>([]);
  const [duplicateImageTotal, setDuplicateImageTotal] = useState(0);
  const [coverageReport, setCoverageReport] = useState<ImageCoverageReport | null>(null);
  const [coverageLoading, setCoverageLoading] = useState(false);
  const [coverageRegion, setCoverageRegion] = useState<CoverageRegionFilter>('all');
  const [orphanReport, setOrphanReport] = useState<OrphanImageReport | null>(null);
  const [orphanLoading, setOrphanLoading] = useState(false);
  const queryDateRange = useMemo(
    () => resolveDateRange(dateRangePreset, customDateRange),
    [customDateRange, dateRangePreset],
  );

  const queueKind = reportMode ? (reportCommentsOnly ? 'comment' : 'all') : kindFilter;
  const kindItems = useMemo(() => submissionId || queueKind === 'all' ? items : items.filter(item => item.kind === queueKind),
    [items, queueKind, submissionId]);
  const visibleItems = useMemo(() => submissionId || reportMode || statusFilter === 'all'
    ? kindItems : kindItems.filter(item => item.status === statusFilter), [kindItems, statusFilter, reportMode, submissionId]);
  const selected = useMemo(
    () => visibleItems.find((item) => item.id === selectedId) ?? visibleItems[0] ?? null,
    [visibleItems, selectedId],
  );
  const selectedVisibleItems = useMemo(
    () => visibleItems.filter((item) => selectedIds.includes(item.id)),
    [selectedIds, visibleItems],
  );
  const queueGroups = useMemo(() => MODERATION_STATUSES.map(status => ({
    status, items: visibleItems.filter(item => item.status === status),
  })), [visibleItems]);
  const statusCounts = useMemo(() => {
    const counts = new Map<ModerationStatus, number>();
    for (const item of kindItems) counts.set(item.status, (counts.get(item.status) ?? 0) + 1);
    return counts;
  }, [kindItems]);
  const updatePreview = useCallback((snapshotId: string, loaded: boolean) => {
    setLoadedPreviews(current => {
      if (current.has(snapshotId) === loaded) return current;
      const next = new Set(current);
      if (loaded) next.add(snapshotId);
      else next.delete(snapshotId);
      return next;
    });
  }, []);
  const needsPreview = useCallback((item: PendingSubmission) => (
    item.kind === 'image'
      ? !loadedPreviews.has(item.frontier.snapshotId)
      : item.frontier.attachments.some(file => !loadedPreviews.has(`${item.frontier.snapshotId}/${file.id}`))
  ), [loadedPreviews]);
  const bulkApprovalBlocked = selectedVisibleItems.some(item => availableActions(item, isAdmin).includes('approve') && needsPreview(item));
  const uploadStats = useMemo(
    () => buildUploadStats(items, queryDateRange, serverStats),
    [items, queryDateRange, serverStats],
  );
  const selectedDuplicateMarker = useMemo(
    () => duplicateMarkers.find((item) => item.markerId === selectedDuplicateMarkerId) ?? duplicateMarkers[0] ?? null,
    [duplicateMarkers, selectedDuplicateMarkerId],
  );

  const queueContext = useRef({ submissionId, reportMode, queryDateRange, reportOffset });
  useLayoutEffect(() => {
    queueContext.current = { submissionId, reportMode, queryDateRange, reportOffset };
  }, [submissionId, reportMode, queryDateRange, reportOffset]);

  const refresh = useCallback(async (resetReports = false, offset?: number) => {
    // A write can settle after the moderator changes the date range or opens another page.
    const { submissionId, reportMode, queryDateRange, reportOffset } = queueContext.current;
    const sequence = ++requestSequence.current;
    const append = !reportMode && !submissionId && (offset ?? 0) > 0;
    setLoading(true);
    setError(null);
    try {
      const result = await listPendingSubmissions(submissionId ? { submissionId, limit: 1 } : reportMode ? {
        mode: 'reports', limit: 100, offset: resetReports ? 0 : offset ?? reportOffset,
      } : {
        offset: offset ?? 0,
        from: queryDateRange.startDate.toISOString(),
        to: queryDateRange.endDate.toISOString(),
        limit: MODERATION_DATE_FETCH_LIMIT,
      });
      if (sequence !== requestSequence.current) return false;
      // Also verify the ID locally while Bayes and Cor may be deployed separately.
      const pending = submissionId ? result.items.filter((item) => item.id === submissionId) : result.items;
      if (append) {
        setItems(current => {
          const byId = new Map(current.map(item => [item.id, item]));
          for (const item of pending) byId.set(item.id, item);
          return Array.from(byId.values());
        });
      } else {
        setItems(pending);
        setSelectedIds(current => current.filter(id => pending.some(item => item.id === id)));
      }
      setNextOffset(result.nextOffset);
      setReportOffset(result.offset);
      setServerStats(submissionId ? null : result.stats);
      setSelectedId((current) => {
        if (current && (append || pending.some((item) => item.id === current))) return current;
        return pending[0]?.id ?? null;
      });
      if (submissionId && pending.length === 0) {
        setError(`Submission ${submissionId} was not found.`);
      }
      return true;
    } catch (err) {
      if (sequence !== requestSequence.current) return false;
      if (!append) {
        setItems([]);
        setServerStats(null);
        setNextOffset(null);
      }
      setError(err instanceof Error ? err.message : 'Failed to load moderation queue.');
      return false;
    } finally {
      if (sequence === requestSequence.current) setLoading(false);
    }
  }, []);

  const refreshInspector = useCallback(async (outcome?: string) => {
    if (await refresh()) return;
    const message = 'Queue refresh failed. Refresh before another action.';
    setError(outcome ? `${outcome} ${message}` : message);
    throw new Error(message);
  }, [refresh]);

  const returnToQueue = () => {
    setMobileInspector(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('submissionId');
    window.history.replaceState(null, '', url);
    setSubmissionId(null);
    setItems([]);
    setSelectedId(null);
    setSelectedIds([]);
    setServerStats(null);
    setError(null);
  };

  const refreshDuplicates = useCallback(async () => {
    setDuplicateLoading(true);
    setError(null);
    try {
      const result = await listDuplicateImageMarkers({ limit: 50 });
      setDuplicateMarkers(result.items);
      setDuplicateTotal(result.total);
      setSelectedDuplicateMarkerId((current) => {
        if (current && result.items.some((item) => item.markerId === current)) return current;
        return result.items[0]?.markerId ?? current ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load duplicate image markers.');
    } finally {
      setDuplicateLoading(false);
    }
  }, []);

  const refreshCoverage = useCallback(async () => {
    setCoverageLoading(true);
    setError(null);
    try {
      setCoverageReport(await getImageCoverage());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load image coverage.');
    } finally {
      setCoverageLoading(false);
    }
  }, []);

  const refreshOrphans = useCallback(async () => {
    setOrphanLoading(true);
    setError(null);
    try {
      setOrphanReport(await getOrphanImages());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to scan orphan images.');
    } finally {
      setOrphanLoading(false);
    }
  }, []);

  const toggleSelected = useCallback((id: string) => {
    setSelectedIds((current) => (
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    ));
  }, []);

  const selectVisible = useCallback(() => {
    setSelectedIds((current) => [...new Set([...current, ...visibleItems.map((item) => item.id)])]);
  }, [visibleItems]);

  const clearVisibleSelection = useCallback(() => {
    const visible = new Set(visibleItems.map((item) => item.id));
    setSelectedIds((current) => current.filter((id) => !visible.has(id)));
  }, [visibleItems]);

  useEffect(() => {
    let disposed = false;
    void getSession()
      .then((user) => {
        if (disposed) return;
        if (!user) {
          setAccess({
            status: 'denied',
            message: 'Sign in to Open Endfield Map with a reviewer or administrator account.',
          });
          return;
        }
        const admin = isAdminRole(user.role);
        if (!admin && user.role !== 'p') {
          setAccess({
            status: 'denied',
            message: `Reviewer or administrator role required. Current role: ${user.role || 'unknown'}.`,
          });
          return;
        }
        if (!admin) setActiveView(view => view === 'coverage' || view === 'orphans' ? 'review' : view);
        setAccess({ status: 'ready', user });
      })
      .catch((err) => {
        if (!disposed) {
          setAccess({
            status: 'denied',
            message: err instanceof Error ? err.message : 'Unable to verify admin session.',
          });
        }
      });
    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    if (access.status !== 'ready' || activeView !== 'review') return;
    void refresh(true);
  }, [access.status, activeView, refresh, queryDateRange, submissionId, reportMode]);

  useEffect(() => {
    if (access.status !== 'ready' || activeView !== 'duplicates') return;
    void refreshDuplicates();
  }, [access.status, activeView, refreshDuplicates]);

  useEffect(() => {
    if (access.status !== 'ready' || activeView !== 'coverage') return;
    void refreshCoverage();
  }, [access.status, activeView, refreshCoverage]);

  useEffect(() => {
    if (access.status !== 'ready' || activeView !== 'orphans') return;
    void refreshOrphans();
  }, [access.status, activeView, refreshOrphans]);

  useEffect(() => {
    if (access.status !== 'ready' || activeView !== 'duplicates' || !selectedDuplicateMarkerId) {
      setDuplicateImages([]);
      setDuplicateImageTotal(0);
      return;
    }

    let disposed = false;
    setDuplicateLoading(true);
    setError(null);
    void listDuplicateMarkerImages(selectedDuplicateMarkerId, { limit: 100 })
      .then((result) => {
        if (disposed) return;
        setDuplicateImages(result.items);
        setDuplicateImageTotal(result.total);
      })
      .catch((err) => {
        if (!disposed) {
          setError(err instanceof Error ? err.message : 'Failed to load duplicate marker images.');
          setDuplicateImages([]);
          setDuplicateImageTotal(0);
        }
      })
      .finally(() => {
        if (!disposed) {
          setDuplicateLoading(false);
        }
      });

    return () => {
      disposed = true;
    };
  }, [access.status, activeView, selectedDuplicateMarkerId]);

  const decide = useCallback(async (item: PendingSubmission, action: ActionName, note: string) => {
    if (!availableActions(item, isAdmin).includes(action)) return;
    if (action === 'approve' && needsPreview(item)) return;
    // Capture primitive command fields synchronously at the click, before any await.
    const command = captureAction(item, action, note);
    setBusyAction({ id: item.id, action });
    setError(null);
    let message: string;
    let completed = false;
    try {
      const result = await performModerationAction(item.id, command);
      completed = true;
      message = `${actionLabel(action)}: ${result.outcome}.`;
    } catch (err) {
      message = actionError(err);
    }
    const refreshed = await refresh(true);
    setError(refreshed ? message : `${message} Queue refresh failed. Refresh before another action.`);
    setBusyAction(null);
    return completed;
  }, [isAdmin, needsPreview, refresh]);

  const updateMany = useCallback(async (targets: PendingSubmission[], action: ActionName, note: string) => {
    const eligible = targets.filter(item => availableActions(item, isAdmin).includes(action));
    if (eligible.length === 0 || (action === 'approve' && eligible.some(needsPreview))) return;
    const commands = eligible.map(item => ({ id: item.id, command: captureAction(item, action, note) }));
    setBusyAction({ id: '__bulk__', action });
    setError(null);
    const results = await Promise.allSettled(commands.map(({ id, command }) => performModerationAction(id, command)));
    let committed = 0, noOp = 0, conflicts = 0, failed = 0;
    const failures: string[] = [];
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        if (result.value.outcome === 'no_op') noOp++; else committed++;
      } else {
        if (result.reason instanceof ApiClientError && result.reason.status === 409) conflicts++; else failed++;
        failures.push(`${commands[index].id}: ${actionError(result.reason)}`);
      }
    });
    setSelectedIds([]);
    const refreshed = await refresh(true);
    setError(`Batch settled: ${committed} committed, ${noOp} unchanged, ${conflicts} conflicts, ${failed} failed. ${failures.join(' ')}${refreshed ? '' : ' Queue refresh failed. Refresh before another action.'}`);
    setBusyAction(null);
  }, [isAdmin, needsPreview, refresh]);

  const archiveTestImageSubmissions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await archiveTestImages();
      await refresh(true);
      setError(`Archived ${result.archivedRows} _test submissions. R2 objects and D1 rows were retained.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to archive _test images.');
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  const sendSelectedToAi = useCallback(async (targets: PendingSubmission[]) => {
    const pendingTargets = targets.filter((item) => availableActions(item, isAdmin).includes('send_to_manual'));
    if (pendingTargets.length === 0) {
      setError('No pending_openai items selected.');
      return;
    }

    setLoading(true);
    setBusyAction({ id: '__ai__', action: 'ai' });
    setError(null);
    try {
      const processed = await runModerationSelected(pendingTargets.map((item) => item.id));
      await refresh(true);
      setError(`Sent ${pendingTargets.length} item(s) to AI review, processed ${processed}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send selected items to AI review.');
    } finally {
      setBusyAction(null);
      setLoading(false);
    }
  }, [isAdmin, refresh]);

  const signIn = useCallback(async () => {
    setSignInBusy(true);
    setError(null);
    try {
      const redirectUrl = await startGoogleSignIn(window.location.href);
      window.location.assign(redirectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start sign in.');
      setSignInBusy(false);
    }
  }, []);

  const bulkActions = new Set(selectedVisibleItems.flatMap(item => availableActions(item, isAdmin)));
  bulkActions.delete('restore');
  const inspectedActions = selected ? availableActions(selected, isAdmin) : [];
  const frontierIsPublic = Boolean(selected?.publicSnapshot && selected.publicSnapshot.snapshotId === selected.frontier.snapshotId);
  const activeViewLoading = activeView === 'review'
    ? loading
    : activeView === 'duplicates'
      ? duplicateLoading
      : activeView === 'coverage'
        ? coverageLoading
        : orphanLoading;
  const refreshActiveView = () => {
    if (activeView === 'duplicates') {
      void refreshDuplicates();
      return;
    }
    if (activeView === 'coverage') {
      void refreshCoverage();
      return;
    }
    if (activeView === 'orphans') {
      void refreshOrphans();
      return;
    }
    void refresh();
  };

  if (access.status !== 'ready') {
    return (
      <ReviewWorkspace>
        <main className="access-layout">
          <section className="access-card">
            <div className="access-symbol"><ReviewIcon name="lock" /></div>
            <h1>Moderation workspace</h1>
            {access.status === 'loading' ? <p role="status">Checking admin access…</p> : <>
              <p>{access.message}</p>
              {error && <p role="alert" className="notice">{error}</p>}
              <button type="button" className="primary-button" onClick={() => void signIn()} disabled={signInBusy}>
                {signInBusy ? 'Opening sign in…' : 'Open OEM sign in'}
              </button>
            </>}
          </section>
        </main>
      </ReviewWorkspace>
    );
  }

  const frontierImage = selected && getSnapshotImageSource(selected, 'frontier', isAdmin);
  const publicImage = selected && getSnapshotImageSource(selected, 'public', isAdmin);
  const selectedApprovalBlocked = selected && availableActions(selected, isAdmin).includes('approve') && needsPreview(selected);
  const view = activeView === 'review' && reportMode ? 'reports' : activeView;
  const navigate = (next: WorkspaceView) => {
    if (next === view && !submissionId) return;
    if (next === 'reports' || next === 'review') {
      returnToQueue();
      setReportMode(next === 'reports');
      if (next === 'reports') setReportCommentsOnly(false);
      setActiveView('review');
    } else {
      setActiveView(next);
    }
    setMobileInspector(false);
  };

  return (
    <ReviewWorkspace
      reviewerOnly={!isAdmin} user={access.user} view={view} onNavigate={navigate}
      inspectorBack={activeView === 'review' && (submissionId || (mobileInspector && selected)) ? {
        linked: Boolean(submissionId), onClick: submissionId ? returnToQueue : () => setMobileInspector(false),
      } : undefined}
      maintenance={isAdmin && view === 'review' && !submissionId && <button type="button" disabled={loading || Boolean(busyAction)}
        onClick={() => void archiveTestImageSubmissions()}>Archive _test images</button>}
      toolbar={<div className="workspace-tools">
        <button type="button" onClick={refreshActiveView} disabled={activeViewLoading} aria-label="Refresh"><ReviewIcon name="refresh" /><span>Refresh</span></button>
      </div>}
    >
      {error && <div className="notice" role="status">{error}</div>}
      {activeView === 'review' && !submissionId && !reportMode ? (
        <section className="queue-header" aria-label="Review queue filters">
          <div className="queue-metrics" role="group" aria-label="Submission kind">
            {([
              ['all', 'All uploads', uploadStats.total],
              ['image', 'Images', uploadStats.imageCount],
              ['comment', 'Comments', uploadStats.commentCount],
            ] as const).map(([kind, label, count]) =>
              <button key={kind} type="button" aria-label={label} aria-pressed={kindFilter === kind} onClick={() => setKindFilter(kind)}>
                <span>{label}</span><strong>{count.toLocaleString()}</strong>
              </button>)}
          </div>
          <div className="queue-filter-row" role="group" aria-label="Date range">
            <strong>Date range</strong>
            {DATE_RANGE_PRESETS.map(preset => <button type="button" key={preset.value} aria-pressed={dateRangePreset === preset.value}
              onClick={() => setDateRangePreset(preset.value)}>{preset.label}</button>)}
            {dateRangePreset === 'custom' && <div className="date-inputs">
              <label>From <input type="date" value={customDateRange.start} onChange={event => setCustomDateRange(current => ({ ...current, start: event.target.value }))} /></label>
              <label>To <input type="date" value={customDateRange.end} onChange={event => setCustomDateRange(current => ({ ...current, end: event.target.value }))} /></label>
            </div>}
          </div>
          <div className="queue-filter-row" role="group" aria-label="Status of loaded submissions">
            <strong>{nextOffset != null ? 'Loaded status' : 'Status'}</strong>
            {(['all', ...MODERATION_STATUSES] as const).map(status => <button type="button" key={status} data-status={status} aria-pressed={statusFilter === status}
              onClick={() => setStatusFilter(status)}>
              {status === 'all' ? 'All statuses' : QUEUE_STATUS_LABELS[status]} <small>{status === 'all' ? kindItems.length : statusCounts.get(status) ?? 0}</small>
            </button>)}
          </div>
        </section>
      ) : activeView === 'duplicates' ? (
        <section className="duplicate-summary-panel">
          <div>
            <h1>Duplicate image markers</h1>
            <p>{duplicateMarkers.length} loaded of {duplicateTotal} markers with more than one visible image.</p>
          </div>
        </section>
      ) : null}
      {activeView === 'review' && !submissionId && reportMode && <section className="queue-header">
        <h1>Retained reports</h1>
        <div className="report-controls">
          <span>All dates and review states. Offset {reportOffset}.</span>
          <label className="comment-filter"><input type="checkbox" checked={reportCommentsOnly} onChange={event => setReportCommentsOnly(event.target.checked)} />Comments only</label>
          <button type="button" disabled={loading || Boolean(busyAction) || reportOffset === 0} onClick={() => void refresh(false, 0)}>First report page</button>
          <button type="button" disabled={loading || Boolean(busyAction) || nextOffset === null} onClick={() => { if (nextOffset !== null) void refresh(false, nextOffset); }}>Next report page</button>
        </div>
      </section>}
      {activeView === 'review' ? <main className={mobileInspector && selected ? 'review-layout show-inspector' : 'review-layout'}>
        <section className="queue" aria-label="Submission list">
          <div className="queue-controls">
            <input type="checkbox" aria-label="Select all visible submissions" disabled={!visibleItems.length}
              checked={visibleItems.length > 0 && selectedVisibleItems.length === visibleItems.length}
              ref={input => { if (input) input.indeterminate = selectedVisibleItems.length > 0 && selectedVisibleItems.length < visibleItems.length; }}
              onChange={event => event.target.checked ? selectVisible() : clearVisibleSelection()} />
            <h2>Submissions <span>{visibleItems.length}</span></h2>
            {!reportMode && !submissionId && nextOffset != null && <>
              <span className="queue-page-count">{items.length} / {uploadStats.total}</span>
              <button type="button" className="load-more" disabled={loading || Boolean(busyAction)}
                onClick={() => void refresh(false, nextOffset)}>Load more submissions</button>
            </>}
          </div>
          {selectedVisibleItems.length > 0 && <section className="state-actions" aria-label="Bulk actions">
            <h3>{selectedVisibleItems.length} selected</h3>
            {bulkActions.size > 0 ? <ModerationActions bulk allowAi={isAdmin} approvalBlocked={bulkApprovalBlocked} actions={[...bulkActions]} busy={loading || Boolean(busyAction)}
              onAction={(action, note) => action === 'ai' ? sendSelectedToAi(selectedVisibleItems) : updateMany(selectedVisibleItems, action, note)} />
              : <p>No bulk actions available.</p>}
          </section>}
          {visibleItems.length === 0 ? <div className="empty">{loading ? 'Loading queue…' : 'No submissions match this view.'}</div> :
            queueGroups.map(group =>
              group.items.length > 0 && <section className="queue-group" key={group.status}>
                <h3 className="queue-group-head">{QUEUE_STATUS_LABELS[group.status]}<span>{group.items.length}</span></h3>
                {group.items.map(item => (
                  <div key={item.id} className={item.id === selected?.id ? 'queue-item active' : 'queue-item'}>
                    <input type="checkbox" aria-label={`Select ${item.kind} ${item.id}`} checked={selectedIds.includes(item.id)} onChange={() => toggleSelected(item.id)} />
                    <button type="button" className="queue-main" aria-current={item.id === selected?.id ? 'true' : undefined} onClick={() => {
                      setSelectedId(item.id);
                      setMobileInspector(true);
                    }}>
                      {item.kind === 'image' && item.frontier.filePath && <img key={item.frontier.filePath} className="queue-thumbnail"
                        src={getReviewImageUrl(item.frontier.filePath)} crossOrigin="use-credentials" loading="lazy" decoding="async" alt="" />}
                      <span className="queue-title"><ReviewIcon name={item.kind} /><strong>{item.frontier.content || formatItemTitle(item)}</strong></span>
                      <span className="queue-meta"><span className="queue-line">{formatItemTitle(item)} · {item.submitter?.nickname || item.submitter?.publicUid || item.userId}</span>
                      <span className="queue-status">{statusLabel(item.status)}{item.flagCount > 0 && <small>{item.flagCount} {item.flagCount === 1 ? 'flag' : 'flags'}</small>}</span></span>
                    </button>
                  </div>
                ))}
              </section>
            )}
        </section>
        <section className="inspector" aria-label="Submission inspector" key={selected?.id}>
          {selected ? (
            <>
              <div className="inspector-heading">
                <h2>{formatItemTitle(selected)}</h2>
                <a href={submissionShareUrl(selected)} target="_blank" rel="noreferrer">Open {selected.kind} ↗</a>
              </div>
              <dl className="snapshot-facts">
                <div><dt>Submitted by</dt><dd>{selected.submitter?.nickname || selected.submitter?.publicUid || selected.userId}</dd></div>
                <div><dt>Frontier snapshot</dt><dd>{selected.frontier.snapshotId}</dd></div>
                <div><dt>Review status</dt><dd>{selected.frontier.reviewStatus}</dd></div>
              </dl>
              {selected.authorDeletedAt && <p className="snapshot-meta">Deleted by author · {formatAuditTime(selected.authorDeletedAt)}</p>}
              {selected.adminDeletedAt && <p className="snapshot-meta">Disabled by {selected.adminDeletedBy || 'admin'} · {formatAuditTime(selected.adminDeletedAt)}</p>}
              {selected.latestReviewAudit?.note && <p className="note">Latest note · {selected.latestReviewAudit.note}</p>}
              <div className="snapshot-comparison" aria-label="Submission content" role="group">
                <section className="snapshot-section">
                  <h3><ReviewIcon name={selected.kind} />{frontierIsPublic ? 'Currently public' : `Frontier ${selected.kind}`}</h3>
                  {selected.kind === 'comment' && <div className="text-frame"><p>{selected.frontier.content || 'No text content returned.'}</p></div>}
                  {selected.frontier.attachments.map((file, index) => {
                    const source = getSnapshotImageSource(selected, 'frontier', isAdmin, file.id);
                    const key = `${selected.frontier.snapshotId}/${file.id}`;
                    return <div className="image-frame" key={key}>
                      <p>#{index + 1} · <strong>Screenshot spoiler</strong><span>{file.spoiler ? 'On' : 'Off'}</span></p>
                      {source ? <SnapshotImage source={source} key={source.url} snapshotId={key}
                        updatePreview={updatePreview} alt="Comment screenshot under review" /> : 'Image unavailable.'}
                    </div>;
                  })}
                  {frontierImage ? <div className="image-frame"><SnapshotImage
                    key={selected.frontier.snapshotId + frontierImage.url}
                    source={frontierImage}
                    alt={selected.frontier.content || selected.poiType}
                    snapshotId={selected.frontier.snapshotId}
                    updatePreview={updatePreview}
                    onDimensions={setDimensions}
                  /></div> : selected.kind === 'image' && <div className="image-placeholder">Image unavailable.</div>}
                  {selected.kind === 'image' && selected.frontier.content && <p className="content">{selected.frontier.content}</p>}
                </section>
                {!frontierIsPublic && <section className="snapshot-section">
                  <h3>Currently public</h3>
                  {selected.publicSnapshot ? <>
                    <p className="snapshot-meta">Snapshot {selected.publicSnapshot.snapshotId} / {selected.publicSnapshot.reviewStatus}</p>
                    {selected.publicSnapshot.content && <p>{selected.publicSnapshot.content}</p>}
                    {selected.publicSnapshot.attachments.map((file, index) => {
                      const source = getSnapshotImageSource(selected, 'public', isAdmin, file.id);
                      return <div key={file.id}>
                        <p>#{index + 1} · Screenshot spoiler: {file.spoiler ? 'On' : 'Off'}</p>
                        {source && <SnapshotImage key={source.url} source={source} alt="Currently public image" />}
                      </div>;
                    })}
                    {publicImage && <SnapshotImage key={publicImage.url} source={publicImage} alt="Currently public image" />}
                  </> : <p>Hidden: no currently public version.</p>}
                </section>}
              </div>
              {isAdmin && <SubmissionReports item={selected} revision={requestSequence.current} defaultOpen={desktopInspector} />}
              {inspectedActions.length > 0 && <section className="action-section" aria-label="Submission actions">
                <h3>Submission actions</h3>
                <ModerationActions key={JSON.stringify([selected.id, selected.frontier.snapshotId, selected.frontier.reviewStatus, selected.lifecycleVersion, selected.flagCount])}
                  allowAi={isAdmin} approvalBlocked={Boolean(selectedApprovalBlocked)} actions={inspectedActions} busy={loading || Boolean(busyAction)}
                  onAction={(action, note) => action === 'ai' ? sendSelectedToAi([selected]) : decide(selected, action, note)} />
              </section>}
              <details className="submission-properties" open={desktopInspector}>
                <summary>Properties</summary>
                <div className="meta-grid">
                  <div><span>Point hash</span><strong>{selected.poiHash}</strong></div>
                  <div><span>POI</span><strong>{selected.markerId}</strong></div>
                  <div><span>Status</span><strong>{statusLabel(selected.status)}</strong></div>
                  {selected.kind === 'image' && (
                    <>
                      <div><span>MIME</span><strong>{selected.frontier.mimeType || '-'}</strong></div>
                      <div><span>Size</span><strong>{formatBytes(selected.frontier.sizeBytes)}</strong></div>
                      <div><span>Pixel dimensions</span><strong>{dimensions?.snapshotId === selected.frontier.snapshotId ? dimensions.label : '—'}</strong></div>
                    </>
                  )}
                  <div><span>Submission ID</span><strong>{selected.id}</strong></div>
                  <div><span>Author ID / Role / Karma</span><strong>{formatUserSummary(selected)}</strong></div>
                  {selected.kind === 'comment' && (
                    <>
                      <div><span>Parent</span><strong>{selected.parentId || '-'}</strong></div>
                      <div><span>Depth</span><strong>{selected.commentDepth}</strong></div>
                      <div><span>Comment length</span><strong>{selected.frontier.content?.length ?? 0} chars</strong></div>
                    </>
                  )}
                  <div><span>Created</span><strong>{formatAuditTime(selected.createdAt)}</strong></div>
                  <div><span>Updated</span><strong>{formatAuditTime(selected.updatedAt)}</strong></div>
                </div>
              </details>
              {isAdmin && <SubmissionHistory item={selected} onRefresh={refreshInspector} defaultOpen={desktopInspector} />}
            </>
          ) : (
            <div className="empty">Select an item.</div>
          )}
        </section>
      </main> : activeView === 'duplicates' ? (
        <main className="review-layout duplicate-layout">
          <section className="queue">
            {duplicateLoading && duplicateMarkers.length === 0 ? (
              <div className="empty">Loading duplicate markers...</div>
            ) : duplicateMarkers.length === 0 ? (
              <div className="empty">No duplicate image markers.</div>
            ) : (
              <div className="queue-items">
                {duplicateMarkers.map((item) => (
                  <button
                    key={item.markerId}
                    type="button"
                    className={item.markerId === selectedDuplicateMarker?.markerId ? 'duplicate-marker active' : 'duplicate-marker'}
                    onClick={() => setSelectedDuplicateMarkerId(item.markerId)}
                  >
                    <span className="queue-title">
                      <strong>{item.poiType || 'unknown'}</strong>
                      <small>{item.imageCount} images</small>
                    </span>
                    <span className="queue-line">{item.markerId}</span>
                    <span className="queue-line">{item.poiHash}</span>
                    <span className="queue-time">Latest {formatAuditTime(item.latestCreatedAt)}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
          <section className="inspector">
            {selectedDuplicateMarker ? (
              <>
                <div className="duplicate-head">
                  <div>
                    <h2>{selectedDuplicateMarker.poiType || 'unknown'}</h2>
                    <p>{selectedDuplicateMarker.markerId} · {duplicateImageTotal} images</p>
                  </div>
                  <a href={pointShareUrl(selectedDuplicateMarker.poiHash)} target="_blank" rel="noreferrer">Open point</a>
                </div>
                <div className="duplicate-grid">
                  {duplicateImages.map((image) => (
                    <article key={image.id} className="duplicate-image-card">
                      <img src={image.url} alt={image.content || selectedDuplicateMarker.poiType || image.id} loading="lazy" />
                      <div>
                        <strong>{statusLabel(image.status)}</strong>
                        <span>{formatAuditTime(image.createdAt)}</span>
                        <span>{image.author ? `${image.author.nickname} / ${image.author.publicUid}` : 'Unknown author'}</span>
                        <span className="duplicate-flag-count">Flags {formatFlagCount(image.flagCount)}</span>
                        {image.content && <p>{image.content}</p>}
                      </div>
                    </article>
                  ))}
                  {duplicateImages.length === 0 && <div className="empty">No visible images for this marker.</div>}
                </div>
              </>
            ) : (
              <div className="empty">Select a duplicate marker.</div>
            )}
          </section>
        </main>
      ) : activeView === 'coverage' ? (
        <ImageCoverageView
          report={coverageReport}
          loading={coverageLoading}
          regionFilter={coverageRegion}
          onRegionFilterChange={setCoverageRegion}
          onRefresh={() => void refreshCoverage()}
        />
      ) : (
        <OrphanImagesView
          report={orphanReport}
          loading={orphanLoading}
          onRefresh={() => void refreshOrphans()}
        />
      )}
    </ReviewWorkspace>
  );
}

function formatBytes(value: number | null): string {
  if (!value || !Number.isFinite(value)) return '-';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(2)} MB`;
}

function formatAuditTime(value: string | null | undefined): string {
  if (!value) return '-';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;

  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

function buildUploadStats(
  items: PendingSubmission[],
  dateRange: { startDate: Date; endDate: Date },
  serverStats: ReviewSubmissionStats | null,
): {
  total: number;
  imageCount: number;
  commentCount: number;
} {
  const { startDate, endDate } = dateRange;
  const matchingItems = items.filter((item) => {
    const timestamp = new Date(item.createdAt).getTime();
    return Number.isFinite(timestamp)
      && timestamp >= startDate.getTime()
      && timestamp <= endDate.getTime()
      ;
  });
  const fallbackImageCount = matchingItems.filter((item) => item.kind === 'image').length;
  const fallbackCommentCount = matchingItems.filter((item) => item.kind === 'comment').length;

  // The API's aggregate can lag behind its item list. When the full result set
  // is present, derive every count from the items so all totals share one source.
  const hasCompleteItemSet = !serverStats || matchingItems.length >= serverStats.total;
  if (hasCompleteItemSet) {
    return {
      total: matchingItems.length,
      imageCount: fallbackImageCount,
      commentCount: fallbackCommentCount,
    };
  }

  const imageCount = serverStats.byKind?.find((entry) => entry.kind === 'image')?.count
    ?? fallbackImageCount;
  const commentCount = serverStats.byKind?.find((entry) => entry.kind === 'comment')?.count
    ?? fallbackCommentCount;
  return {
    total: serverStats.total,
    imageCount,
    commentCount,
  };
}

function resolveDateRange(
  preset: DateRangePreset,
  customDateRange: { start: string; end: string },
): { startDate: Date; endDate: Date } {
  if (preset === 'custom') {
    const fallback = defaultDateRange();
    return normalizeDateRange(
      parseDateInput(customDateRange.start, false) ?? parseDateInput(fallback.start, false) ?? startOfToday(),
      parseDateInput(customDateRange.end, true) ?? parseDateInput(fallback.end, true) ?? endOfToday(),
    );
  }

  const endDate = endOfToday();
  if (preset === 'today') {
    return { startDate: startOfToday(), endDate };
  }

  const days = preset === '30d' ? 30 : 7;
  const startDate = startOfToday();
  startDate.setDate(startDate.getDate() - days + 1);
  return { startDate, endDate };
}

function normalizeDateRange(startDate: Date, endDate: Date): { startDate: Date; endDate: Date } {
  if (startDate.getTime() <= endDate.getTime()) {
    return { startDate, endDate };
  }
  return { startDate: startOfDay(endDate), endDate: endOfDay(startDate) };
}

function defaultDateRange(): { start: string; end: string } {
  const end = startOfToday();
  const start = startOfToday();
  start.setDate(start.getDate() - 6);
  return {
    start: toDateInputValue(start),
    end: toDateInputValue(end),
  };
}

function parseDateInput(value: string, endOfDate: boolean): Date | null {
  if (!value) return null;
  const [yearText, monthText, dayText] = value.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (!year || !month || !day) return null;
  const date = new Date(year, month - 1, day);
  if (!Number.isFinite(date.getTime())) return null;
  return endOfDate ? endOfDay(date) : startOfDay(date);
}

function startOfToday(): Date {
  return startOfDay(new Date());
}

function endOfToday(): Date {
  return endOfDay(new Date());
}

function startOfDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 0, 0, 0, 0);
}

function endOfDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate(), 23, 59, 59, 999);
}

function toDateInputValue(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function initialDuplicateMarker(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('duplicateMarker');
}

function initialView(): AdminView {
  if (initialSubmissionId()) return 'review';
  if (initialDuplicateMarker()) return 'duplicates';
  if (typeof window === 'undefined') return 'review';
  const view = new URLSearchParams(window.location.search).get('view');
  return view === 'coverage' || view === 'orphans' ? view : 'review';
}

function initialSubmissionId(): string | null {
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search).get('submissionId')?.trim() || null;
}

function formatUserSummary(item: PendingSubmission): string {
  const userNo = item.submitter?.publicUid ?? item.userId;
  const group = item.submitter?.role ?? '-';
  const karma = typeof item.submitter?.karma === 'number' && Number.isFinite(item.submitter.karma)
    ? item.submitter.karma
    : '-';
  return `${userNo} / ${group} / K${karma}`;
}

function formatItemTitle(item: PendingSubmission): string {
  return item.poiType || (item.kind === 'comment' ? 'Comment' : 'Image');
}

function formatFlagCount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '-';
  return String(Math.max(0, Math.floor(value)));
}

function pointShareUrl(hash: string): string {
  return `https://oem.re/?x=${encodeURIComponent(hash)}`;
}

function submissionShareUrl(item: PendingSubmission): string {
  const url = new URL(pointShareUrl(item.poiHash));
  url.searchParams.set(item.kind === 'image' ? 'imageId' : 'commentId', item.id);
  return url.toString();
}

function isAdminRole(role: string | undefined): boolean {
  const normalized = role?.trim().toLowerCase();
  return normalized === 'a' || normalized === 'admin' || normalized === 'r' || normalized === 'robot';
}

function statusLabel(status: ModerationStatus): string {
  return status.replace(/_/g, ' ');
}
