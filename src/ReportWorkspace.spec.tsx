import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type {} from 'vitest/jsdom';
import { DATA_API_BASE, type TranslationReport, type UserRegistrationReport } from './api';
import { ReportLocaleProvider } from './reportLocale';
import TranslationReportPage from './TranslationReportPage';
import UserReportPage from './UserReportPage';

const generatedAt = '2026-05-31T12:00:00Z';
const registrations: UserRegistrationReport = {
  generatedAt,
  totalUsers: 16,
  firstRegistrationDate: '2026-04-01',
  lastRegistrationDate: '2026-05-31',
  daily: [{ date: '2026-04-01', count: 11 }, { date: '2026-05-31', count: 5 }],
  hourly: [
    { date: '2026-04-01', hour: 9, count: 11 },
    { date: '2026-05-31', hour: 9, count: 3 },
    { date: '2026-05-31', hour: 22, count: 2 },
  ],
  sources: [{ source: 'github', count: 9 }, { source: 'google', count: 3 }],
};
const translations: TranslationReport = {
  generatedAt,
  totalTranslations: 12,
  sourceTexts: 9,
  glossaryTranslations: 4,
  firstTranslationDate: '2026-05-31',
  lastTranslationDate: '2026-05-31',
  daily: [{ date: '2026-05-31', count: 12 }],
  sources: [{ language: 'en', count: 9 }, { language: 'ko', count: 3 }],
  targets: [{ language: 'ja', count: 9 }, { language: 'en', count: 3 }],
  flows: [
    { sourceLanguage: 'en', targetLanguage: 'ja', count: 9 },
    { sourceLanguage: 'ko', targetLanguage: 'en', count: 3 },
  ],
};

let host: HTMLDivElement;
let root: Root;
const transport = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('localStorage', jsdom.window.localStorage);
  transport.mockReset();
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => url.endsWith('/auth/v1/session')
    ? Promise.resolve(Response.json({ user: { uid: '12345AB', nickname: 'Review <&> Team', role: 'a' } }))
    : transport(url, init)));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(generatedAt));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  document.documentElement.removeAttribute('lang');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function mount(path: string, page: ReactElement) {
  window.history.replaceState(null, '', path);
  await act(async () => root.render(<ReportLocaleProvider>{page}</ReportLocaleProvider>));
}

async function clickButton(label: string) {
  const button = [...host.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
  expect(button, label).toBeDefined();
  await act(async () => button!.click());
}

function expectReportReads(report: string, count: number) {
  expect(transport).toHaveBeenCalledTimes(count);
  for (const [url, init] of transport.mock.calls) {
    expect(url).toBe(`${DATA_API_BASE}/admin/v1/reports/${report}`);
    expect(init?.method ?? 'GET').toBe('GET');
    expect(init?.credentials).toBe('include');
  }
}

it('shows registrations, preserves the selected language in report links, and filters the trend', async () => {
  transport.mockResolvedValueOnce(Response.json(registrations));
  await mount('/report/users?lang=zh-CN', <UserReportPage />);
  const language = host.querySelector<HTMLSelectElement>('select[aria-label="选择语言"]')!;
  await act(async () => {
    language.value = 'en';
    language.dispatchEvent(new Event('change', { bubbles: true }));
  });

  expect(host.querySelector('h1')?.textContent).toBe('User Registration Report');
  expect(window.location.search).toBe('?lang=en');
  expect(window.localStorage.getItem('oem-report-locale')).toBe('en');
  const nav = host.querySelector('nav')!;
  expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('Users');
  expect([...nav.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(
    expect.arrayContaining(['/report?lang=en', '/report/users?lang=en', '/report/translations?lang=en']),
  );

  expect(host.querySelector('.report-donut strong')?.textContent).toBe('16');
  const github = host.querySelector('.report-distribution-legend li');
  expect(github?.querySelector('span')?.textContent).toBe('GitHub');
  expect(github?.querySelector('strong')?.textContent).toBe('9');
  expect(github?.querySelector('small')?.textContent).toBe('75%');
  expect(host.querySelector('main')?.textContent).toMatch(/Range total\s*16/);
  const hourly = host.querySelector('.registration-hours')!;
  const bin = (label: string) => hourly.querySelector(`[aria-label="${label}"]`);
  expect(hourly.querySelectorAll('.report-hour-bar')).toHaveLength(24);
  expect(bin('09:00 · 14 users')).not.toBeNull();
  expect(bin('00:00 · 0 users')).not.toBeNull();
  const watermark = decodeURIComponent(document.body.style.getPropertyValue('--page-watermark'));
  expect(watermark).toContain('Review &lt;&amp;&gt; Team');
  expect(watermark).toContain('OEM ID · 12345AB');
  expect(watermark).toContain('translate(104 62)');
  expect(watermark).toContain('translate(312 186)');
  await clickButton('30 days');
  expect(host.querySelector('main')?.textContent).toMatch(/Range total\s*5/);
  expect(bin('09:00 · 3 users')).not.toBeNull();
  expect(bin('22:00 · 2 users')).not.toBeNull();
  expect(bin('09:00 · 14 users')).toBeNull();
  expectReportReads('registrations', 1);
});

it('opens translations in the saved language and recovers from a failed report read on retry', async () => {
  window.localStorage.setItem('oem-report-locale', 'en');
  transport
    .mockResolvedValueOnce(Response.json({ message: 'Translation service offline' }, { status: 503 }))
    .mockResolvedValueOnce(Response.json(translations));
  await mount('/report/translations', <TranslationReportPage />);
  expect(host.querySelector('nav [aria-current="page"]')?.textContent).toBe('Translations');
  expect(window.location.search).toBe('?lang=en');
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Translation service offline');
  expectReportReads('translations', 1);

  await clickButton('Retry');
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.querySelector('main')?.textContent).toMatch(/Glossary matches\s*4/);
  const languageLegends = [...host.querySelectorAll('.report-distribution-legend')];
  expect(languageLegends).toHaveLength(2);
  const english = languageLegends.map(legend => [...legend.querySelectorAll('li')].find(row => row.textContent?.includes('English')));
  expect(english.map(row => row?.querySelector('small')?.textContent)).toEqual(['75%', '25%']);
  expect(english[0]?.querySelector('i')?.style.backgroundColor).toBe(english[1]?.querySelector('i')?.style.backgroundColor);
  const flow = [...host.querySelectorAll('li')].find(item => item.textContent?.includes('English · en → Japanese · ja'));
  expect(flow?.textContent).toContain('75%');
  expectReportReads('translations', 2);
});

it('keeps report data hidden when the OEM session is unavailable', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/auth/v1/session')
    ? new Response(null, { status: 401 }) : Response.json(registrations)));
  await mount('/report/users?lang=en', <UserReportPage />);
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Sign in with an OEM administrator account.');
  expect(host.querySelector('.report-metrics')).toBeNull();
  expect(document.body.style.getPropertyValue('--page-watermark')).toBe('');
});
