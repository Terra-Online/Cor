export type AdminUser = {
  uid: string; // The session API returns the public OEM ID in uid.
  role: string;
  email?: string;
  nickname?: string;
};

export type ModerationStatus = 'pending_openai' | 'pending_audit' | 'active' | 'flagged' | 'stale';
export const MODERATION_STATUSES: ModerationStatus[] = [
  'pending_openai',
  'pending_audit',
  'active',
  'flagged',
  'stale',
];
export const MODERATION_DATE_FETCH_LIMIT = 10000;

export type ReviewStatus = 'pending_openai' | 'pending_audit' | 'approved' | 'rejected' | 'unknown';
export type ManagementSnapshot = {
  snapshotId: string;
  revision: number;
  reviewVersion?: number;
  content: string | null;
  filePath: string | null;
  attachments: { id: string; spoiler: boolean; sourceSizeBytes: number }[];
  mimeType: string | null;
  sizeBytes: number | null;
  reviewStatus: ReviewStatus;
  createdAt: string;
};
export type HistoricalSnapshot = ManagementSnapshot & {
  reviewVersion: number;
  creatorUserId: string;
  creationSource: 'user' | 'admin';
  baselineSnapshotId: string | null;
  sourceSnapshotId: string | null;
  note: string | null;
};

export type HistoryEvent = {
  id: string;
  object: 'submission' | 'snapshot' | 'report';
  action: 'created' | 'reviewed' | 'deleted' | 'restored' | 'activated' | 'withdrawn' | 'cleared';
  actorUserId: string | null;
  snapshotId: string | null;
  reporterUserId: string | null;
  fromStatus: string | null;
  toStatus: string | null;
  deletedAt: string | null;
  deletedBy: string | null;
  operationId: string | null;
  note: string | null;
  createdAt: string;
};

type ReviewCorrection = {
  decision: 'approved' | 'rejected';
  expectedReviewStatus: ReviewStatus;
  expectedReviewVersion: number;
  note?: string;
};

type RevisionInput = { expectedSnapshotId: string; note?: string } & (
  | { content: string; sourceSnapshotId?: never }
  | { sourceSnapshotId: string; content?: never }
);

export type ModerationAction =
  | { action: 'approve' | 'reject' | 'send_to_manual'; snapshotId: string; expectedReviewStatus: 'pending_openai' | 'pending_audit'; note?: string }
  | { action: 'disable'; snapshotId: string; expectedLifecycleVersion: number }
  | { action: 'restore'; expectedLifecycleVersion: number; note?: string }
  | { action: 'clear_flags' };
export type ActionName = ModerationAction['action'];

