import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MODERATION_DATE_FETCH_LIMIT,
  type ImageCoverageMetric,
  type ImageCoverageReport,
  type PendingSubmission,
  type UgcLikeReport,
  getImageCoverage,
  getPublicImageUrl,
  getUgcLikeReport,
  listPendingSubmissions,
} from './api';
import ReportHeader from './ReportHeader';
import { reportCategoryAsset } from './reportAssets';
import { BarTrack, TimeBarChart, DatePeriod, EmptyReport, Metrics, Panel, RangeControl, type Range } from './ReportCharts';
import { formatReportInteger, useReportLocale, type ReportLocale } from './reportLocale';

type CoverageRow = { key: string; name: string; metric: ImageCoverageMetric };
type CategoryCoverage = Omit<CoverageRow, 'name'> & { types: CoverageRow[] };

type ReportModel = {
  report: ImageCoverageReport;
  categories: CategoryCoverage[];
  dailyUploads: Array<{ date: string; count: number; rejectedCount: number }>;
  ugcLikes: UgcLikeReport;
  contributors: ContributorStats[];
};

type ContributorStats = {
  userId: string;
  publicUid: string | null;
  nickname: string | null;
  karma: number | null;
  imageCount: number;
  commentCount: number;
  totalCount: number;
  likeCount: number;
};

type ContributorSort = 'contributions' | 'likes' | 'karma';
const TYPE_NAMES: Record<ReportLocale, Record<string, string>> = {
  'zh-CN': { aurylene: '醚质', crate_i: '初级储藏箱', crate_ii: '中级储藏箱', crate_iii: '高级储藏箱', cratesurprise: '惊喜储藏箱', cratelocked: '上锁储藏箱', gather: '采集点', archives: '档案', crates: '储藏箱', wooden_box: '木箱', guiding_butterflies: '引路蝴蝶', pressure_plate: '压力板', aero_salvage: '浮空回收' },
  'zh-HK': { aurylene: '醚質', crate_i: '初級儲藏箱', crate_ii: '中級儲藏箱', crate_iii: '高級儲藏箱', cratesurprise: '驚喜儲藏箱', cratelocked: '上鎖儲藏箱', gather: '採集點', archives: '檔案', crates: '儲藏箱', wooden_box: '木箱', guiding_butterflies: '引路蝴蝶', pressure_plate: '壓力板', aero_salvage: '浮空回收' },
  en: { aurylene: 'Aurylene', crate_i: 'Basic Storage Crate', crate_ii: 'Intermediate Storage Crate', crate_iii: 'Advanced Storage Crate', cratesurprise: 'Surprise Storage Crate', cratelocked: 'Locked Storage Crate', gather: 'Gathering Point', archives: 'Archive', crates: 'Storage Crates', wooden_box: 'Wooden Box', guiding_butterflies: 'Guiding Butterflies', pressure_plate: 'Pressure Plate', aero_salvage: 'Aerial Salvage' },
};

