import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from './App';
import { MODERATION_STATUSES, type PendingSubmission } from './api';

let root: Root;
let host: HTMLDivElement;
let requests: { url: URL; body: Record<string, unknown> }[];
let rows: PendingSubmission[];
let reads: URL[];
let respondToAction: (url: URL, body: Record<string, unknown>) => Promise<Response>;
let respondToPreview: (url: URL) => Promise<Response>;
let nextOffset: number | null;
let role: string;

function row(id = 'comment'): PendingSubmission {
  return {
    id,
    kind: 'comment',
    markerId: 'marker',
    poiHash: 'hash',
    poiType: 'poi',
    userId: 'author',
    frontier: {
      snapshotId: 'B',
      revision: 2,
      content: 'Frontier text',
      attachments: [],
      filePath: null,
      mimeType: null,
      sizeBytes: null,
      reviewStatus: 'pending_openai',
      createdAt: '2026-10-28',
    },
    publicSnapshot: {
      snapshotId: 'A',
      revision: 1,
      content: 'Public text',
      attachments: [],
      filePath: null,
      mimeType: null,
      sizeBytes: null,
      reviewStatus: 'approved',
      createdAt: '2026-10-27',
    },
    status: 'pending_openai',
    flagCount: 2,
    authorDeletedAt: null,
    adminDeletedAt: null,
    adminDeletedBy: null,
    latestReviewAudit: null,
    parentId: null,
    commentDepth: 0,
    submitter: null,
    createdAt: '2026-10-27',
    updatedAt: '2026-10-28',
  };
}

function screenshotRow(id: string, snapshotId: string): PendingSubmission {
  const item = row(id);
  return {
    ...item,
    frontier: { ...item.frontier, snapshotId, attachments: [{ id: 'answer', spoiler: true, sourceSizeBytes: 14 }] },
  };
}

function button(text: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find((element) => element.textContent === text);
  expect(found, text).toBeTruthy();
  return found!;
}

function mockImageUrls() {
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:comment-screenshot'; }
    static revokeObjectURL() {}
  });
}

