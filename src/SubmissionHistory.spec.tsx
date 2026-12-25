import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SubmissionHistory, { SubmissionReports } from './SubmissionHistory';
import type { HistoricalSnapshot, HistoryEvent, PendingSubmission } from './api';

const older: HistoricalSnapshot = {
  snapshotId: 'A', revision: 1, reviewStatus: 'approved', reviewVersion: 9,
  attachments: [], content: 'First version', filePath: 'ugc/private/A.webp', mimeType: 'image/webp', sizeBytes: 120,
  creatorUserId: 'author', createdAt: '2026-10-02 09:10:11', creationSource: 'user',
  baselineSnapshotId: null, sourceSnapshotId: null, note: null,
};
const newer: HistoricalSnapshot = {
  ...older, snapshotId: 'B', revision: 2, reviewStatus: 'rejected', reviewVersion: 3, content: 'Second version',
  creatorUserId: 'admin', creationSource: 'admin', baselineSnapshotId: 'A', note: 'Second edit',
};
const item: PendingSubmission = {
  id: 'item', kind: 'comment', frontier: newer, publicSnapshot: older, userId: 'author', markerId: 'marker',
  poiHash: 'hash', poiType: 'poi', status: 'stale', flagCount: 0, parentId: null, commentDepth: 0, submitter: null,
  authorDeletedAt: null, adminDeletedAt: null, adminDeletedBy: null, latestReviewAudit: null,
  createdAt: older.createdAt, updatedAt: newer.createdAt,
};
const event: HistoryEvent = {
  id: 'event', object: 'report', action: 'cleared', actorUserId: 'admin', snapshotId: null,
  reporterUserId: 'reporter', fromStatus: null, toStatus: null, deletedAt: null, deletedBy: null,
  operationId: 'clear-group', note: 'cleared reason', createdAt: older.createdAt,
};
let host: HTMLDivElement;
let root: Root;
const refresh = vi.fn<() => Promise<void>>();
const fetcher = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>();
const page = (items: HistoricalSnapshot[], nextBeforeRevision: number | null = null) =>
  Response.json({ items, nextBeforeRevision });
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  fetcher.mockReset();
  refresh.mockReset().mockResolvedValue();
  vi.stubGlobal('fetch', fetcher);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