export type PendingSubmission = {
  deletedAt?: string | null;
  lifecycleVersion?: number;
  frontier: ManagementSnapshot;
  publicSnapshot: ManagementSnapshot | null;
  authorDeletedAt: string | null;
  adminDeletedAt: string | null;
  adminDeletedBy: string | null;
  latestReviewAudit: { id: string; snapshotId: string; fromStatus: ReviewStatus; toStatus: ReviewStatus; source: string; adminUserId: string | null; note: string | null; createdAt: string } | null;
  id: string;
  kind: 'image' | 'comment';
  markerId: string;
  poiHash: string;
  poiType: string;
  userId: string;
  status: ModerationStatus;
  flagCount: number;
  parentId: string | null;
  commentDepth: number;
  submitter: {
    uid: string;
    uidNumber: number | null;
    publicUid: string | null;
    role: string | null;
    karma: number | null;
    nickname: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
};

export type SubmissionImage = {
  id: string;
  markerId: string;
  url: string;
  content: string | null;
  author: {
    nickname: string;
    publicUid: string;
  } | null;
  status: ModerationStatus;
  upvoteCount: number;
  flagCount: number;
  upvoted?: boolean;
  flagged?: boolean;
  createdAt: string;
};

export type DuplicateImageMarker = {
  markerId: string;
  poiHash: string;
  poiType: string;
  imageCount: number;
  latestCreatedAt: string;
  latestImage: SubmissionImage | null;
};

export type ReviewSubmissionStats = {
  total: number;
  byKind: { kind: PendingSubmission['kind']; count: number }[];
  byType: { type: string; count: number }[];
  byStatus: { status: ModerationStatus; count: number }[];
  byReviewStatus: { reviewStatus: ReviewStatus; count: number }[];
};

export type ImageCoverageMetric = {
  totalPoints: number;
  coveredPoints: number;
  missingPoints: number;
  imageCount: number;
  coverageRate: number;
};

export type ImageCoverageType = ImageCoverageMetric & {
  key: string;
  name: string;
  category: string;
  missingMarkers: {
    markerId: string;
    shortUrl: string;
  }[];
};

export type ImageCoverageCategory = ImageCoverageMetric & {
  key: string;
  name: string;
};

export type ImageCoverageRegion = ImageCoverageMetric & {
  key: string;
  name: string;
  categories: ImageCoverageCategory[];
  types: ImageCoverageType[];
};

export type ImageCoverageReport = {
  generatedAt: string;
  scope: 'prod' | 'test';
  manifest: {
    schemaVersion: number;
    generatedAt: string;
    sourceCommit: string;
  };
  total: ImageCoverageMetric;
  regions: ImageCoverageRegion[];
};

export type UserRegistrationReport = {
  generatedAt: string;
  totalUsers: number;
  firstRegistrationDate: string | null;
  lastRegistrationDate: string | null;
  daily: Array<{ date: string; count: number }>;
  hourly?: Array<{ date: string; hour: number; count: number }>;
  sources: Array<{ source: string; count: number }>;
};

export type TranslationReport = {
  generatedAt: string;
  totalTranslations: number;
  sourceTexts: number;
  glossaryTranslations: number;
  firstTranslationDate: string | null;
  lastTranslationDate: string | null;
  daily: Array<{ date: string; count: number }>;
  sources: Array<{ language: string; count: number }>;
  targets: Array<{ language: string; count: number }>;
  flows: Array<{ sourceLanguage: string; targetLanguage: string; count: number }>;
};

export type UgcLikeReport = {
  generatedAt: string;
  totalLikes: number;
  imageLikes: number;
  commentLikes: number;
  commentDislikes: number;
  uniqueReactors: number;
  likedSubmissions: number;
  firstReactionDate: string | null;
  lastReactionDate: string | null;
  topImage: {
    id: string;
    markerId: string;
    poiType: string;
    filePath: string;
    likeCount: number;
    createdAt: string;
    pointUrl: string;
  } | null;
  daily: Array<{
    date: string;
    imageLikes: number;
    commentLikes: number;
    commentDislikes: number;
  }>;
  contributorLikes: Array<{
    userId: string;
    likeCount: number;
  }>;
};

export type OrphanImageObject = {
  key: string;
  url: string;
  sizeBytes: number;
  uploadedAt: string;
  etag: string;
  contentType: string | null;
  sourceMimeType: string | null;
  convertedToWebp: boolean;
  storageClass: string;
};

export type OrphanImageReport = {
  generatedAt: string;
  items: OrphanImageObject[];
  stats: {
    r2ObjectCount: number;
    r2SizeBytes: number;
    referencedFileCount: number;
    orphanObjectCount: number;
    orphanSizeBytes: number;
  };
};

export type ListPendingSubmissionsOptions = {
  mode?: 'all' | 'reports';
  offset?: number;
  submissionId?: string;
  statuses?: ModerationStatus[];
  from?: string;
  to?: string;
  limit?: number;
};

type ApiErrorPayload = {
  code?: string;
  message?: string;
  error?: {
    code?: string;
    message?: string;
  };
};

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);
const LOCAL_AUTH_API_BASE = 'http://localhost:8787';
const LOCAL_DATA_API_BASE = '/api';
const PROD_API_BASE = 'https://api.opendfieldmap.org';
const ADMIN_HOSTNAME = 'admin.opendfieldmap.org';

export const AUTH_API_BASE = resolveAuthApiBase().replace(/\/$/, '');
export const DATA_API_BASE = resolveDataApiBase().replace(/\/$/, '');