async function imageEvent(type: 'load' | 'error', alt = 'Comment screenshot under review') {
  const image = host.querySelector(`img[alt="${alt}"]`);
  expect(image, alt).toBeTruthy();
  await act(async () => { image!.dispatchEvent(new Event(type)); });
}
async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
async function click(text: string) {
  await act(async () => {
    const target = button(text);
    const closed = target.closest('details:not([open])');
    if (closed) closed.querySelector('summary')!.click();
    target.click();
  });
  await flush();
}
beforeEach(() => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  window.history.replaceState(null, '', '/');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  rows = [row()];
  requests = [];
  reads = [];
  nextOffset = null;
  role = 'a';
  respondToAction = async () => Response.json({ ok: true, actorUserId: 'admin', outcome: 'committed' });
  respondToPreview = async () => new Response('image', { headers: { 'content-type': 'image/webp' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://localhost');
      if (url.pathname === '/api/uploads/v1/file/images/A.webp') return Response.json({ message: 'Image file was not found.' }, { status: 404 });
      if (url.pathname.endsWith('/session')) return Response.json({ user: { uid: 'moderator', role } });
      if (url.pathname.endsWith('/reports/history')) return Response.json({ items: [], nextCursor: null });
      if (init?.method === 'PATCH' || (init?.method === 'POST' && url.pathname.endsWith('/restore'))) {
        const body = JSON.parse(String(init.body));
        requests.push({ url, body });
        return respondToAction(url, body);
      }
      reads.push(url);
      if ((url.pathname.endsWith('/file') || url.pathname.includes('/attachments/'))) return respondToPreview(url);
      return Response.json({
        items: rows,
        stats: { total: rows.length, byKind: [], byType: [], byStatus: [], byReviewStatus: [] },
        limit: 100,
        offset: Number(url.searchParams.get('offset') || 0),
        nextOffset,
      });
    }),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
async function mount() {
  await act(async () => root.render(<App />));
  await flush();
}
it('opens all inspector disclosures by default on desktop and shows the stored comment length', async () => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  await mount();
  const sections = [...host.querySelectorAll<HTMLDetailsElement>('.inspector > details')];
  expect(sections).toHaveLength(3);
  expect(sections.every(section => section.open)).toBe(true);
  expect(host.querySelector('.submission-properties')?.textContent).toContain('Comment length13 chars');
});

it('clears reports on public A while review captures the displayed frontier B and phase', async () => {
  await mount();
  expect(host.textContent).toContain('Public text');
  await click('Clear flags');
  expect(requests[0].body).toEqual({ action: 'clear_flags' });
  await click('Approve');
  expect(requests[1].body).toEqual({ action: 'approve', snapshotId: 'B', expectedReviewStatus: 'pending_openai' });
});

it('settles a partial bulk failure before refreshing once and never replays successful commands', async () => {
  rows = [
    row('one'),
    {
      ...row('two'),
      frontier: { ...row().frontier, snapshotId: 'C', reviewStatus: 'pending_audit' },
    },
  ];
  let finish: (response: Response) => void = () => {};
  respondToAction = async (url) =>
    url.pathname.includes('/one/')
      ? Response.json({ code: 'MODERATION_CONFLICT' }, { status: 409 })
      : new Promise((resolve) => {
          finish = resolve;
        });
  await mount();
  await act(async () => host.querySelector<HTMLInputElement>('[aria-label="Select all visible submissions"]')!.click());
  const before = reads.length;
  await click('Approve selected');
  expect(reads).toHaveLength(before);
  expect(requests.map((request) => request.body)).toEqual([
    { action: 'approve', snapshotId: 'B', expectedReviewStatus: 'pending_openai' },
    { action: 'approve', snapshotId: 'C', expectedReviewStatus: 'pending_audit' },
  ]);
  rows = [{ ...row('one'), frontier: { ...row().frontier, snapshotId: 'D' } }];
  await act(async () => {
    finish(Response.json({ ok: true, outcome: 'committed', actorUserId: 'admin' }));
  });
  await flush();
  expect(reads).toHaveLength(before + 1);
  expect(host.textContent).toContain('1 committed, 0 unchanged, 1 conflicts, 0 failed');
  expect(host.textContent).toContain('click again');
  expect(requests).toHaveLength(2);
  await click('Approve');
  expect(requests[2].body).toMatchObject({ snapshotId: 'D' });
});

it('exposes 422 without legacy fallback and refreshes a stale single review before a new click', async () => {
  await mount();
  respondToAction = async () => {
    rows = [
      { ...row(), frontier: { ...row().frontier, reviewStatus: 'pending_audit' } },
    ];
    return Response.json({ code: 'MODERATION_CONFLICT' }, { status: 409 });
  };
  await click('Send to manual');
  expect(requests[0].body).toEqual({
    action: 'send_to_manual',
    snapshotId: 'B',
    expectedReviewStatus: 'pending_openai',
  });
  expect(host.textContent).toContain('Conflict:');
  expect([...host.querySelectorAll('.inspector button')].map((button) => button.textContent)).not.toContain(
    'Send to manual',
  );
  expect(requests).toHaveLength(1);
  respondToAction = async () => Response.json({ code: 'VALIDATION_ERROR' }, { status: 422 });
  await click('Reject');
  expect(requests[1].body).toEqual({ action: 'reject', snapshotId: 'B', expectedReviewStatus: 'pending_audit' });
  expect(host.textContent).toContain('Contract mismatch (422)');
  expect(requests).toHaveLength(2);
});

it('browses hidden comment and image reports without queue dates, pages, and resets after clearing', async () => {
  const hidden = {
    ...row(),
    status: 'stale' as const,
    frontier: { ...row().frontier, reviewStatus: 'rejected' as const },
    publicSnapshot: null,
    authorDeletedAt: '2026-10-01',
  };
  rows = [hidden];
  nextOffset = 100;
  await mount();
  await click('Retained reports');
  expect(reads.at(-1)!.searchParams.get('mode')).toBe('reports');
  expect(reads.at(-1)!.searchParams.has('from')).toBe(false);
  expect(reads.at(-1)!.searchParams.has('status')).toBe(false);
  expect(reads.at(-1)!.searchParams.get('limit')).toBe('100');
  expect(host.textContent).toContain('Hidden: no currently public version.');
  expect(host.querySelector('.inspector')!.textContent).not.toContain('Approve');
  expect(host.querySelector('.inspector')!.textContent).not.toContain('Reject');
  expect(host.querySelector('.inspector')!.textContent).not.toContain('Disable submission');
  rows = [{ ...hidden, id: 'hidden-image', kind: 'image' }];
  nextOffset = null;
  await click('Next report page');
  expect(reads.at(-1)!.searchParams.get('offset')).toBe('100');
  await click('Clear flags');
  expect(requests[0].url.pathname).toContain('/hidden-image/');
  expect(requests[0].body).toEqual({ action: 'clear_flags' });
  expect(reads.at(-1)!.searchParams.get('offset')).toBe('0');
  expect(host.textContent).toContain('Offset 0.');
});

it('loads a retained deep link independently of dates and keeps rejected and disabled facts distinct', async () => {
  window.history.replaceState(null, '', '/?submissionId=old');
  rows = [
    {
      ...row('old'),
      status: 'stale',
      frontier: { ...row().frontier, reviewStatus: 'approved' },
      publicSnapshot: null,
      adminDeletedAt: '2020-01-01',
      adminDeletedBy: 'reviewer',
    },
  ];
  await mount();
  expect([...reads[0].searchParams]).toEqual([
    ['submissionId', 'old'],
    ['limit', '1'],
  ]);
  expect(host.textContent).toContain('reviewer');
  expect(host.querySelector('.inspector')!.textContent).not.toContain('Approve');
  expect(host.querySelector('.inspector')!.textContent).not.toContain('Reject');
  expect(host.querySelector('.inspector')!.textContent).not.toContain('Disable submission');
  expect(host.textContent).not.toContain('Restore');
});

it('captures disable on B separately from review and shows both image versions', async () => {
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL() {
        return 'blob:test-image';
      }
      static revokeObjectURL() {}
    },
  );
  rows = [
    {
      ...row('image'),
      lifecycleVersion: 2,
      kind: 'image',
      frontier: { ...row().frontier, filePath: 'images/B.webp' },
      publicSnapshot: { ...row().publicSnapshot!, filePath: 'images/A.webp' },
    },
  ];
  await mount();
  const images = host.querySelectorAll<HTMLImageElement>('.inspector img');
  expect(images).toHaveLength(2);
  expect(host.querySelector('.submission-properties')?.hasAttribute('open')).toBe(false);
  const properties = () => host.querySelector('.submission-properties')?.textContent;
  expect(properties()).toContain('Pixel dimensions—');
  await act(async () => {
    Object.defineProperties(images[0], { naturalWidth: { value: 1920 }, naturalHeight: { value: 1080 } });
    images[0].dispatchEvent(new Event('load'));
  });
  await act(async () => {
    Object.defineProperties(images[1], { naturalWidth: { value: 800 }, naturalHeight: { value: 600 } });
    images[1].dispatchEvent(new Event('load'));
  });
  expect(properties()).toContain('Pixel dimensions1920 × 1080 px');
  expect(reads.map((url) => url.pathname)).toContain('/api/uploads/v1/public-file/images/A.webp');
  expect(reads.map((url) => url.pathname)).toContain('/api/uploads/v1/file/images/B.webp');
  await click('Disable submission');
  expect(requests[0].body).toEqual({ action: 'disable', snapshotId: 'B', expectedLifecycleVersion: 2 });
});

