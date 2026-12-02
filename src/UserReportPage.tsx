import { useMemo, useState } from 'react';
import { getUserRegistrationReport, type UserRegistrationReport } from './api';
import ReportHeader from './ReportHeader';
import { CountTrend, DatePeriod, EmptyReport, Metrics, SharePanel, TimeBarChart, fillDailyCounts, type Range } from './ReportCharts';
import { formatReportInteger, useReportLocale, type ReportLocale } from './reportLocale';

const USER_COPY = {
  'zh-CN': {
    title: '用户注册报告',
    unavailable: '用户注册统计暂时不可用。',
    metricsLabel: '用户注册核心数据',
    totalUsers: '注册用户',
    lastSevenDays: '近 7 天新增',
    today: '今日新增',
    daily: '逐日注册数量',
    sourceShare: '注册来源分布',
    hourly: '注册时段分布',
    noHourly: '暂无分时统计数据',
    noRegistrations: '暂无注册数据',
    person: ' 人',
    noSources: '暂无来源数据',
    email: '邮箱',
    unknown: '未知',
    noPeriod: '暂无注册区间',
    loading: '正在汇总用户注册数据',
    errorTitle: '暂时无法读取注册统计',
  },
  'zh-HK': {
    title: '用戶註冊報告',
    unavailable: '用戶註冊統計暫時不可用。',
    metricsLabel: '用戶註冊核心數據',
    totalUsers: '註冊用戶',
    lastSevenDays: '近 7 日新增',
    today: '今日新增',
    daily: '每日註冊數量',
    sourceShare: '註冊來源分佈',
    hourly: '註冊時段分佈',
    noHourly: '暫無分時統計數據',
    noRegistrations: '暫無註冊數據',
    person: ' 人',
    noSources: '暫無來源數據',
    email: '電郵',
    unknown: '未知',
    noPeriod: '暫無註冊期間',
    loading: '正在匯總用戶註冊數據',
    errorTitle: '暫時無法讀取註冊統計',
  },
  en: {
    title: 'User Registration Report',
    unavailable: 'User registration statistics are temporarily unavailable.',
    metricsLabel: 'Key user registration metrics',
    totalUsers: 'Registered users',
    lastSevenDays: 'New in last 7 days',
    today: 'New today',
    daily: 'Daily Registrations',
    sourceShare: 'Registration Sources',
    hourly: 'Registrations by Hour',
    noHourly: 'Hourly data is unavailable',
    noRegistrations: 'No registration data',
    person: ' users',
    noSources: 'No source data',
    email: 'Email',
    unknown: 'Unknown',
    noPeriod: 'No registration period available',
    loading: 'Compiling user registration data',
    errorTitle: 'Unable to load registration statistics',
  },
} as const;

export default function UserReportPage() {
  const { locale } = useReportLocale();
  const copy = USER_COPY[locale];
  return <ReportHeader active="users" title={copy.title} loading={copy.loading} errorTitle={copy.errorTitle} unavailable={copy.unavailable}
    load={getUserRegistrationReport} generatedAt={data => data.generatedAt}>
    {data => <UserReportContent report={data} />}
  </ReportHeader>;
}

function UserReportContent({ report }: { report: UserRegistrationReport }) {
  const { locale } = useReportLocale();
  const copy = USER_COPY[locale];
  const [range, setRange] = useState<Range>(90);
  const daily = useMemo(() => fillDailyCounts(report.daily), [report.daily]);
  const colors = ['#d96248', '#1d48bd', '#2f7a58', '#ffc428', '#7b6d8d', '#777777'];
  return <>
    <DatePeriod first={report.firstRegistrationDate} last={report.lastRegistrationDate} empty={copy.noPeriod} />
    <Metrics label={copy.metricsLabel} items={[
      [copy.totalUsers, report.totalUsers],
      [copy.lastSevenDays, daily.slice(-7).reduce((sum, item) => sum + item.count, 0)],
      [copy.today, daily.at(-1)?.count ?? 0],
    ]} />
    <div className="report-registration-grid">
      <CountTrend items={daily} title={copy.daily} unit={copy.person} empty={copy.noRegistrations} range={range} onRangeChange={setRange} />
      <SharePanel centerValue={report.totalUsers} centerLabel={copy.totalUsers} title={copy.sourceShare} total={report.sources.reduce((sum, item) => sum + item.count, 0)} empty={copy.noSources}
        items={report.sources.map((item, i) => ({ key: item.source, label: sourceLabel(item.source, locale), count: item.count, color: colors[i % colors.length] }))}>
        <RegistrationHours rows={report.hourly} from={range === 'all' ? undefined : daily.slice(-range)[0]?.date} />
      </SharePanel>
    </div>
  </>;
}

function RegistrationHours({ rows, from }: { rows: UserRegistrationReport['hourly']; from?: string }) {
  const { locale } = useReportLocale();
  const copy = USER_COPY[locale];
  const counts = Array<number>(24).fill(0);
  for (const { date, hour, count } of rows ?? []) {
    if ((!from || date >= from) && Number.isInteger(hour) && hour >= 0 && hour < 24) counts[hour] += count;
  }
  const peak = Math.max(...counts);
  return <section className="registration-hours" aria-label={copy.hourly}>
    <div className="report-panel-head"><h3>{copy.hourly}</h3><span className="report-note">UTC</span></div>
    {!rows ? <EmptyReport>{copy.noHourly}</EmptyReport> : peak > 0
      ? <TimeBarChart hourly label={copy.hourly} barClassName="report-hour-bar" items={counts.map((count, hour) => ({
        date: String(hour).padStart(2, '0') + ':00',
        count,
        highlight: count === peak,
        description: formatReportInteger(count, locale) + copy.person,
      }))} />
      : <EmptyReport>{copy.noRegistrations}</EmptyReport>}
  </section>;
}

function sourceLabel(source: string, locale: ReportLocale): string {
  const copy = USER_COPY[locale];
  const normalized = source.trim().toLowerCase();
  if (['credential', 'email', 'email-password', 'password'].includes(normalized)) return copy.email;
  if (normalized === 'google') return 'Google';
  if (normalized === 'github') return 'GitHub';
  if (normalized === 'discord') return 'Discord';
  if (!normalized || normalized === 'unknown') return copy.unknown;
  return source;
}
