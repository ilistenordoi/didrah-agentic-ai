import Link from 'next/link';
import { ProjectForm } from '@/components/project-form';
import { ProjectList } from '@/components/project-list';
import { strategyPaths } from '@/lib/projects';

export default function DashboardPage() {
  return <>
    <section className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-line"/> پنل مدیریت</div><h1>تصمیم‌های مهم، از یک مسئله روشن آغاز می‌شوند.</h1><p className="lead">مسئله راهبردی سازمان را ثبت کنید و مسیر بررسی آن را در دیدراه دنبال کنید.</p></div><div className="welcome-index"><span>۰۱</span><small>فضای تصمیم‌سازی</small></div></section>
    <div className="dashboard-grid">
      <section className="panel issue-panel"><div className="section-heading"><div><span className="section-kicker">شروع یک پروژه</span><h2>ثبت مسئله راهبردی</h2></div><span className="step-number">۱</span></div><ProjectForm/></section>
      <section className="panel paths-panel"><div className="section-heading"><div><span className="section-kicker">قابلیت‌های سامانه</span><h2>مسیرهای راهبردی</h2></div><span className="muted-count">۰۵ مسیر</span></div><p className="panel-intro">هر پروژه در یک مسیر تخصصی سازمان‌دهی می‌شود.</p><ul className="path-list">{strategyPaths.map((path, index) => <li className={path.type === 'mvp' ? 'path-item active' : 'path-item'} key={path.id}><span className="path-num">۰{index + 1}</span><span className="path-name">{path.name}</span><span className={path.type === 'mvp' ? 'badge mvp-badge' : 'badge demo-badge'}>{path.type === 'mvp' ? 'تمرکز MVP' : 'دمو'}</span></li>)}</ul></section>
    </div>
    <section className="panel recent-panel"><div className="section-heading"><div><span className="section-kicker">آخرین فعالیت‌ها</span><h2>پروژه‌های اخیر</h2></div><Link href="/projects" className="text-link">همه پروژه‌ها <span aria-hidden="true">←</span></Link></div><ProjectList limit={4}/></section>
  </>;
}