it('lets a reviewer inspect the exact pending screenshot and the public spoiler setting', async () => {
  role = 'p';
  mockImageUrls();
  rows = [{
    ...row(), frontier: { ...row().frontier, attachments: [{ id: 'answer', spoiler: true, sourceSizeBytes: 14 }, { id: 'second', spoiler: false, sourceSizeBytes: 16 }] },
    publicSnapshot: { ...row().publicSnapshot!, attachments: [{ id: 'answer', spoiler: false, sourceSizeBytes: 14 }] },
  }];
  await mount();
  expect(host.querySelector('img[alt="Comment screenshot under review"]')).toBeTruthy();
  expect(host.querySelector('img[alt="Currently public image"]')).toBeTruthy();
  expect(host.querySelector('.inspector')!.textContent).toContain('Screenshot spoilerOn');
  expect(host.querySelector('.inspector')!.textContent).toContain('Screenshot spoiler: Off');
  expect(fetch).toHaveBeenCalledWith('/api/moderation/v1/pending/comment/snapshots/B/attachments/answer', { credentials: 'include' });
  expect(fetch).toHaveBeenCalledWith('/api/uploads/v1/comments/comment/snapshots/A/attachments/answer', { credentials: 'omit' });
  expect(host.textContent).not.toContain('Send to AI Review');
  expect(host.textContent).not.toContain('Archive _test');
  await imageEvent('load', 'Currently public image');
  expect(button('Approve').disabled).toBe(true);
  await imageEvent('load');
  expect(button('Approve').disabled).toBe(true);
  await act(async () => host.querySelectorAll('img[alt="Comment screenshot under review"]')[1].dispatchEvent(new Event('load')));
  await click('Approve');
  expect(requests[0].body).toMatchObject({ snapshotId: 'B', action: 'approve' });
});

