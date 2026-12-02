import { useEffect, useState, type ReactNode } from 'react';
import { getSession, type AdminUser } from './api';
import { useIdentityWatermark } from './useIdentityWatermark';
import { ReviewIcon } from './ReviewWorkspace';
import {
  REPORT_LOCALES, REPORT_LOCALE_LABELS, formatReportDate, reportHref, useReportLocale,
} from './reportLocale';
import './report.css';

const links = [
  { section: 'images', path: '/report', icon: 'image' },
  { section: 'users', path: '/report/users', icon: 'users' },
  { section: 'translations', path: '/report/translations', icon: 'translations' },
] as const;

const COPY = {
  'zh-CN': { reports: '报表', moderation: '审核工作区', images: '影像', users: '用户', translations: '翻译', menu: '工作区导航', language: '选择语言', updated: '更新于', retry: '重试', sessionRequired: '请先登录 OEM 管理员账户。' },
  'zh-HK': { reports: '報表', moderation: '審核工作區', images: '影像', users: '用戶', translations: '翻譯', menu: '工作區導覽', language: '選擇語言', updated: '更新於', retry: '重試', sessionRequired: '請先登入 OEM 管理員帳戶。' },
  en: { reports: 'Reports', moderation: 'Moderation', images: 'Images', users: 'Users', translations: 'Translations', menu: 'Workspace navigation', language: 'Select language', updated: 'Updated', retry: 'Retry', sessionRequired: 'Sign in with an OEM administrator account.' },
};

type LoadState<T> = { status: 'loading' } | { status: 'error'; message: string; sessionMissing?: boolean } | { status: 'ready'; data: T; user: AdminUser };

export default function ReportHeader<T>({
  active, title, loading, errorTitle, unavailable, load, generatedAt, children,
}: {
  active: typeof links[number]['section'];
  title: string;
  loading: string;
  errorTitle: string;
  unavailable: string;
  load: () => Promise<T>;
  generatedAt: (data: T) => string;
  children: (data: T) => ReactNode;
}) {
  const { locale, setLocale } = useReportLocale();
  const copy = COPY[locale];
  const [menuOpen, setMenuOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });
  useEffect(() => {
    let current = true;
    Promise.all([load(), getSession()]).then(([data, user]) => {
      if (!current) return;
      setState(user?.uid ? { status: 'ready', data, user } : { status: 'error', message: '', sessionMissing: true });
    }).catch((error: unknown) => {
      if (current) setState({ status: 'error', message: error instanceof Error ? error.message : '' });
    });
    return () => { current = false; };
  }, [attempt, load]);

  useEffect(() => {
    const previous = document.title;
    document.title = `${title} | Cor`;
    return () => { document.title = previous; };
  }, [title]);

  useEffect(() => {
    if (state.status === 'ready' && window.location.hash) {
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
    }
  }, [state.status]);

  useIdentityWatermark(state.status === 'ready' ? state.user : undefined);

  const updated = state.status === 'ready' ? generatedAt(state.data) : null;
  return (
    <div className="report-page" data-report={active} data-state={state.status}>
      <aside className="report-sidebar">
        <div className="report-brand">
          <strong>OEM Moderation</strong>
          <button type="button" className="report-menu-toggle" aria-label={copy.menu} aria-controls="report-navigation" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><ReviewIcon name="menu" /></button>
        </div>
        <div className="report-navigation" id="report-navigation" data-open={menuOpen}>
          <a className="report-moderation-link" href="/"><ReviewIcon name="review" />{copy.moderation}</a>
          <nav aria-label={copy.reports}>
            <h2>{copy.reports}</h2>
            {links.map(link => (
              <a key={link.section} href={reportHref(link.path, locale)} aria-current={active === link.section ? 'page' : undefined}>
                <ReviewIcon name={link.icon} />{copy[link.section]}
              </a>
            ))}
          </nav>
          <a className="report-map-link" href="https://opendfieldmap.org" target="_blank" rel="noreferrer">Open Endfield Map <span aria-hidden="true">↗</span></a>
        </div>
      </aside>
      <div className="report-canvas">
        <header className="report-topbar">
          <div className="report-path"><span>{copy.reports}</span><i aria-hidden="true">/</i><strong>{copy[active]}</strong></div>
          <select aria-label={copy.language} value={locale} onChange={event => setLocale(event.target.value as typeof locale)}>
            {REPORT_LOCALES.map(option => <option key={option} value={option}>{REPORT_LOCALE_LABELS[locale][option]}</option>)}
          </select>
        </header>
        <main className="report-main">
          <div className="report-title">
            <h1>{title}</h1>
            {updated && <small>{copy.updated} <time dateTime={updated}>{formatReportDate(updated, locale, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time></small>}
          </div>
          {state.status === 'loading' && <p className="report-state" role="status"><span className="report-spinner" aria-hidden="true" />{loading}</p>}
          {state.status === 'error' && <section className="report-state report-failure" role="alert">
            <h2>{errorTitle}</h2><p>{state.sessionMissing ? copy.sessionRequired : state.message || unavailable}</p>
            <button type="button" onClick={() => { setState({ status: 'loading' }); setAttempt(attempt + 1); }}>{copy.retry}</button>
            <a href="/">{copy.moderation}</a>
          </section>}
          {state.status === 'ready' && children(state.data)}
        </main>
      </div>
    </div>
  );
}
