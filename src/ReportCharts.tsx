import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatReportDate, formatReportInteger, useReportLocale } from './reportLocale';

const COPY = {
  'zh-CN': { range: '日期范围', days: ' 天', all: '全部', empty: '暂无数据', total: '范围合计', peak: '单日峰值', week: '周一至周六', sunday: '周日' },
  'zh-HK': { range: '日期範圍', days: ' 日', all: '全部', empty: '暫無數據', total: '範圍合計', peak: '單日高峰', week: '週一至週六', sunday: '週日' },
  en: { range: 'Date range', days: ' days', all: 'All', empty: 'No data available', total: 'Range total', peak: 'Daily peak', week: 'Mon–Sat', sunday: 'Sunday' },
};

export function EmptyReport({ children }: { children?: ReactNode }) {
  const { locale } = useReportLocale();
  return <p className="report-empty">{children ?? COPY[locale].empty}</p>;
}

export function Metrics({ items, label }: { items: [string, string | number][]; label: string }) {
  const { locale } = useReportLocale();
  return <dl className="report-metrics" aria-label={label}>
    {items.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{typeof value === 'number' ? formatReportInteger(value, locale) : value}</dd></div>)}
  </dl>;
}

export function Panel({ title, controls, children, id }: { title: string; controls?: ReactNode; children: ReactNode; id?: string }) {
  return <section className="report-panel" id={id}>
    <div className="report-panel-head"><h2>{title}</h2>{controls}</div>
    {children}
  </section>;
}