const ATLOS_COPY = {
  'zh-CN': {
    title: '地图集影像计划',
    unavailable: '生产统计暂时不可用。',
    imageUnit: ' 张',
    totalCollection: '总收集率',
    regionCoverage: '区域覆盖率',
    imageTotal: '公开图片',
    missingPoints: '缺图点位',
    typeCoverage: '点位类型覆盖',
    pointTotal: '点位总量',
    imagePointTotal: '图片/点位量',
    dailyUploads: '每日上传数量',
    showRejected: '显示审核拒绝',
    selectedStats: '所选范围上传统计',
    total: '合计',
    average: '日均',
    peak: '峰值',
    reactionTitle: 'UGC 点赞情况',
    noReactionPeriod: '暂无互动区间',
    reactionMetrics: 'UGC 点赞核心数据',
    validLikes: '当前有效点赞',
    likedUgc: '获赞 UGC',
    users: '参与用户',
    commentDislikes: '评论点踩',
    dailyLikes: '每日有效点赞',
    daysTotal: '90 天合计',
    likeChart: '最近九十天图片与评论有效点赞数量',
    images: '图片',
    comments: '评论',
    imageLikes: '图片点赞',
    commentLikes: '评论点赞',
    reactionMix: '反馈构成',
    mostLiked: '最受欢迎图片',
    viewMostLiked: '在地图中查看最受欢迎图片',
    likes: '点赞',
    viewPoint: '查看地图点位',
    noLikedImage: '暂无公开图片点赞数据',
    contributorsTitle: '最活跃贡献者',
    contributorSummary: '贡献者统计概览',
    contributors: '贡献者',
    ugcSubmissions: 'UGC 提交',
    perContributor: '人均贡献',
    topContributors: '最活跃的十名贡献者',
    receivedLikes: '获赞',
    contributions: '贡献量',
    viewAll: '查看全部',
    contributorUnit: ' 名贡献者',
    fullStats: '完整贡献者统计',
    closeStats: '关闭完整贡献者统计',
    rank: '排名',
    username: '用户名',
    sortLabel: '贡献者排序方式',
    byLikes: '按图片与评论收到的点赞总量排序',
    byKarma: '按当前 Karma 分数排序',
    byContributions: '按图片与评论提交总量排序',
    noUsername: '未设置用户名',
    unassigned: '未分配',
    loading: '正在汇总生产环境影像数据',
    errorTitle: '暂时无法读取影像统计',
    separator: '，',
  },
  'zh-HK': {
    title: '地圖集影像計劃',
    unavailable: '生產統計暫時不可用。',
    imageUnit: ' 張',
    totalCollection: '總收集率',
    regionCoverage: '區域覆蓋率',
    imageTotal: '公開圖片',
    missingPoints: '缺圖點位',
    typeCoverage: '點位類型覆蓋',
    pointTotal: '點位總量',
    imagePointTotal: '圖片/點位量',
    dailyUploads: '每日上傳數量',
    showRejected: '顯示審核拒絕',
    selectedStats: '所選範圍上傳統計',
    total: '合計',
    average: '日均',
    peak: '高峰',
    reactionTitle: 'UGC 點讚情況',
    noReactionPeriod: '暫無互動期間',
    reactionMetrics: 'UGC 點讚核心數據',
    validLikes: '目前有效點讚',
    likedUgc: '獲讚 UGC',
    users: '參與用戶',
    commentDislikes: '評論負評',
    dailyLikes: '每日有效點讚',
    daysTotal: '90 日合計',
    likeChart: '最近九十日圖片與評論有效點讚數量',
    images: '圖片',
    comments: '評論',
    imageLikes: '圖片點讚',
    commentLikes: '評論點讚',
    reactionMix: '反饋構成',
    mostLiked: '最受歡迎圖片',
    viewMostLiked: '在地圖中查看最受歡迎圖片',
    likes: '點讚',
    viewPoint: '查看地圖點位',
    noLikedImage: '暫無公開圖片點讚數據',
    contributorsTitle: '最活躍貢獻者',
    contributorSummary: '貢獻者統計概覽',
    contributors: '貢獻者',
    ugcSubmissions: 'UGC 提交',
    perContributor: '人均貢獻',
    topContributors: '最活躍的十名貢獻者',
    receivedLikes: '獲讚',
    contributions: '貢獻量',
    viewAll: '查看全部',
    contributorUnit: ' 名貢獻者',
    fullStats: '完整貢獻者統計',
    closeStats: '關閉完整貢獻者統計',
    rank: '排名',
    username: '用戶名',
    sortLabel: '貢獻者排序方式',
    byLikes: '按圖片與評論收到的點讚總量排序',
    byKarma: '按目前 Karma 分數排序',
    byContributions: '按圖片與評論提交總量排序',
    noUsername: '未設定用戶名',
    unassigned: '未分配',
    loading: '正在匯總生產環境影像數據',
    errorTitle: '暫時無法讀取影像統計',
    separator: '，',
  },
  en: {
    title: 'Atlas Image Program',
    unavailable: 'Production statistics are temporarily unavailable.',
    imageUnit: ' images',
    totalCollection: 'Overall coverage',
    regionCoverage: 'Regional Coverage',
    imageTotal: 'Public images',
    missingPoints: 'Missing',
    typeCoverage: 'Coverage by Point Type',
    pointTotal: 'Points',
    imagePointTotal: 'Images / Points',
    dailyUploads: 'Daily Uploads',
    showRejected: 'Show rejected',
    selectedStats: 'Upload statistics for selected range',
    total: 'Total',
    average: 'Daily avg.',
    peak: 'Peak',
    reactionTitle: 'UGC Reactions',
    noReactionPeriod: 'No reaction period available',
    reactionMetrics: 'Key UGC reaction metrics',
    validLikes: 'Current valid likes',
    likedUgc: 'Liked UGC',
    users: 'Participating users',
    commentDislikes: 'Comment dislikes',
    dailyLikes: 'Daily Valid Likes',
    daysTotal: '90-day total',
    likeChart: 'Valid image and comment likes over the last 90 days',
    images: 'Images',
    comments: 'Comments',
    imageLikes: 'Image likes',
    commentLikes: 'Comment likes',
    reactionMix: 'Reaction Mix',
    mostLiked: 'Most Liked Image',
    viewMostLiked: 'View the most liked image on the map',
    likes: 'Likes',
    viewPoint: 'View Map Point',
    noLikedImage: 'No public image like data',
    contributorsTitle: 'Most Active Contributors',
    contributorSummary: 'Contributor statistics overview',
    contributors: 'Contributors',
    ugcSubmissions: 'UGC submissions',
    perContributor: 'Avg. per contributor',
    topContributors: 'Ten most active contributors',
    receivedLikes: 'Likes',
    contributions: 'Contributions',
    viewAll: 'View all',
    contributorUnit: ' contributors',
    fullStats: 'Full Contributor Statistics',
    closeStats: 'Close full contributor statistics',
    rank: 'Rank',
    username: 'Username',
    sortLabel: 'Contributor sort order',
    byLikes: 'Sorted by total likes received on images and comments',
    byKarma: 'Sorted by current Karma score',
    byContributions: 'Sorted by total image and comment submissions',
    noUsername: 'Username not set',
    unassigned: 'Unassigned',
    loading: 'Compiling production image data',
    errorTitle: 'Unable to load image statistics',
    separator: ', ',
  },
} as const;

