'use client';

import { dashboardDemoData, type CategorySeries, type TrendSeries } from '@/lib/dashboard-demo-data';

export const dashboardDemoModeAvailable = process.env.NODE_ENV !== 'production'
  || process.env.NEXT_PUBLIC_DIDRAH_DASHBOARD_DEMO_ENABLED === 'true';

function KpiCard({ item }: { item: (typeof dashboardDemoData.kpis)[number] }) {
  return <article className="business-kpi-card">
    <span className="business-kpi-label">{item.label}</span>
    <strong><bdi>{item.value}</bdi> <small>{item.unit}</small></strong>
    <div className="business-kpi-comparison"><span className="business-kpi-change">{item.change}</span><span>در مقایسه با {item.comparison}</span></div>
    <div className="business-kpi-meta"><span>دوره {item.period}</span><small>منبع: {item.source}</small></div>
  </article>;
}

function TrendChart({ series }: { series: TrendSeries }) {
  const width = 540;
  const height = 220;
  const left = 54;
  const right = width - 46;
  const top = 28;
  const bottom = 166;
  const min = 0;
  const max = 100;
  const points = series.values.map((value, index) => {
    const x = left + (right - left) * (index / Math.max(series.values.length - 1, 1));
    const y = bottom - ((value - min) / (max - min || 1)) * (bottom - top);
    return { x, y, value, label: series.labels[index] };
  });
  const pointString = points.map(point => `${point.x},${point.y}`).join(' ');

  return <article className="business-chart-card">
    <div className="business-chart-heading"><div><h3>{series.title}</h3><p>{series.period} · {series.unit}</p><small className="chart-scale-note">مقیاس عمودی: صفر تا ۱۰۰ درصد</small></div><span className="chart-legend"><i/> آگاهی</span></div>
    <svg className="business-chart-svg" viewBox={`0 0 ${width} ${height}`} role="group" aria-label={`${series.title}، مقیاس صفر تا صد درصد؛ با وجود رابط راست‌به‌چپ، نمودار از چپ به راست و از بهار تا زمستان پیش می‌رود`}>
      <title>{series.title}</title><desc>محور عمودی از صفر تا صد درصد است. محور زمان از چپ به راست، از ابتدای دوره تا انتهای آن پیش می‌رود. مقادیر نمونه: {points.map(point => `${point.label} ${new Intl.NumberFormat('fa-IR').format(point.value)} درصد`).join('، ')}</desc>
      {[100, 50, 0].map(tick => {
        const y = bottom - ((tick - min) / (max - min)) * (bottom - top);
        return <g key={tick}><line x1={left} x2={right} y1={y} y2={y} className="chart-gridline"/><text x={left - 9} y={y + 4} textAnchor="end" className="chart-y-label">{new Intl.NumberFormat('fa-IR').format(tick)}٪</text></g>;
      })}
      <polyline points={pointString} className="chart-trend-line"/>
      {points.map(point => <g key={point.label}><circle cx={point.x} cy={point.y} r="5" className="chart-trend-point" tabIndex={0} aria-label={`${point.label}: ${new Intl.NumberFormat('fa-IR').format(point.value)} ${series.unit}`}><title>{point.label}: {new Intl.NumberFormat('fa-IR').format(point.value)} {series.unit}</title></circle><text x={point.x} y="194" textAnchor="middle" className="chart-axis-label">{point.label}</text><text x={point.x} y={point.y - 12} textAnchor="middle" className="chart-value-label">{new Intl.NumberFormat('fa-IR').format(point.value)}٪</text></g>)}
    </svg>
    <p className="business-chart-source">منبع فرضی: {series.source}</p>
  </article>;
}

function CategoryChart({ series }: { series: CategorySeries }) {
  return <article className="business-chart-card">
    <div className="business-chart-heading"><div><h3>{series.title}</h3><p>{series.period} · {series.unit}</p></div><span className="chart-legend"><i/> پاسخ نمونه</span></div>
    <div className="category-chart" role="img" aria-label={`${series.title}؛ میله‌ها از مقدار صفر شروع می‌شوند و با مقیاس مشترک صفر تا صد درصد مقایسه شده‌اند`}>
      <div className="category-chart-axis" aria-hidden="true"><span/><div><span>۱۰۰٪</span><span>۵۰٪</span><span>۰٪</span></div><span/></div>
      {series.items.map(item => <div className="category-chart-row" key={item.label}>
        <span>{item.label}</span><div className="category-chart-track"><i style={{ width: `${Math.min(Math.max(item.value, 0), 100)}%` }}/></div><bdi>{new Intl.NumberFormat('fa-IR').format(item.value)}٪</bdi>
      </div>)}
    </div>
    <p className="business-chart-source">منبع فرضی: {series.source}</p>
  </article>;
}

export function DashboardBusinessOverview({ demoMode, onDemoModeChange }: { demoMode: boolean; onDemoModeChange: (enabled: boolean) => void }) {
  return <section className="business-overview" aria-labelledby="business-overview-title">
    <div className="dashboard-section-heading business-overview-heading">
      <div><span className="dashboard-kicker">عملکرد راهبردی</span><h2 id="business-overview-title">شاخص‌ها و بینش‌های برند</h2><p>شاخص‌های سازمانی از اطلاعاتی که در دسترس داشبورد است نمایش داده می‌شوند.</p></div>
      {dashboardDemoModeAvailable && <label className="dashboard-mode-toggle">
        <span>حالت داده</span><span className="dashboard-mode-choice">واقعی</span>
        <input type="checkbox" role="switch" checked={demoMode} onChange={event => onDemoModeChange(event.target.checked)} aria-label="فعال‌سازی حالت داده‌های نمایشی" aria-checked={demoMode}/>
        <span className="dashboard-mode-choice">نمایشی</span>
      </label>}
    </div>
    {demoMode ? <div className="business-demo-content">
      <div className="demo-mode-banner"><span className="demo-mode-badge">داده‌های نمایشی</span><p>اعداد، نمودارها و یادداشت‌های زیر کاملاً فرضی‌اند؛ به پروژه یا API ارسال یا در آن ذخیره نمی‌شوند.</p></div>
      <div className="business-kpi-grid">{dashboardDemoData.kpis.map(item => <KpiCard item={item} key={item.id}/>)}</div>
      <div className="business-chart-grid">{dashboardDemoData.trends.map(item => <TrendChart series={item} key={item.id}/>)}{dashboardDemoData.categories.map(item => <CategoryChart series={item} key={item.id}/>)}</div>
      <div className="business-insight-grid">{dashboardDemoData.insights.map(insight => <article className={`business-insight-card business-insight-${insight.type}`} key={insight.id}><span>{insight.type === 'finding' ? 'یافته اصلی · نمایشی' : 'محدودیت داده'}</span><h3>{insight.title}</h3><p>{insight.text}</p><small>منبع نمونه: {insight.sourceLabel}</small></article>)}</div>
    </div> : <div className="business-real-empty">
      <span className="business-real-icon" aria-hidden="true">i</span><div><strong>شاخص سازمانی برای نمایش در این صفحه موجود نیست</strong><p>APIهای فعلی پروژه‌ها و تصمیم‌ها را ارائه می‌کنند، اما داده تجمیعی شاخص‌های کسب‌وکار یا خوراک نمودار سراسری ندارند. برای مشاهده محاسبات واقعی، فایل را در پروژه بارگذاری و در همان پروژه بررسی کنید.</p></div><span className="real-data-badge">حالت واقعی</span>
    </div>}
  </section>;
}