export async function getSession(): Promise<AdminUser | null> {
  const response = await fetch(`${AUTH_API_BASE}/auth/v1/session`, {
    credentials: 'include',
  });
  if (response.status === 401) return null;
  if (!response.ok) throw await toApiError(response);
  const payload = await response.json() as { user?: AdminUser };
  return payload.user ?? null;
}

export async function startGoogleSignIn(callbackURL: string): Promise<string> {
  const response = await fetch(`${AUTH_API_BASE}/auth/v1/sign-in/social`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      provider: 'google',
      callbackURL,
      disableRedirect: true,
    }),
  });
  if (!response.ok) throw await toApiError(response);
  const payload = await response.json() as { url?: string; data?: { url?: string } };
  const redirectUrl = payload.url || payload.data?.url;
  if (!redirectUrl) {
    throw new ApiClientError('OAuth redirect URL missing.', 502, 'OAUTH_REDIRECT_MISSING');
  }
  return redirectUrl;
}

export async function listPendingSubmissions(options: ListPendingSubmissionsOptions = {}): Promise<{
  items: PendingSubmission[];
  stats: ReviewSubmissionStats;
  limit: number;
  offset: number;
  nextOffset: number | null;
}> {
  const params = new URLSearchParams();
  if (options.mode) params.set('mode', options.mode);
  if (options.offset !== undefined) params.set('offset', String(options.offset));
  if (options.submissionId) {
    params.set('submissionId', options.submissionId);
  }
  if (options.statuses && options.statuses.length > 0) {
    params.set('status', options.statuses.join(','));
  }
  if (options.from) {
    params.set('from', options.from);
  }
  if (options.to) {
    params.set('to', options.to);
  }
  params.set('limit', String(options.limit ?? MODERATION_DATE_FETCH_LIMIT));
  const response = await fetch(`${DATA_API_BASE}/moderation/v1/pending?${params.toString()}`, {
    credentials: 'include',
  });
  if (!response.ok) throw await toApiError(response);
  return await response.json();
}

export async function listDuplicateImageMarkers(options: {
  limit?: number;
  offset?: number;
} = {}): Promise<{
  items: DuplicateImageMarker[];
  total: number;
  limit: number;
  offset: number;
}> {
  const limit = options.limit ?? 50;
  const offset = options.offset ?? 0;
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  const response = await fetch(`${DATA_API_BASE}/moderation/v1/images/duplicates?${params.toString()}`, {
    credentials: 'include',
  });
  if (!response.ok) throw await toApiError(response);
  return await response.json();
}

export async function getImageCoverage(): Promise<ImageCoverageReport> {
  const response = await fetch(`${DATA_API_BASE}/moderation/v1/images/coverage?scope=prod`, {
    credentials: 'include',
  });
  if (!response.ok) throw await toApiError(response);
  return await response.json() as ImageCoverageReport;
}

export async function getUserRegistrationReport(): Promise<UserRegistrationReport> {
  const response = await fetch(`${DATA_API_BASE}/admin/v1/reports/registrations`, {
    credentials: 'include',
  });
  if (!response.ok) throw await toApiError(response);
  return await response.json() as UserRegistrationReport;
}

export async function getTranslationReport(): Promise<TranslationReport> {
  const response = await fetch(`${DATA_API_BASE}/admin/v1/reports/translations`, {
    credentials: 'include',
  });
  if (!response.ok) throw await toApiError(response);
  return await response.json() as TranslationReport;
}

export async function getUgcLikeReport(): Promise<UgcLikeReport> {
  const response = await fetch(`${DATA_API_BASE}/admin/v1/reports/ugc-likes`, {
    credentials: 'include',
  });
  if (!response.ok) throw await toApiError(response);
  return await response.json() as UgcLikeReport;
}

export function getPublicImageUrl(filePath: string): string {
  return `${DATA_API_BASE}/uploads/v1/public-file/${encodeObjectPath(filePath)}`;
}

export async function getOrphanImages(): Promise<OrphanImageReport> {
  const response = await fetch(`${DATA_API_BASE}/moderation/v1/images/orphans`, {
    credentials: 'include',
  });
  if (!response.ok) throw await toApiError(response);
  return await response.json() as OrphanImageReport;
}