it('blocks single and batch approval through request and decoding failures until the screenshot loads', async () => {
  role = 'p';
  mockImageUrls();
  rows = [screenshotRow('attached', 'B')];
  let finish!: (response: Response) => void;
  respondToPreview = () => new Promise(resolve => { finish = resolve; });
  await mount();
  await act(async () => { host.querySelector<HTMLInputElement>('input[aria-label="Select all visible submissions"]')!.click(); });
  expect(button('Approve').disabled).toBe(true);
  expect(button('Approve selected').disabled).toBe(true);
  await act(async () => {
    finish(Response.json({ message: 'Screenshot unavailable' }, { status: 503 }));
  });
  expect(host.textContent).toContain('Screenshot unavailable');
  expect(button('Approve').disabled).toBe(true);
  expect(button('Approve selected').disabled).toBe(true);
  expect(button('Reject').disabled).toBe(false);
  expect(requests).toHaveLength(0);

  respondToPreview = async () => new Response('image');
  await click('Retry image');
  expect(button('Approve').disabled).toBe(true);
  await imageEvent('error');
  expect(host.textContent).toContain('Unable to display this image.');
  expect(button('Approve selected').disabled).toBe(true);
  await click('Retry image');
  await imageEvent('load');
  expect(button('Approve').disabled).toBe(false);
  expect(button('Approve selected').disabled).toBe(false);
});

it('approves a batch only after each exact screenshot version in it has loaded', async () => {
  role = 'p';
  mockImageUrls();
  const text = row('text-only');
  const textOnly = { ...text, frontier: { ...text.frontier, snapshotId: 'T' } };
  rows = [screenshotRow('first', 'B'), screenshotRow('second', 'C'), textOnly];
  await mount();
  await act(async () => { host.querySelector<HTMLInputElement>('input[aria-label="Select all visible submissions"]')!.click(); });
  await imageEvent('load');
  expect(button('Approve selected').disabled).toBe(true);

  await act(async () => { host.querySelectorAll<HTMLButtonElement>('.queue-main')[1].click(); });
  await flush();
  await imageEvent('load');
  expect(button('Approve selected').disabled).toBe(false);

  rows = [screenshotRow('first', 'B'), screenshotRow('second', 'D'), textOnly];
  await act(async () => { host.querySelector<HTMLButtonElement>('button[aria-label="Refresh"]')!.click(); });
  await flush();
  expect(button('Approve').disabled).toBe(true);
  expect(button('Approve selected').disabled).toBe(true);
  expect(requests).toHaveLength(0);
  await imageEvent('load');
  await click('Approve selected');
  expect(requests.map(({ body }) => [body.action, body.snapshotId])).toEqual([
    ['approve', 'B'], ['approve', 'D'], ['approve', 'T'],
  ]);
});