const DETAIL_COPY = {
  'zh-CN': { coverage: '覆盖情况', uploads: '上传', reactions: '互动', people: '贡献者', sections: '报表章节', type: '类型', coverageRate: '覆盖率', covered: '已覆盖', weekdays: '周一至周四', longWeekend: '周五至周日', public: '公开', rejected: '已拒绝', noContributors: '暂无贡献者', noUploads: '此期间没有上传' },
  'zh-HK': { coverage: '覆蓋情況', uploads: '上傳', reactions: '互動', people: '貢獻者', sections: '報表章節', type: '類型', coverageRate: '覆蓋率', covered: '已覆蓋', weekdays: '週一至週四', longWeekend: '週五至週日', public: '公開', rejected: '已拒絕', noContributors: '暫無貢獻者', noUploads: '此期間沒有上傳' },
  en: { coverage: 'Coverage', uploads: 'Uploads', reactions: 'Reactions', people: 'Contributors', sections: 'Report sections', type: 'Type', coverageRate: 'Coverage', covered: 'Covered', weekdays: 'Mon–Thu', longWeekend: 'Fri–Sun', public: 'public', rejected: 'rejected', noContributors: 'No contributors yet', noUploads: 'No uploads in this period' },
};

async function loadImages() {
  const [report, submissions, ugcLikes] = await Promise.all([getImageCoverage(), loadReportSubmissions(), getUgcLikeReport()]);
  // A rejected revision and a visible public snapshot are independent server facts.
  return buildReportModel(report, submissions, ugcLikes);
}

export default function AtlosReportPage() {
  const { locale } = useReportLocale();
  const copy = ATLOS_COPY[locale];
  return <ReportHeader active="images" title={copy.title} loading={copy.loading} errorTitle={copy.errorTitle} unavailable={copy.unavailable}
    load={loadImages} generatedAt={model => model.report.generatedAt}>
    {model => <ImageReport model={model} />}
  </ReportHeader>;
}

function ImageReport({ model }: { model: ReportModel }) {
  const { locale } = useReportLocale();
  const copy = ATLOS_COPY[locale];
  const labels = DETAIL_COPY[locale];
  const total = model.report.total;
  const regions = [...model.report.regions].sort((a, b) => regionOrder(a) - regionOrder(b)).map(region => ({
    key: region.key, label: displayRegionName(region.key, region.name, locale), metric: region,
  }));
  return <>
    <nav className="report-sections" aria-label={labels.sections}>
      <a href="#coverage">{labels.coverage}</a><a href="#uploads">{labels.uploads}</a><a href="#reactions">{labels.reactions}</a><a href="#contributors">{labels.people}</a>
    </nav>
    <div className="report-pair report-overview" id="coverage">
      <Panel title={copy.regionCoverage}>
        <CoverageRows rows={[...regions, { key: 'all', label: copy.totalCollection, metric: total }]} />
      </Panel>
      <Panel title={copy.imagePointTotal}>
        <QuantityRows rows={[[copy.imageTotal, total.imageCount], [copy.pointTotal, total.totalPoints]]} />
        <p className="report-ratio"><strong>{formatReportInteger(total.missingPoints, locale)}</strong>{copy.missingPoints}</p>
      </Panel>
    </div>
    <UploadTrend items={model.dailyUploads} />
    <TypeCoverage categories={model.categories} />
    <Reactions report={model.ugcLikes} />
    <Contributors contributors={model.contributors} />
  </>;
}