export async function listDuplicateMarkerImages(markerId: string, options: {
  limit?: number;
  offset?: number;
} = {}): Promise<{
  markerId: string;
  items: SubmissionImage[];
  total: number;
  limit: number;
  offset: number;
}> {
  const limit = options.limit ?? 100;
  const offset = options.offset ?? 0;
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  const response = await fetch(`${DATA_API_BASE}/moderation/v1/images/duplicates/${encodeURIComponent(markerId)}?${params.toString()}`, {
    credentials: 'include',
  });
  if (!response.ok) throw await toApiError(response);
  return await response.json();
}

export async function performModerationAction(
  id: string,
  command: ModerationAction,
): Promise<{ ok: true; outcome: 'committed' | 'no_op' }> {
  const submissionId = encodeURIComponent(id);
  const restore = command.action === 'restore';
  const path = restore ? `submissions/${submissionId}/restore` : `${submissionId}/status`;
  const response = await fetch(`${DATA_API_BASE}/moderation/v1/${path}`, {
    method: restore ? 'POST' : 'PATCH',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(restore ? { expectedLifecycleVersion: command.expectedLifecycleVersion, note: command.note } : command),
  });
  if (!response.ok) throw await toApiError(response);
  return await response.json();
}

function submissionUrl(id: string): string {
  return `${DATA_API_BASE}/moderation/v1/submissions/${encodeURIComponent(id)}`;
}

async function readManagementResponse<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, credentials: 'include' });
  if (!response.ok) throw await toApiError(response);
  return await response.json();
}

export function listSubmissionHistory(id: string, cursor?: string | null, reportsOnly = false) {
  const path = reportsOnly ? 'reports/history' : 'history';
  const query = cursor ? `?${new URLSearchParams({ cursor })}` : '';
  return readManagementResponse<{ items: HistoryEvent[]; nextCursor: string | null }>(
    `${submissionUrl(id)}/${path}${query}`,
  );
}

export function listSubmissionSnapshots(id: string, beforeRevision?: number | null) {
  const query = beforeRevision == null ? '' : `?beforeRevision=${beforeRevision}`;
  return readManagementResponse<{ items: HistoricalSnapshot[]; nextBeforeRevision: number | null }>(
    `${submissionUrl(id)}/snapshots${query}`,
  );
}

function snapshotUrl(id: string, snapshotId: string): string {
  return `${submissionUrl(id)}/snapshots/${encodeURIComponent(snapshotId)}`;
}

export function getHistoricalImageUrl(id: string, snapshotId: string, attachmentId?: string): string {
  return `${snapshotUrl(id, snapshotId)}/file` + (attachmentId ? `?attachmentId=${encodeURIComponent(attachmentId)}` : '');
}