it('keeps an ordinary account out of the review queue', async () => {
  role = 'n';
  await mount();
  expect(host.textContent).toContain('Reviewer or administrator role required');
  expect(reads).toHaveLength(0);
});

it('restores an author deletion using the inspected lifecycle version and keeps its rejected review', async () => {
  const rejected: PendingSubmission = {
    ...row('archived'),
    status: 'stale',
    frontier: { ...row().frontier, reviewStatus: 'rejected' },
    publicSnapshot: null,
    authorDeletedAt: '2026-11-01',
    lifecycleVersion: 1,
  };
  rows = [rejected];
  await mount();
  respondToAction = async () => {
    rows = [{ ...rejected, lifecycleVersion: 3 }];
    return Response.json({ code: 'MODERATION_CONFLICT' }, { status: 409 });
  };
  await click('Restore submission');
  expect(requests).toHaveLength(1);
  expect(requests[0].url.pathname).toBe('/api/moderation/v1/submissions/archived/restore');
  expect(requests[0].body).toEqual({ expectedLifecycleVersion: 1 });
  expect(host.textContent).toContain('Conflict:');

  respondToAction = async () => {
    rows = [{ ...rejected, lifecycleVersion: 4, authorDeletedAt: null }];
    return Response.json({ ok: true, outcome: 'committed', lifecycleVersion: 4 });
  };
  await click('Restore submission');
  expect(requests).toHaveLength(2);
  expect(requests[1].body).toEqual({ expectedLifecycleVersion: 3 });
  const inspector = host.querySelector('.inspector')!;
  expect(inspector.textContent).toContain('Review statusrejected');
  expect(inspector.textContent).toContain('Hidden: no currently public version.');
  expect(inspector.textContent).not.toContain('Restore submission');
});

it('keeps the restore action and deleted attachment outside reviewer access', async () => {
  role = 'p';
  const archived = row('archived');
  rows = [{
    ...archived,
    deletedAt: '2026-11-01',
    lifecycleVersion: 1,
    publicSnapshot: null,
    frontier: { ...archived.frontier, attachments: [{ id: 'answer', spoiler: true, sourceSizeBytes: 14 }] },
  }];
  await mount();
  const inspector = host.querySelector('.inspector')!;
  expect(inspector.textContent).not.toContain('Restore submission');
  expect(inspector.textContent).not.toContain('Approve');
  expect(reads.some(url => (url.pathname.endsWith('/file') || url.pathname.includes('/attachments/')))).toBe(false);
});


it('keeps a pending click bound to its original row while the inspector selection changes', async () => {
  rows = [row('one'), { ...row('two'), frontier: { ...row().frontier, snapshotId: 'C' } }];
  let finish: (response: Response) => void = () => {};
  respondToAction = async () =>
    new Promise((resolve) => {
      finish = resolve;
    });
  await mount();
  await click('Approve');
  await act(async () => {
    (host.querySelectorAll('.queue-main')[1] as HTMLButtonElement).click();
  });
  expect(host.querySelector('.inspector')!.textContent).toContain('Frontier snapshotC');
  expect(requests).toHaveLength(1);
  expect(requests[0].url.pathname).toContain('/one/');
  expect(requests[0].body).toEqual({ action: 'approve', snapshotId: 'B', expectedReviewStatus: 'pending_openai' });
  await act(async () => {
    finish(Response.json({ ok: true, actorUserId: 'admin', outcome: 'committed' }));
  });
  await flush();
  expect(requests).toHaveLength(1);
});