function regionOrder(region: ImageCoverageReport['regions'][number]): number {
  const identity = `${region.key} ${region.name}`.toLowerCase();
  if (region.key.toUpperCase() === 'WL' || identity.includes('武陵') || identity.includes('wuling')) return 0;
  if (region.key.toUpperCase() === 'VL' || identity.includes('谷地') || identity.includes('valley')) return 1;
  return 2;
}

function CoverageRows({ rows }: { rows: { key: string; label: string; metric: ImageCoverageMetric }[] }) {
  const { locale } = useReportLocale();
  const copy = DETAIL_COPY[locale];
  if (!rows.some(row => row.metric.totalPoints)) return <EmptyReport />;
  return <ul className="report-coverage-bars">{rows.map(({ key, label, metric }) => (
    <li key={key} data-region={key.toLowerCase()}>
      <div className="report-coverage-name">{label}</div>
      <strong>{metric.coverageRate.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 })}</strong>
      <BarTrack percent={metric.coverageRate * 100} />
      <small>{copy.covered} {formatReportInteger(metric.coveredPoints, locale)} / {formatReportInteger(metric.totalPoints, locale)}</small>
    </li>
  ))}</ul>;
}

function QuantityRows({ rows }: { rows: [string, number][] }) {
  const { locale } = useReportLocale();
  const maximum = Math.max(...rows.map(([, value]) => value), 1);
  return <ul className="report-quantities">{rows.map(([label, value]) => (
    <li key={label}>
      <span>{label}</span>
      <BarTrack percent={value / maximum * 100} />
      <strong>{formatReportInteger(value, locale)}</strong>
    </li>
  ))}</ul>;
}

function TypeCoverage({ categories }: { categories: CategoryCoverage[] }) {
  const { locale } = useReportLocale();
  const copy = ATLOS_COPY[locale];
  const labels = DETAIL_COPY[locale];
  const integer = (number: number) => formatReportInteger(number, locale);
  const percent = (rate: number) => rate.toLocaleString(locale, { style: 'percent', maximumFractionDigits: 1 });
  const cells = (metric: ImageCoverageMetric) => <>
    <td>{integer(metric.imageCount)}</td>
    <td>{integer(metric.coveredPoints)} / {integer(metric.totalPoints)}</td>
    <td data-missing={metric.missingPoints > 0}>{integer(metric.missingPoints)}</td>
    <td><div className="report-table-bar"><BarTrack percent={metric.coverageRate * 100} /><strong>{percent(metric.coverageRate)}</strong></div></td>
  </>;
  return <Panel title={copy.typeCoverage}>{categories.length ? <div className="report-table-scroll">
    <table className="report-table report-type-table">
      <thead><tr><th scope="col">{labels.type}</th><th scope="col">{copy.imageTotal}</th><th scope="col">{labels.covered} / {copy.pointTotal}</th><th scope="col">{copy.missingPoints}</th><th scope="col">{labels.coverageRate}</th></tr></thead>
      {categories.map(category => <tbody key={category.key}>
        <tr className="report-category-total" data-category={category.key}>
          <th scope="row"><img src={reportCategoryAsset(category.key)} alt="" loading="lazy" />{displayCategoryName(category.key, locale)}</th>
          {cells(category.metric)}
        </tr>
        {category.types.filter(type => category.types.length > 1 || type.key !== category.key).map(({ key, name, metric }) => <tr key={key} data-type={key}>
          <th scope="row">{displayTypeName(key, name, locale)}</th>{cells(metric)}
        </tr>)}
      </tbody>)}
    </table>
  </div> : <EmptyReport />}</Panel>;
}

