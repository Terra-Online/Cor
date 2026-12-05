import { useState } from 'react';
import type { ActionName } from './api';

const labels = {
  approve: 'Approve', reject: 'Reject', disable: 'Disable submission', restore: 'Restore submission',
  send_to_manual: 'Send to manual', clear_flags: 'Clear flags', ai: 'Send to AI Review',
};

export function actionLabel(action: ActionName) {
  return labels[action];
}

export default function ModerationActions({ actions, bulk, busy, allowAi, approvalBlocked, onAction }: {
  actions: ActionName[];
  bulk?: boolean;
  busy: boolean;
  allowAi: boolean;
  approvalBlocked: boolean;
  onAction: (action: ActionName | 'ai', note: string) => Promise<void | boolean>;
}) {
  const [note, setNote] = useState('');
  const review: ActionName[] = actions.filter(action => action === 'approve' || action === 'reject' || action === 'restore');
  const other = actions.filter(action => !review.includes(action));
  const secondary = allowAi && actions.includes('send_to_manual') ? [...other, 'ai' as const] : other;
  const primary = review.length ? review : secondary;
  const button = (action: ActionName | 'ai') => (
    <button key={action} type="button" className={action} disabled={busy || (action === 'approve' && approvalBlocked)}
      onClick={async () => { if (await onAction(action, note)) setNote(''); }}>
      {labels[action]}{bulk ? ' selected' : ''}
    </button>
  );

  return <div className="decision-controls">
    {review.length > 0 && <label className="decision-note">
      <span>{bulk ? 'Batch note' : 'Moderator note'}</span>
      <input value={note} onChange={event => setNote(event.target.value)} placeholder="Optional" disabled={busy} />
    </label>}
    {approvalBlocked && <p role="status">{bulk ? 'Open each selected item and load its image before approving the batch.' : 'Load this image before approving.'}</p>}
    <div className="actions">
      {primary.map(button)}
      {review.length > 0 && secondary.length > 0 && <details className="secondary-actions">
        <summary>More actions</summary><div>{secondary.map(button)}</div>
      </details>}
    </div>
  </div>;
}
