import { useMemo, useState } from 'react';
import { getTranslationReport, type TranslationReport } from './api';
import ReportHeader from './ReportHeader';
import { BarTrack, chartColors, EmptyReport, Panel, CountTrend, DatePeriod, Metrics, SharePanel, fillDailyCounts, type Range } from './ReportCharts';
import { formatReportInteger, useReportLocale, type ReportLocale } from './reportLocale';

const TRANSLATION_COPY = {
  'zh-CN': {
    title: '翻译数据报告',
    unavailable: '翻译统计暂时不可用。',
    metricsLabel: '翻译核心数据',
    records: '翻译记录',
    sourceTexts: '独立原文',
    lastSevenDays: '近 7 天新增',
    glossary: '术语表命中',
    daily: '新增翻译落库',
    sourceShare: '源语言占比',
    targetShare: '目标语言占比',
    flowShare: '翻译流向占比',
    noDaily: '暂无翻译落库数据',
    recordUnit: ' 条',
    noShare: '暂无语言占比数据',
    noFlows: '暂无翻译流向数据',
    noPeriod: '暂无翻译落库区间',
    loading: '正在汇总翻译落库与语言流向',
    errorTitle: '暂时无法读取翻译统计',
  },
  'zh-HK': {
    title: '翻譯數據報告',
    unavailable: '翻譯統計暫時不可用。',
    metricsLabel: '翻譯核心數據',
    records: '翻譯記錄',
    sourceTexts: '獨立原文',
    lastSevenDays: '近 7 日新增',
    glossary: '術語表命中',
    daily: '新增翻譯入庫',
    sourceShare: '源語言佔比',
    targetShare: '目標語言佔比',
    flowShare: '翻譯流向佔比',
    noDaily: '暫無翻譯入庫數據',
    recordUnit: ' 條',
    noShare: '暫無語言佔比數據',
    noFlows: '暫無翻譯流向數據',
    noPeriod: '暫無翻譯入庫期間',
    loading: '正在匯總翻譯入庫與語言流向',
    errorTitle: '暫時無法讀取翻譯統計',
  },
  en: {
    title: 'Translation Data Report',
    unavailable: 'Translation statistics are temporarily unavailable.',
    metricsLabel: 'Key translation metrics',
    records: 'Translations',
    sourceTexts: 'Unique source texts',
    lastSevenDays: 'New in last 7 days',
    glossary: 'Glossary matches',
    daily: 'New Persisted Translations',
    sourceShare: 'Source Language Share',
    targetShare: 'Target Language Share',
    flowShare: 'Translation Flow Share',
    noDaily: 'No persisted translation data',
    recordUnit: ' records',
    noShare: 'No language share data',
    noFlows: 'No translation flow data',
    noPeriod: 'No translation period available',
    loading: 'Compiling translation persistence and language flows',
    errorTitle: 'Unable to load translation statistics',
  },
} as const;

export default function TranslationReportPage() {
  const { locale } = useReportLocale();
  const copy = TRANSLATION_COPY[locale];
  return <ReportHeader active="translations" title={copy.title} loading={copy.loading} errorTitle={copy.errorTitle} unavailable={copy.unavailable}
    load={getTranslationReport} generatedAt={data => data.generatedAt}>
    {data => <TranslationReportContent report={data} />}
  </ReportHeader>;
}

function TranslationReportContent({ report }: { report: TranslationReport }) {
  const [range, setRange] = useState<Range>(90);
  const { locale } = useReportLocale();
  const copy = TRANSLATION_COPY[locale];
  const daily = useMemo(() => fillDailyCounts(report.daily), [report.daily]);
  const languages = [...new Set([...report.sources, ...report.targets].map(row => row.language))];
  const colors = new Map(languages.map((language, index) => [language, chartColors[index % chartColors.length]]));
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  const languageRows = (rows: TranslationReport['sources']) => rows.map(item => ({
    key: item.language, label: languageLabel(item.language, locale), count: item.count, color: colors.get(item.language)!,
  }));
  return <>
    <DatePeriod first={report.firstTranslationDate} last={report.lastTranslationDate} empty={copy.noPeriod} />
    <Metrics label={copy.metricsLabel} items={[
      [copy.records, report.totalTranslations], [copy.sourceTexts, report.sourceTexts],
      [copy.lastSevenDays, daily.slice(-7).reduce((sum, item) => sum + item.count, 0)], [copy.glossary, report.glossaryTranslations],
    ]} />
    <CountTrend items={daily} title={copy.daily} unit={copy.recordUnit} empty={copy.noDaily} range={range} onRangeChange={setRange} />
    <div className="report-pair">
      <SharePanel title={copy.sourceShare} centerLabel={copy.records} items={languageRows(report.sources)} total={report.totalTranslations} empty={copy.noShare} />
      <SharePanel title={copy.targetShare} centerLabel={copy.records} items={languageRows(report.targets)} total={report.totalTranslations} empty={copy.noShare} />
    </div>
    <Panel title={copy.flowShare} controls={<strong>{formatReportInteger(report.flows.length, locale)}</strong>}>
      {report.totalTranslations > 0 && report.flows.length > 0 ? <ul className="report-flows">
        {report.flows.map(item => {
          const share = item.count / report.totalTranslations;
          return <li key={item.sourceLanguage + ':' + item.targetLanguage}>
            <span>{languageLabel(item.sourceLanguage, locale)} → {languageLabel(item.targetLanguage, locale)}</span>
            <strong>{formatReportInteger(item.count, locale)}</strong><small>{percent.format(share)}</small>
            <BarTrack percent={share * 100} />
          </li>;
        })}
      </ul> : <EmptyReport>{copy.noFlows}</EmptyReport>}
    </Panel>
  </>;
}

function languageLabel(language: string, locale: ReportLocale): string {
  const normalized = language.trim().toLowerCase();
  const labels: Record<ReportLocale, Record<string, string>> = {
    'zh-CN': { 'zh-cn': '简体中文', 'zh-tw': '繁体中文', 'zh-hk': '繁体中文（香港）', en: '英语', 'en-us': '英语', ja: '日语', 'ja-jp': '日语', ko: '韩语', 'ko-kr': '韩语', ru: '俄语', 'ru-ru': '俄语', es: '西班牙语', de: '德语', fr: '法语', it: '意大利语', pt: '葡萄牙语', id: '印度尼西亚语', th: '泰语', vi: '越南语', unknown: '未知' },
    'zh-HK': { 'zh-cn': '簡體中文', 'zh-tw': '繁體中文', 'zh-hk': '繁體中文（香港）', en: '英語', 'en-us': '英語', ja: '日語', 'ja-jp': '日語', ko: '韓語', 'ko-kr': '韓語', ru: '俄語', 'ru-ru': '俄語', es: '西班牙語', de: '德語', fr: '法語', it: '意大利語', pt: '葡萄牙語', id: '印尼語', th: '泰語', vi: '越南語', unknown: '未知' },
    en: { 'zh-cn': 'Simplified Chinese', 'zh-tw': 'Traditional Chinese', 'zh-hk': 'Traditional Chinese (Hong Kong)', en: 'English', 'en-us': 'English', ja: 'Japanese', 'ja-jp': 'Japanese', ko: 'Korean', 'ko-kr': 'Korean', ru: 'Russian', 'ru-ru': 'Russian', es: 'Spanish', de: 'German', fr: 'French', it: 'Italian', pt: 'Portuguese', id: 'Indonesian', th: 'Thai', vi: 'Vietnamese', unknown: 'Unknown' },
  };
  const name = labels[locale][normalized] ?? language;
  return name === language ? name : `${name} · ${language}`;
}