function UploadTrend({ items }: { items: ReportModel['dailyUploads'] }) {
  const { locale } = useReportLocale();
  const copy = ATLOS_COPY[locale];
  const labels = DETAIL_COPY[locale];
  const [range, setRange] = useState<Range>(90);
  const [showRejected, setShowRejected] = useState(false);
  const visible = range === 'all' ? items : items.slice(-range);
  const totals = visible.map(item => item.count + (showRejected ? item.rejectedCount : 0));
  const total = totals.reduce((sum, value) => sum + value, 0);
  return <Panel title={copy.dailyUploads} id="uploads" controls={<RangeControl range={range} onChange={setRange} options={[7, 30, 90, 'all']} />}>
    <div className="report-trend-tools">
      <div className="report-summary" aria-label={copy.selectedStats}>
        <span>{copy.total} <b>{formatReportInteger(total, locale)}</b></span>
        <span>{copy.average} <b>{(total / (visible.length || 1)).toLocaleString(locale, { maximumFractionDigits: 1 })}</b></span>
        <span>{copy.peak} <b>{formatReportInteger(Math.max(0, ...totals), locale)}</b></span>
      </div>
      <label className="report-checkbox"><input type="checkbox" checked={showRejected} onChange={event => setShowRejected(event.target.checked)} />{copy.showRejected}</label>
    </div>
    {total === 0 ? <EmptyReport>{labels.noUploads}</EmptyReport> : <TimeBarChart label={copy.dailyUploads}
      legend={[
        { label: labels.weekdays, color: 'var(--chart-ink)' },
        { label: labels.longWeekend, color: 'var(--chart-orange)' },
        ...(showRejected ? [{ label: labels.rejected, color: 'var(--chart-red)' }] : []),
      ]} barClassName="report-daily-bar" items={visible.map(item => ({
      date: item.date, count: item.count,
      highlight: [0, 5, 6].includes(new Date(item.date + 'T00:00:00Z').getUTCDay()), secondary: showRejected ? item.rejectedCount : undefined,
      description: `${labels.public} ${formatReportInteger(item.count, locale)}${copy.imageUnit}${copy.separator}${labels.rejected} ${formatReportInteger(item.rejectedCount, locale)}${copy.imageUnit}`,
    }))} />}
  </Panel>;
}

function Reactions({ report }: { report: UgcLikeReport }) {
  const { locale } = useReportLocale();
  const copy = ATLOS_COPY[locale];
  const days = useMemo(() => fillDailyUgcLikes(report.daily), [report.daily]);
  const top = report.topImage;
  return <section className="report-group" id="reactions">
    <h2>{copy.reactionTitle}</h2><DatePeriod first={report.firstReactionDate} last={report.lastReactionDate} empty={copy.noReactionPeriod} />
    <Metrics label={copy.reactionMetrics} items={[
      [copy.validLikes, report.totalLikes ?? 0], [copy.likedUgc, report.likedSubmissions ?? 0], [copy.users, report.uniqueReactors ?? 0], [copy.commentDislikes, report.commentDislikes ?? 0],
    ]} />
    <Panel title={copy.dailyLikes} controls={<span className="report-note">{copy.daysTotal} · {formatReportInteger(days.reduce((sum, day) => sum + day.imageLikes + day.commentLikes, 0), locale)}</span>}>
      {report.daily.length === 0 ? <EmptyReport /> : <TimeBarChart label={copy.likeChart} legend={[{ label: copy.imageLikes, color: 'var(--chart-orange)' }, { label: copy.commentLikes, color: 'var(--chart-gold)' }]} items={days.map(day => ({
        date: day.date, count: day.imageLikes, secondary: day.commentLikes,
        description: `${copy.imageLikes} ${formatReportInteger(day.imageLikes, locale)}${copy.separator}${copy.commentLikes} ${formatReportInteger(day.commentLikes, locale)}`,
      }))} />}
    </Panel>
    <div className="report-pair">
      <Panel title={copy.reactionMix}><QuantityRows rows={[[copy.imageLikes, report.imageLikes ?? 0], [copy.commentLikes, report.commentLikes ?? 0], [copy.commentDislikes, report.commentDislikes ?? 0]]} /></Panel>
      <Panel title={copy.mostLiked}>{top ? <a className="report-top-image" href={top.pointUrl} target="_blank" rel="noreferrer" aria-label={copy.viewMostLiked}>
        <img src={getPublicImageUrl(top.filePath)} alt={displayPoiType(top.poiType, locale)} loading="lazy" />
        <span><strong>{displayPoiType(top.poiType, locale)}</strong><small>{top.markerId}</small><small>{formatReportInteger(top.likeCount, locale)} {copy.likes}</small><b>{copy.viewPoint} ↗</b></span>
      </a> : <EmptyReport>{copy.noLikedImage}</EmptyReport>}</Panel>
    </div>
  </section>;
}

