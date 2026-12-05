import { useState, type ReactNode } from 'react';
import type { AdminUser } from './api';
import { useIdentityWatermark } from './useIdentityWatermark';

export type WorkspaceView = 'review' | 'reports' | 'duplicates' | 'coverage' | 'orphans';

const viewLabels: Record<WorkspaceView, string> = {
  review: 'Review queue',
  reports: 'Retained reports',
  duplicates: 'Duplicate images',
  coverage: 'Image coverage',
  orphans: 'Orphan images',
};

const reportLinks = [
  { href: '/report', label: 'Images', icon: 'image' },
  { href: '/report/users', label: 'Users', icon: 'users' },
  { href: '/report/translations', label: 'Translations', icon: 'translations' },
] as const;

const paths = {
  review: 'M3 5h14v9H3z M3 10h4l1 2h4l1-2h4',
  reports: 'M5 3h10v14l-5-3-5 3z',
  duplicates: 'M7 7h10v10H7z M13 4H4v9',
  coverage: 'M3 16h14 M5 13V9 M10 13V4 M15 13V7',
  orphans: 'M3 6h6l2 2h6v8H3z',
  image: 'M3 4h14v12H3z M3 14l5-5 3 3 2-2 4 4 M13.5 7h.01',
  users: 'M12 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M3 16a6 6 0 0 1 12 0 M14 4a3 3 0 0 1 0 5 M15 11a5 5 0 0 1 3 5',
  translations: 'M2 5h10 M7 3v2 M4 7c1 3 3 5 6 7 M10 6c-1 4-3 6-7 9 M11 17l3-8 3 8 M12 14h4',
  menu: 'M3 5h14 M3 10h14 M3 15h14',
  lock: 'M5 9h10v8H5z M7 9V6a3 3 0 0 1 6 0v3 M10 12v2',
  comment: 'M3 4h14v9H8l-4 3v-3H3z',
  refresh: 'M16.4 8a6.5 6.5 0 0 0-11-3L3 7 M3 3v4h4 M3.6 12a6.5 6.5 0 0 0 11 3l2.4-2 M17 17v-4h-4',
} as const;

export function ReviewIcon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}

export default function ReviewWorkspace({ user, reviewerOnly, view, onNavigate, toolbar, maintenance, inspectorBack, children }: {
  user?: AdminUser;
  reviewerOnly?: boolean;
  view?: WorkspaceView;
  onNavigate?: (view: WorkspaceView) => void;
  toolbar?: ReactNode;
  maintenance?: ReactNode;
  inspectorBack?: { onClick: () => void; linked: boolean };
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  useIdentityWatermark(user);
  const name = user?.nickname || user?.email || user?.uid;
  return (
    <div className="app-shell">
      <aside className="workspace-sidebar">
        <div className="workspace-brand">
          <strong>OEM Moderation</strong>
          <button className="mobile-menu" aria-label="Workspace navigation" aria-controls="workspace-navigation" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><ReviewIcon name="menu" /></button>
        </div>
        <div id="workspace-navigation" className={menuOpen ? 'workspace-nav open' : 'workspace-nav'}>
          {user && onNavigate && <nav aria-label="Moderation">
            <h2>Moderation</h2>
            {(Object.entries(viewLabels) as [WorkspaceView, string][]).filter(([key]) => !reviewerOnly || (key !== 'coverage' && key !== 'orphans')).map(([key, label]) => (
              <button key={key} type="button" aria-current={view === key ? 'page' : undefined} onClick={() => { onNavigate(key); setMenuOpen(false); }}>
                <ReviewIcon name={key} />{label}
              </button>
            ))}
          </nav>}
          <nav aria-label="Reports">
            <h2>Reports</h2>
            {reportLinks.map(link => <a key={link.href} href={link.href}><ReviewIcon name={link.icon} />{link.label}</a>)}
          </nav>
          {maintenance && <div className="workspace-maintenance">{maintenance}</div>}
          <div className="workspace-account">
            <strong>{name || 'Open Endfield Map'}</strong>
            <small>{reviewerOnly ? 'Reviewer' : user ? 'Administrator' : 'Admin workspace'}</small>
            {user && <small>OEM ID · {user.uid}</small>}
          </div>
        </div>
      </aside>
      <div className="workspace-canvas">
        <header className="workspace-bar">
          <nav className="workspace-path" aria-label="Breadcrumb">
            <span className={inspectorBack ? 'workspace-path-default with-inspector' : 'workspace-path-default'}>
              <span>Moderation</span><i aria-hidden="true">/</i><strong>{view ? viewLabels[view] : 'Access'}</strong>
            </span>
            {inspectorBack && <span className={inspectorBack.linked ? 'workspace-inspector-path linked' : 'workspace-inspector-path'}>
              <button type="button" onClick={inspectorBack.onClick}>← {inspectorBack.linked ? 'Review queue' : 'Submissions'}</button>
              <i aria-hidden="true">/</i><strong aria-current="page">Submission</strong>
            </span>}
          </nav>
          {toolbar}
        </header>
        {children}
      </div>
    </div>
  );
}
