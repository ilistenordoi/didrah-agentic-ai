'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useSyncExternalStore } from 'react';
import { formatDate, projectRepository, strategyName, statusName, type Project } from '@/lib/projects';

export default function ProjectDetailPage() {
  const params = useParams<{ id: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const project: Project | null = useSyncExternalStore(
    projectRepository.subscribe,
    () => projectRepository.getSnapshot(id),
    projectRepository.getServerProjectSnapshot,
  );
  if (!project) return <section className="panel not-found"><span className="not-found-code">۴۰۴</span><h1>پروژه پیدا نشد</h1><p>ممکن است شناسه نامعتبر باشد یا پروژه در این مرورگر ذخیره نشده باشد.</p><Link className="primary-button inline-button" href="/projects">بازگشت به پروژه‌ها</Link></section>;
  return <><div className="breadcrumb"><Link href="/projects">پروژه‌ها</Link><span aria-hidden="true">/</span><span>جزئیات پروژه</span></div><section className="detail-header"><div><div className="eyebrow"><span className="eyebrow-line"/> پرونده پروژه</div><h1>{project.title}</h1><p className="lead">اطلاعات ثبت‌شده برای این مسئله راهبردی</p></div><span className="badge status-badge large-badge">{statusName(project.status)}</span></section><div className="detail-grid"><section className="panel issue-detail"><div className="section-heading"><div><span className="section-kicker">شرح اولیه</span><h2>مسئله ثبت‌شده</h2></div></div><p className="issue-quote">{project.issueDescription}</p></section><section className="panel metadata-panel"><div className="section-heading"><div><span className="section-kicker">مشخصات</span><h2>اطلاعات پروژه</h2></div></div><dl className="metadata-list"><div><dt>مسیر راهبردی</dt><dd>{strategyName(project.strategyPath)}</dd></div><div><dt>وضعیت</dt><dd>{statusName(project.status)}</dd></div><div><dt>تاریخ ایجاد</dt><dd>{formatDate(project.createdAt)}</dd></div><div><dt>آخرین به‌روزرسانی</dt><dd>{formatDate(project.updatedAt)}</dd></div></dl></section></div><div className="planned-note"><span aria-hidden="true">i</span><p>تحلیل راهبردی و مراحل بررسی در نسخه‌های آینده در دسترس خواهند بود. در حال حاضر هیچ تحلیل هوشمندی روی این مسئله انجام نشده است.</p></div></>;
}