async function render(row = item) {
  await act(async () => root.render(<>
    <SubmissionReports key={row.id} item={row} revision={0} />
    <SubmissionHistory item={row} onRefresh={refresh} />
  </>));
}
async function click(label: string) {
  const button = [...host.querySelectorAll('button')].find(element => element.textContent?.startsWith(label));
  expect(button, label).toBeDefined();
  expect(button!.disabled, label).toBe(false);
  await act(async () => {
    const disclosure = button!.closest('details:not([open])');
    if (disclosure) disclosure.querySelector('summary')!.click();
    button!.click();
  });
}
async function change(selector: 'input:not([type=radio])' | 'textarea', value: string) {
  const field = host.querySelector(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const writes = () => fetcher.mock.calls.filter(([, options]) => options?.method);
const requestBody = (index: number) => JSON.parse(String(writes()[index][1]?.body));

it('reads each history on intent, retains earlier pages, and ignores late events after switching submissions', async () => {
  let finish!: (response: Response) => void;
  fetcher.mockImplementation(async input => {
    if (input.includes('/reports/history')) {
      const more = input.includes('cursor=');
      return Response.json({ items: [{ ...event, id: more ? 'old' : 'new', action: more ? 'withdrawn' : 'cleared' }], nextCursor: more ? null : 'a+b=' });
    }
    return new Promise(resolve => { finish = resolve; });
  });
  await render();
  expect(fetcher).not.toHaveBeenCalled();
  await act(async () => {
    const disclosure = host.querySelector<HTMLDetailsElement>('.submission-reports')!;
    disclosure.open = true;
    disclosure.dispatchEvent(new Event('toggle'));
  });
  expect(host.querySelector('.submission-reports time')?.getAttribute('datetime')).toBe(event.createdAt);
  expect(host.querySelector('.submission-reports td')?.textContent).toBe('reporter');
  await click('Load older records');
  expect(fetcher.mock.calls[1][0]).toContain('/reports/history?cursor=a%2Bb%3D');
  expect(host.textContent).toContain('Cleared');
  expect(host.textContent).toContain('Withdrawn');
  expect(host.textContent).toContain('clear-group');
  expect(host.textContent).toContain('reporter');
  await click('Activity');
  expect(fetcher.mock.calls[2][0]).toMatch(/\/item\/history$/);
  await render({ ...item, id: 'other' });
  await act(async () => finish(Response.json({ items: [event], nextCursor: null })));
  expect(host.textContent).not.toContain('cleared reason');
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(writes()).toHaveLength(0);
});

it('paginates versions, binds corrections to the inspected review, and discards the old form after a conflict', async () => {
  let version = 9;
  fetcher.mockImplementation(async (input, init) => {
    if (init?.method === 'PATCH') {
      if (version === 9) {
        version = 11;
        return Response.json({ code: 'MODERATION_CONFLICT' }, { status: 409 });
      }
      return Response.json({ ok: true, outcome: 'no_op' });
    }
    return input.includes('beforeRevision=2') ? page([{ ...older, reviewVersion: version }]) : page([newer], 2);
  });
  await render({ ...item, kind: 'image' });
  await click('Versions');
  async function inspectAndCorrect() {
    await click('Load older records');
    await click('v1 · A');
    expect(host.querySelector('a')?.getAttribute('href')).toMatch(/\/item\/snapshots\/A\/file$/);
    await click('Correct review');
    await act(async () => host.querySelector<HTMLInputElement>('input[value="rejected"]')!.click());
    await change('input:not([type=radio])', '  audit note  ');
    await click('Save correction');
  }
  await inspectAndCorrect();
  expect(writes()[0][0]).toMatch(/\/item\/snapshots\/A\/review$/);
  expect(requestBody(0)).toEqual({ decision: 'rejected', expectedReviewVersion: 9, expectedReviewStatus: 'approved', note: 'audit note' });
  expect(host.textContent).toContain('Version conflict');
  expect(host.querySelector('form')).toBeNull();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(writes()).toHaveLength(1);
  await inspectAndCorrect();
  expect(requestBody(1)).toMatchObject({ expectedReviewVersion: 11 });
  expect(host.textContent).toContain('already matched');
});

it('requires the displayed historical screenshot to load before an approval correction', async () => {
  const attached = { ...newer, filePath: null, attachments: [{ id: "answer", spoiler: true, sourceSizeBytes: 10 }] };
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:history-image'; }
    static revokeObjectURL() {}
  });
  fetcher.mockImplementation(async (input, init) => {
    if (init?.method === 'PATCH') return Response.json({ outcome: 'committed' });
    return input.endsWith('/file?attachmentId=answer') ? new Response('image') : page([attached]);
  });
  await render({ ...item, frontier: attached });
  await click('Versions');
  await click('v2');
  await click('Correct review');
  await act(async () => host.querySelector<HTMLInputElement>('input[value="approved"]')!.click());
  const save = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(save.disabled).toBe(true);
  await act(async () => host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(writes()).toHaveLength(0);
  await act(async () => host.querySelector('img[alt="Historical image under review"]')!.dispatchEvent(new Event('load')));
  await click('Save correction');
  expect(requestBody(0)).toMatchObject({ decision: 'approved', expectedReviewVersion: 3 });
});

it('reuses a retained snapshot from this submission against the displayed frontier', async () => {
  fetcher.mockImplementation(async (_, init) => init?.method === 'POST'
    ? Response.json({ ok: true, outcome: 'appended', submission: { id: 'item', snapshotId: 'C' } })
    : page([newer, older]));
  await render();
  await click('Versions');
  await click('v1 · A');
  await click('Reuse this version');
  expect(host.querySelector('form')?.textContent).toContain('Append to v2 · B');
  expect(host.querySelector('form')?.textContent).toContain('Reuse content from · v1 · A');
  await click('Append revision');
  expect(writes()[0][0]).toMatch(/\/item\/revisions$/);
  expect(requestBody(0)).toEqual({ expectedSnapshotId: 'B', sourceSnapshotId: 'A' });
  expect(host.textContent).toContain('Revision appended · C');
});

it('clears an image caption and reconciles an ambiguous queue failure with reads only', async () => {
  let committed = false;
  fetcher.mockImplementation(async (_, init) => {
    if (init?.method === 'POST') {
      committed = true;
      return Response.json({ message: 'Queue unavailable' }, { status: 503 });
    }
    return page(committed ? [{ ...newer, snapshotId: 'C', revision: 3, reviewStatus: 'pending_openai', content: '' }, newer] : [newer]);
  });
  refresh.mockRejectedValueOnce(new Error('Queue list offline'));
  await render({ ...item, kind: 'image' });
  await click('Versions');
  await click('v2 · B');
  await click('Edit image caption');
  await change('textarea', '');
  await click('Append revision');
  expect(requestBody(0)).toEqual({ expectedSnapshotId: 'B', content: '' });
  expect(host.textContent).toContain('Revision may already be saved');
  expect(host.textContent).toContain('Could not refresh submission');
  expect(host.textContent).not.toContain('Revision appended');
  await click('Retry refresh');
  await click('v3 · C');
  expect(host.textContent).toContain('New revisions are available after the current review');
  expect(host.textContent).not.toContain('Edit image caption');
  expect(host.textContent).not.toContain('Correct review');
  expect(writes()).toHaveLength(1);
});

it('discards a stale draft and refreshes the queue without displaying the prior submission’s receipt after navigation', async () => {
  let baseline = newer;
  let finish!: (response: Response) => void;
  fetcher.mockImplementation(async (_, init) => init?.method === 'POST'
    ? new Promise(resolve => { finish = resolve; }) : page([baseline]));
  await render();
  await click('Versions');
  await click('v2 · B');
  await click('Edit comment');
  await change('textarea', 'Old draft');
  baseline = { ...newer, snapshotId: 'C', revision: 3 };
  await render({ ...item, frontier: baseline });
  expect(host.querySelector('textarea')).toBeNull();
  await click('v3 · C');
  await click('Edit comment');
  await change('textarea', 'Updated comment');
  await click('Append revision');
  await render({ ...item, id: 'other' });
  await act(async () => finish(Response.json({ ok: true, outcome: 'appended', submission: { snapshotId: 'D' } })));
  expect(requestBody(0)).toEqual({ expectedSnapshotId: 'C', content: 'Updated comment' });
  expect(writes()).toHaveLength(1);
  expect(host.textContent).not.toContain('Revision appended');
  expect(refresh).toHaveBeenCalledOnce();
});