function Contributors({ contributors }: { contributors: ContributorStats[] }) {
  const { locale } = useReportLocale();
  const copy = ATLOS_COPY[locale];
  const [sort, setSort] = useState<ContributorSort>('contributions');
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const sorted = useMemo(() => sortContributorStats(contributors, sort), [contributors, sort]);
  const total = contributors.reduce((sum, row) => sum + row.totalCount, 0);
  useEffect(() => {
    if (!expanded || !dialog.current) return;
    const element = dialog.current;
    element.showModal();
    document.documentElement.classList.add('report-dialog-open');
    return () => {
      element.close();
      document.documentElement.classList.remove('report-dialog-open');
    };
  }, [expanded]);
  const sortControl = <div className="report-segmented" role="group" aria-label={copy.sortLabel}>
    {(['contributions', 'likes', 'karma'] as const).map(key => <button type="button" key={key} aria-pressed={sort === key} onClick={() => setSort(key)}>
      {key === 'karma' ? 'Karma' : key === 'likes' ? copy.receivedLikes : copy.contributions}
    </button>)}
  </div>;
  return <section id="contributors" className="report-group">
    <h2>{copy.contributorsTitle}</h2>
    <Metrics label={copy.contributorSummary} items={[[copy.contributors, contributors.length], [copy.ugcSubmissions, total],
      [copy.perContributor, (total / (contributors.length || 1)).toLocaleString(locale, { maximumFractionDigits: 1 })]]} />
    <Panel title={copy.topContributors} controls={sortControl}>
      <p className="report-note">{contributorSortDescription(sort, locale)}</p>
      {contributors.length ? <>
        <ContributorTable rows={sorted.slice(0, 10)} onExpand={() => setExpanded(true)} />
        <button className="report-expand" type="button" onClick={() => setExpanded(true)}>{copy.viewAll} {formatReportInteger(contributors.length, locale)}{copy.contributorUnit}</button>
      </> : <EmptyReport>{DETAIL_COPY[locale].noContributors}</EmptyReport>}
    </Panel>
    {expanded && <dialog className="report-dialog" ref={dialog} aria-labelledby="contributor-dialog-title"
      onCancel={() => setExpanded(false)} onClick={event => { if (event.target === dialog.current) setExpanded(false); }}>
      <div className="report-dialog-inner">
        <div className="report-panel-head"><h2 id="contributor-dialog-title">{copy.fullStats}</h2>
          <button type="button" autoFocus aria-label={copy.closeStats} onClick={() => setExpanded(false)}>×</button></div>
        {sortControl}<ContributorTable rows={sorted} />
      </div>
    </dialog>}
  </section>;
}

function ContributorTable({ rows, onExpand }: { rows: ContributorStats[]; onExpand?: () => void }) {
  const { locale } = useReportLocale();
  const copy = ATLOS_COPY[locale];
  const maximum = rows.reduce((highest, row) => Math.max(highest, row.totalCount), 1);
  return <div className="report-table-scroll"><table className="report-table report-contributor-table">
    <thead><tr><th>{copy.rank}</th><th>{copy.username}</th><th>OEM ID</th><th>Karma</th><th>{copy.images}</th><th>{copy.comments}</th><th>{copy.receivedLikes}</th><th>{copy.contributions}</th></tr></thead>
    <tbody>{rows.map((row, index) => <tr key={row.userId} onClick={onExpand}>
      <td>{index + 1}</td><th scope="row">{onExpand ? <button type="button" className="report-table-action" onClick={event => { event.stopPropagation(); onExpand(); }}>{contributorUsername(row, locale)}</button> : contributorUsername(row, locale)}</th>
      <td>{contributorOemId(row, locale)}</td><td>{row.karma === null ? '—' : formatReportInteger(row.karma, locale)}</td>
      <td>{formatReportInteger(row.imageCount, locale)}</td><td>{formatReportInteger(row.commentCount, locale)}</td>
      <td>{formatReportInteger(row.likeCount, locale)}</td><td><div className="report-table-bar">
        <BarTrack percent={row.totalCount / maximum * 100} /><strong>{formatReportInteger(row.totalCount, locale)}</strong>
      </div></td>
    </tr>)}</tbody>
  </table></div>;
}

function contributorSortDescription(sort: ContributorSort, locale: ReportLocale): string {
  if (sort === 'likes') return ATLOS_COPY[locale].byLikes;
  if (sort === 'karma') return ATLOS_COPY[locale].byKarma;
  return ATLOS_COPY[locale].byContributions;
}

function sortContributorStats(
  contributors: ContributorStats[],
  sort: ContributorSort,
): ContributorStats[] {
  return [...contributors].sort((left, right) => {
    const contributionDifference = right.totalCount - left.totalCount;
    const likeDifference = right.likeCount - left.likeCount;
    const karmaDifference = compareNullableNumbersDescending(left.karma, right.karma);

    const metricDifference = sort === 'likes'
      ? likeDifference || contributionDifference || karmaDifference
      : sort === 'karma'
        ? karmaDifference || contributionDifference || likeDifference
        : contributionDifference || likeDifference || karmaDifference;

    return metricDifference
      || contributorUsername(left).localeCompare(contributorUsername(right), 'zh-CN')
      || left.userId.localeCompare(right.userId);
  });
}