export function correctSubmissionReview(id: string, snapshotId: string, input: ReviewCorrection) {
  return readManagementResponse<{ ok: true; outcome: 'committed' | 'no_op' }>(
    `${snapshotUrl(id, snapshotId)}/review`,
    {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

export function appendSubmissionRevision(id: string, input: RevisionInput) {
  return readManagementResponse<{
    ok: true;
    outcome: 'appended' | 'unchanged';
    submission: {
      id: string;
      markerId: string;
      parentId: string | null;
      depth: number;
      snapshotId: string;
      status: ModerationStatus;
    };
  }>(`${submissionUrl(id)}/revisions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function archiveTestImages(): Promise<{
  archivedRows: number;
  retainedObjects: boolean;
  deletedObjects: 0;
  deletedRows: 0;
}> {
  const response = await fetch(`${DATA_API_BASE}/moderation/v1/test-images`, {
    method: 'DELETE',
    credentials: 'include',
  });
  if (!response.ok) throw await toApiError(response);
  return await response.json() as {
    archivedRows: number;
    retainedObjects: boolean;
    deletedObjects: 0;
    deletedRows: 0;
  };
}

export async function runModerationOnce(): Promise<number> {
  const response = await fetch(`${DATA_API_BASE}/moderation/v1/run`, {
    method: 'POST',
    credentials: 'include',
  });
  if (!response.ok) throw await toApiError(response);
  const payload = await response.json() as { processed: number };
  return payload.processed;
}

export async function runModerationSelected(ids: string[]): Promise<number> {
  const response = await fetch(`${DATA_API_BASE}/moderation/v1/run`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ ids }),
  });
  if (!response.ok) throw await toApiError(response);
  const payload = await response.json() as { processed: number };
  return payload.processed;
}

export type SnapshotImageSource = { url: string; credentials: 'include' | 'omit' };

export function isDeleted(item: PendingSubmission): boolean {
  return Boolean(item.deletedAt ?? item.authorDeletedAt ?? item.adminDeletedAt);
}

export function getReviewImageUrl(filePath: string): string {
  return `${DATA_API_BASE}/uploads/v1/file/${encodeObjectPath(filePath)}`;
}

export function getSnapshotImageSource(
  item: PendingSubmission,
  view: 'frontier' | 'public',
  isAdmin: boolean,
  attachmentId?: string,
): SnapshotImageSource | null {
  const snapshot = view === 'public' ? item.publicSnapshot : item.frontier;
  if (!snapshot) return null;

  if (item.kind === 'image') {
    if (!snapshot.filePath) return null;
    return view === 'public'
      ? { url: getPublicImageUrl(snapshot.filePath), credentials: 'omit' }
      : { url: getReviewImageUrl(snapshot.filePath), credentials: 'include' };
  }

  if (!attachmentId) return null;
  const path = `${encodeURIComponent(item.id)}/snapshots/${encodeURIComponent(snapshot.snapshotId)}/attachments/${encodeURIComponent(attachmentId)}`;
  if (snapshot.snapshotId === item.publicSnapshot?.snapshotId) {
    return { url: `${DATA_API_BASE}/uploads/v1/comments/${path}`, credentials: 'omit' };
  }
  if (!isDeleted(item) &&
      (snapshot.reviewStatus === 'pending_audit' || snapshot.reviewStatus === 'pending_openai')) {
    return { url: `${DATA_API_BASE}/moderation/v1/pending/${path}`, credentials: 'include' };
  }
  return isAdmin ? { url: getHistoricalImageUrl(item.id, snapshot.snapshotId, attachmentId), credentials: 'include' } : null;
}

export async function fetchSnapshotImageBlobUrl({ url, credentials }: SnapshotImageSource): Promise<string> {
  const response = await fetch(url, { credentials });
  if (!response.ok) throw await toApiError(response);
  return URL.createObjectURL(await response.blob());
}

function resolveAuthApiBase(): string {
  const configured = import.meta.env.VITE_AUTH_API_BASE?.trim();
  if (configured) {
    return configured;
  }

  const hostname = currentHostname();

  if (LOCAL_HOSTNAMES.has(hostname)) {
    return LOCAL_AUTH_API_BASE;
  }

  if (hostname === ADMIN_HOSTNAME) {
    return PROD_API_BASE;
  }

  if (import.meta.env.PROD) {
    return PROD_API_BASE;
  }

  return LOCAL_AUTH_API_BASE;
}

function resolveDataApiBase(): string {
  const configured = import.meta.env.VITE_DATA_API_BASE?.trim();
  if (configured) {
    return configured;
  }

  const hostname = currentHostname();

  if (LOCAL_HOSTNAMES.has(hostname)) {
    return LOCAL_DATA_API_BASE;
  }

  if (hostname === ADMIN_HOSTNAME || import.meta.env.PROD) {
    return PROD_API_BASE;
  }

  return LOCAL_DATA_API_BASE;
}

function currentHostname(): string {
  if (typeof window === 'undefined') {
    return '';
  }

  return window.location.hostname.trim().toLowerCase();
}

async function toApiError(response: Response): Promise<ApiClientError> {
  try {
    const payload = await response.json() as ApiErrorPayload;
    const code = payload.code || payload.error?.code || `HTTP_${response.status}`;
    const message = payload.message || payload.error?.message || code;
    return new ApiClientError(message, response.status, code);
  } catch {
    return new ApiClientError(`HTTP ${response.status}`, response.status, `HTTP_${response.status}`);
  }
}

function encodeObjectPath(path: string): string {
  return path.split('/').map((segment) => encodeURIComponent(segment)).join('/');
}