export function BarTrack({ percent }: { percent: number }) {
  return <span className="report-track" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(percent, 100))}%` }} /></span>;
}

type ShareRow = { key: string; label: string; count: number; color: string };

export const chartColors = [
  '#1d48bd', '#d96248', '#2f7a58', '#ffc428', '#7b6d8d', '#287b8e', '#9d3d55',
  '#777777', '#47763c', '#b16e2f', '#455c91', '#866a35', '#5f4776', '#3f7770',
];

export function SharePanel({ title, items, total, centerValue = total, centerLabel, empty, children }: {
  title: string; items: ShareRow[]; total: number; centerValue?: number; centerLabel: string; empty: string; children?: ReactNode;
}) {
  const { locale } = useReportLocale();
  if (!total || !items.length) return <Panel title={title}><EmptyReport>{empty}</EmptyReport>{children}</Panel>;

  let end = 0;
  const stops = items.map(item => {
    const start = end;
    end += item.count / total * 100;
    return `${item.color} ${start}% ${end}%`;
  });
  // Keep a neutral remainder when a report includes only part of its total.
  stops.push(`var(--line) ${Math.min(end, 100)}% 100%`);
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  return <Panel title={title}>
    <div className="report-distribution">
      <div className="report-donut" style={{ backgroundImage: `conic-gradient(${stops.join(', ')})` }}>
        <div><strong>{formatReportInteger(centerValue, locale)}</strong><span>{centerLabel}</span></div>
      </div>
      <ul className="report-distribution-legend">
        {items.map(item => <li key={item.key}>
          <i aria-hidden="true" style={{ backgroundColor: item.color }} />
          <span>{item.label}</span>
          <strong>{formatReportInteger(item.count, locale)}</strong>
          <small>{percent.format(item.count / total)}</small>
        </li>)}
      </ul>
    </div>
    {children}
  </Panel>;
}

type DailyCount = { date: string; count: number };

export function fillDailyCounts(rows: DailyCount[]): DailyCount[] {
  if (!rows.length) return [];
  const counts = new Map(rows.map(row => [row.date, row.count]));
  const start = new Date(rows[0].date + 'T00:00:00Z');
  const end = Math.max(Date.parse(rows[rows.length - 1].date + 'T00:00:00Z'), Date.now());
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end)) return rows;
  const result = [];
  for (const date = new Date(start); date.getTime() <= end; date.setUTCDate(date.getUTCDate() + 1)) {
    const key = date.toISOString().slice(0, 10);
    result.push({ date: key, count: counts.get(key) ?? 0 });
  }
  return result;
}

export function DatePeriod({ first, last, empty }: { first: string | null; last: string | null; empty: string }) {
  const { locale } = useReportLocale();
  const options = { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' } as const;
  return <p className="report-period">{first && last
    ? `${formatReportDate(first, locale, options)} – ${formatReportDate(last, locale, options)}` : empty}</p>;
}

export type Range = 7 | 30 | 90 | 'all';
const standardRanges: Range[] = [30, 90, 'all'];

export function RangeControl({ range, onChange, options = standardRanges }: { range: Range; onChange: (value: Range) => void; options?: Range[] }) {
  const { locale } = useReportLocale();
  const copy = COPY[locale];
  return <div className="report-segmented" role="group" aria-label={copy.range}>
    {options.map(value => <button type="button" key={value} aria-pressed={range === value} onClick={() => onChange(value)}>
      {value === 'all' ? copy.all : value + copy.days}
    </button>)}
  </div>;
}

type ChartBucket = { date: string; count: number; secondary?: number; highlight?: boolean; description: string };

export function TimeBarChart({ items, label, empty, barClassName = '', legend, hourly = false }: {
  items: ChartBucket[]; label: string; empty?: string; barClassName?: string; legend?: { label: string; color: string }[]; hourly?: boolean;
}) {
  const { locale } = useReportLocale();
  const scroll = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState('');
  const active = items.find(item => item.date === selected) ?? (hourly ? items.find(item => item.highlight) : undefined) ?? items.at(-1);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollLeft = scroll.current.scrollWidth;
  }, [items.length]);
  if (!active) return <EmptyReport>{empty}</EmptyReport>;
  const maximum = Math.max(1, ...items.map(item => item.count + (item.secondary ?? 0)));
  const labelTime = (value: string) => hourly ? value : formatReportDate(value, locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return <div className="report-chart" role="group" aria-label={label}>
    {legend && <div className="report-legend">{legend.map(({ label, color }) => <span key={label}><i style={{ background: color }} />{label}</span>)}</div>}
    <div className="report-chart-readout"><time dateTime={active.date}>{labelTime(active.date)}</time><span>{active.description}</span></div>
    <div className="report-chart-grid">
      <div className="report-y-axis" aria-hidden="true"><span>{formatReportInteger(maximum, locale)}</span><span>{(maximum / 2).toLocaleString(locale)}</span><span>0</span></div>
      <div className="report-chart-scroll" ref={scroll}>
        <div className="report-chart-inner" style={{ minWidth: items.length * 5 }}>
          <div className="report-chart-bars">
            {items.map((item, index) => (
              <button className={`report-chart-day ${barClassName}`} type="button" key={item.date}
                aria-label={`${item.date} · ${item.description}`} title={`${item.date} · ${item.description}`}
                data-highlight={item.highlight || undefined} tabIndex={item === active ? 0 : -1} data-selected={item === active}
                onClick={() => setSelected(item.date)} onFocus={() => setSelected(item.date)} onPointerEnter={() => setSelected(item.date)}
                onKeyDown={event => {
                  const destinations: Record<string, number> = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: items.length - 1 };
                  if (!(event.key in destinations)) return;
                  event.preventDefault();
                  const position = Math.max(0, Math.min(items.length - 1, destinations[event.key]));
                  (event.currentTarget.parentElement?.children[position] as HTMLButtonElement)?.focus();
                }}>
                <i style={{ height: `${item.count / maximum * 100}%` }} />
                {item.secondary !== undefined && <i className="report-bar-secondary" style={{ height: `${item.secondary / maximum * 100}%` }} />}
              </button>
            ))}
          </div>
          <div className="report-x-axis" aria-hidden="true">{hourly
            ? [0, 6, 12, 18, 23].map(hour => <span key={hour}>{items[hour].date}</span>)
            : <>
              <span>{labelTime(items[0].date)}</span>
              {items.length > 2 && <span>{labelTime(items[Math.floor((items.length - 1) / 2)].date)}</span>}
              {items.length > 1 && <span>{labelTime(items[items.length - 1].date)}</span>}
            </>}
          </div>
        </div>
      </div>
    </div>
  </div>;
}

export function CountTrend({ items, title, unit, empty, range, onRangeChange }: {
  items: DailyCount[]; title: string; unit: string; empty: string; range: Range; onRangeChange: (range: Range) => void;
}) {
  const { locale } = useReportLocale();
  const copy = COPY[locale];
  const visible = range === 'all' ? items : items.slice(-range);
  return <Panel title={title} controls={<RangeControl range={range} onChange={onRangeChange} />}>
    {visible.length > 0 && <div className="report-summary">
      <span>{copy.total} <b>{formatReportInteger(visible.reduce((sum, item) => sum + item.count, 0), locale)}</b></span>
      <span>{copy.peak} <b>{formatReportInteger(Math.max(...visible.map(item => item.count)), locale)}</b></span>
    </div>}
    <TimeBarChart
      label={title}
      empty={empty}
      legend={[{ label: copy.week, color: 'var(--series)' }, { label: copy.sunday, color: 'var(--highlight)' }]}
      items={visible.map(item => ({
        ...item,
        highlight: new Date(item.date + 'T00:00:00Z').getUTCDay() === 0,
        description: formatReportInteger(item.count, locale) + unit,
      }))}
    />
  </Panel>;
}