function compareNullableNumbersDescending(left: number | null, right: number | null): number {
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return right - left;
}

function contributorUsername(contributor: ContributorStats, locale: ReportLocale = 'zh-CN'): string {
  return contributor.nickname?.trim() || ATLOS_COPY[locale].noUsername;
}

function contributorOemId(contributor: ContributorStats, locale: ReportLocale): string {
  return contributor.publicUid?.trim() || ATLOS_COPY[locale].unassigned;
}

function displayPoiType(value: string, locale: ReportLocale): string {
  const key = canonicalUploadTypeKey(value);
  return displayTypeName(key, value.replace(/[_-]+/g, ' '), locale);
}

function fillDailyUgcLikes(rows: UgcLikeReport['daily']): UgcLikeReport['daily'] {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  return Array.from({ length: 90 }, (_, index) => {
    const date = new Date(today);
    date.setUTCDate(date.getUTCDate() - (89 - index));
    const key = date.toISOString().slice(0, 10);
    return byDate.get(key) ?? {
      date: key,
      imageLikes: 0,
      commentLikes: 0,
      commentDislikes: 0,
    };
  });
}

async function loadReportSubmissions(): Promise<PendingSubmission[]> {
  const items: PendingSubmission[] = [];
  let offset: number | undefined;
  for (;;) {
    // Use the existing bulk limit: the report needs the full history, and every
    // management page also recomputes global statistics.
    const page = await listPendingSubmissions({ limit: MODERATION_DATE_FETCH_LIMIT, ...(offset === undefined ? {} : { offset }) });
    items.push(...page.items);
    if (page.nextOffset === null) break;
    offset = page.nextOffset;
  }
  return items;
}

function buildReportModel(
  report: ImageCoverageReport,
  submissions: PendingSubmission[],
  ugcLikes: UgcLikeReport,
): ReportModel {
  const images = submissions.filter(submission => submission.kind === 'image');
  const publicImages = images.filter(submission => submission.publicSnapshot !== null);
  const rejectedImages = images.filter(submission => submission.frontier.reviewStatus === 'rejected');
  const categoryGroups = new Map<string, Map<string, { name: string; metrics: ImageCoverageMetric[] }>>();
  for (const region of report.regions) {
    for (const type of region.types) {
      const category = categoryGroups.get(type.category) ?? new Map();
      categoryGroups.set(type.category, category);
      const group = category.get(type.key) ?? { name: type.name, metrics: [] };
      group.metrics.push(type);
      category.set(type.key, group);
    }
  }
  const categories = [...categoryGroups].map(([key, groups]) => {
    const types = [...groups].map(([type, { name, metrics }]) => ({ key: type, name, metric: sumMetrics(metrics) }))
      .sort((a, b) => b.metric.missingPoints - a.metric.missingPoints || b.metric.totalPoints - a.metric.totalPoints);
    return { key, metric: sumMetrics(types.map(type => type.metric)), types };
  });
  return {
    report,
    categories,
    dailyUploads: buildDailyUploadCounts(publicImages, rejectedImages),
    ugcLikes,
    contributors: buildContributorStats(submissions.filter(item =>
      item.publicSnapshot !== null || item.frontier.reviewStatus === 'rejected'), ugcLikes.contributorLikes ?? []),
  };
}

function buildContributorStats(
  submissions: PendingSubmission[],
  contributorLikes: UgcLikeReport['contributorLikes'],
): ContributorStats[] {
  const contributors = new Map<string, ContributorStats>();
  const likesByContributor = new Map(
    contributorLikes.map((contributor) => [contributor.userId, contributor.likeCount]),
  );

  for (const submission of submissions) {
    const role = submission.submitter?.role?.trim().toLowerCase();
    if (role === 'r' || role === 'robot') continue;

    const contributor = contributors.get(submission.userId) ?? {
      userId: submission.userId,
      publicUid: submission.submitter?.publicUid ?? null,
      nickname: submission.submitter?.nickname ?? null,
      karma: submission.submitter?.karma ?? null,
      imageCount: 0,
      commentCount: 0,
      totalCount: 0,
      likeCount: likesByContributor.get(submission.userId) ?? 0,
    };
    contributor.publicUid = submission.submitter?.publicUid ?? contributor.publicUid;
    contributor.nickname = submission.submitter?.nickname ?? contributor.nickname;
    contributor.karma = submission.submitter?.karma ?? contributor.karma;
    contributor.totalCount += 1;
    if (submission.kind === 'image') contributor.imageCount += 1;
    if (submission.kind === 'comment') contributor.commentCount += 1;
    contributors.set(submission.userId, contributor);
  }

  return sortContributorStats([...contributors.values()], 'contributions');
}