it('requires a fresh read after a failed conflict refresh instead of offering stale actions', async () => {
  await mount();
  const fetchBefore = globalThis.fetch;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return Response.json({ code: 'MODERATION_CONFLICT' }, { status: 409 });
      if (String(input).includes('/pending')) return Response.json({ code: 'UNAVAILABLE' }, { status: 503 });
      return fetchBefore(input, init);
    }),
  );
  await click('Approve');
  expect(host.textContent).toContain('Queue refresh failed');
  expect(host.querySelector('.inspector')!.textContent).not.toContain('Approve');
});

it('keeps an inspector note separate from a batch decision on other rows', async () => {
  rows = [row('one'), row('two')];
  await mount();
  async function typeNote(selector: string, text: string) {
    const input = host.querySelector<HTMLInputElement>(selector)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  await typeNote('.inspector .decision-note input', 'Only for one');
  await act(async () => host.querySelector<HTMLInputElement>('[aria-label="Select comment two"]')!.click());
  expect(host.querySelector<HTMLInputElement>('.queue-controls input')!.indeterminate).toBe(true);
  await typeNote('.state-actions .decision-note input', 'Batch reason');
  await click('Reject selected');
  await click('Approve');
  expect(requests.map(({ url, body }) => [url.pathname.split('/').at(-2), body.note])).toEqual([
    ['two', 'Batch reason'], ['one', 'Only for one'],
  ]);
});

it('shows every queue status for images and exposes the date controls before filtering', async () => {
  const now = new Date().toISOString();
  rows = [row('comment'), ...MODERATION_STATUSES.map(status => ({
    ...row(status), kind: 'image' as const, status, createdAt: now,
    frontier: { ...row().frontier, filePath: `images/${status} sample.webp` },
  }))];
  await mount();
  const kindButton = host.querySelector<HTMLButtonElement>('[aria-label="Images"][aria-pressed]')!;
  await act(async () => kindButton.click());
  expect(host.querySelectorAll('.queue-item')).toHaveLength(5);
  expect(host.querySelectorAll('.queue-group')).toHaveLength(5);
  const thumbnails = [...host.querySelectorAll<HTMLImageElement>('.queue-thumbnail')];
  expect(thumbnails).toHaveLength(5);
  expect(thumbnails.every(img => img.src.includes('/uploads/v1/file/') && img.src.endsWith('%20sample.webp'))).toBe(true);

  const statusButtons = [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Status of loaded submissions"] button')];
  const flagged = statusButtons.find(button => button.textContent === 'Flagged 1')!;
  await act(async () => flagged.click());
  expect(host.querySelectorAll('.queue-item')).toHaveLength(1);
  expect(host.querySelector('.queue-item input')?.getAttribute('aria-label')).toBe('Select image flagged');
  expect(flagged.closest('details')).toBeNull();
  const week = reads.find(url => url.pathname.endsWith('/pending'))!.searchParams.get('from');
  await click('Today');
  expect(reads.at(-1)!.searchParams.get('from')).not.toBe(week);
  await click('Custom');
  expect(host.querySelectorAll('.date-inputs input[type=date]')).toHaveLength(2);
  expect(host.querySelector('.date-inputs')!.closest('details')).toBeNull();
});

it('keeps an images-only queue usable when a matching image arrives on the next page', async () => {
  nextOffset = 1;
  await mount();
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Images"][aria-pressed]')!.click());
  expect(host.querySelectorAll('.queue-item')).toHaveLength(0);
  rows = [{ ...row('older-image'), kind: 'image', status: 'stale' }];
  nextOffset = null;
  await click('Load more submissions');
  expect(reads.at(-1)!.searchParams.get('offset')).toBe('1');
  expect(host.querySelector('.queue-item input')?.getAttribute('aria-label')).toBe('Select image older-image');
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="All uploads"]')!.click());
  expect(host.querySelectorAll('.queue-item')).toHaveLength(2);
});