function buildDailyUploadCounts(
  submissions: PendingSubmission[],
  rejectedSubmissions: PendingSubmission[],
): ReportModel['dailyUploads'] {
  const chinaOffsetMs = 8 * 60 * 60 * 1000;
  const chinaToday = new Date(Date.now() + chinaOffsetMs);
  chinaToday.setUTCHours(0, 0, 0, 0);
  const minimumStart = new Date(chinaToday);
  minimumStart.setUTCDate(minimumStart.getUTCDate() - 89);
  const earliestCreatedAt = [...submissions, ...rejectedSubmissions].reduce<Date | null>((earliest, submission) => {
    const createdAt = new Date(submission.createdAt);
    if (!Number.isFinite(createdAt.getTime())) return earliest;
    const chinaDate = new Date(createdAt.getTime() + chinaOffsetMs);
    chinaDate.setUTCHours(0, 0, 0, 0);
    return !earliest || chinaDate < earliest ? chinaDate : earliest;
  }, null);
  const startDate = earliestCreatedAt && earliestCreatedAt < minimumStart
    ? earliestCreatedAt
    : minimumStart;
  const dayCount = Math.floor((chinaToday.getTime() - startDate.getTime()) / 86_400_000) + 1;
  const items = Array.from({ length: dayCount }, (_, index) => {
    const date = new Date(startDate);
    date.setUTCDate(date.getUTCDate() + index);
    return { date: date.toISOString().slice(0, 10), count: 0, rejectedCount: 0 };
  });
  const counts = new Map(items.map((item) => [item.date, item]));

  for (const [rows, key] of [
    [submissions, 'count'],
    [rejectedSubmissions, 'rejectedCount'],
  ] as const) {
    for (const submission of rows) {
      const createdAt = new Date(submission.createdAt);
      if (!Number.isFinite(createdAt.getTime())) continue;
      const chinaDate = new Date(createdAt.getTime() + chinaOffsetMs).toISOString().slice(0, 10);
      const item = counts.get(chinaDate);
      if (item) item[key] += 1;
    }
  }

  return items;
}

function canonicalUploadTypeKey(value: string): string {
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (key === 'archive' || key === 'archives' || key === '档案') return 'archives';
  return key;
}

function sumMetrics(metrics: ImageCoverageMetric[]): ImageCoverageMetric {
  const totalPoints = metrics.reduce((sum, metric) => sum + metric.totalPoints, 0);
  const coveredPoints = metrics.reduce((sum, metric) => sum + metric.coveredPoints, 0);
  const imageCount = metrics.reduce((sum, metric) => sum + metric.imageCount, 0);
  return {
    totalPoints,
    coveredPoints,
    missingPoints: Math.max(0, totalPoints - coveredPoints),
    imageCount,
    coverageRate: totalPoints > 0 ? coveredPoints / totalPoints : 0,
  };
}

function displayTypeName(key: string, fallback: string, locale: ReportLocale): string {
  return TYPE_NAMES[locale][key] ?? (locale === 'en' ? humanizeKey(key, fallback) : fallback);
}

function displayCategoryName(key: string, locale: ReportLocale): string {
  const names: Record<ReportLocale, Record<string, string>> = {
    'zh-CN': { collection: '收集物', archives: '档案', exploration: '探索' },
    'zh-HK': { collection: '收集物', archives: '檔案', exploration: '探索' },
    en: { collection: 'Collection', archives: 'Archives', exploration: 'Exploration' },
  };
  return names[locale][key] ?? humanizeKey(key, key);
}

function displayRegionName(key: string, fallback: string, locale: ReportLocale): string {
  const normalized = key.trim().toUpperCase();
  if (normalized === 'WL') return locale === 'en' ? 'Wuling' : '武陵';
  if (normalized === 'VL') return locale === 'en' ? 'Valley IV' : locale === 'zh-HK' ? '四號谷地' : '四号谷地';
  return locale === 'en' ? humanizeKey(key, fallback) : fallback;
}

function humanizeKey(key: string, fallback: string): string {
  const source = [...fallback].every((character) => character.charCodeAt(0) <= 127) ? fallback : key;
  return source.replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
