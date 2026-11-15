'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { formatDate, projectRepository, strategyName, statusName, type Project } from '@/lib/projects';
import { DidrahApiError, isBackendModeEnabled, projectApi } from '@/lib/project-api';
import { FileLibrary } from '@/components/file-library';
import { StrategyConsultation } from '@/components/strategy-consultation';

type RemoteProjectState =
  | { id: string; status: 'loading' }
  | { id: string; status: 'ready'; project: Project }
  | { id: string; status: 'not-found' }
  | { id: string; status: 'error'; message: string };

export default function ProjectDetailPage() {
  const params = useParams<{ id: string }>();
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  const localProject: Project | null = useSyncExternalStore(
    projectRepository.subscribe,
    () => projectRepository.getSnapshot(id),
    projectRepository.getServerProjectSnapshot,
  );
  const [remoteState, setRemoteState] = useState<RemoteProjectState>(
    () => ({ id, status: 'loading' }),
  );
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => {
    if (!isBackendModeEnabled) return;
    let active = true;
    projectApi.get(id).then(project => {
      if (!active) return;
      setRemoteState({ id, status: 'ready', project });
    }).catch((error: unknown) => {
      if (!active) return;
      if (error instanceof DidrahApiError && error.status === 404) {
        setRemoteState({ id, status: 'not-found' });
      } else {
        setRemoteState({
          id,
          status: 'error',
          message: error instanceof DidrahApiError
            ? error.message
            : 'دریافت جزئیات پروژه انجام نشد. دوباره تلاش کنید.',
        });
      }
    });
    return () => { active = false; };
  }, [id, reloadVersion]);

  const currentRemoteState = remoteState.id === id ? remoteState : { id, status: 'loading' as const };
  if (isBackendModeEnabled && currentRemoteState.status === 'loading') {
    return <div className="detail-loading" role="status">در حال دریافت جزئیات پروژه…</div>;
  }
  if (isBackendModeEnabled && currentRemoteState.status === 'error') {
    return <section className="panel data-state error-state" role="alert"><h1>دریافت پروژه انجام نشد</h1><p>{currentRemoteState.message}</p><button className="secondary-button" type="button" onClick={() => { setRemoteState({ id, status: 'loading' }); setReloadVersion(value => value + 1); }}>تلاش دوباره</button></section>;
  }

  const project = isBackendModeEnabled
    ? currentRemoteState.status === 'ready' ? currentRemoteState.project : null
    : localProject;
  if (!project) return <section className="panel not-found"><span className="not-found-code">۴۰۴</span><h1>پروژه پیدا نشد</h1><p>ممکن است شناسه نامعتبر باشد یا پروژه در این مرورگر ذخیره نشده باشد.</p><Link className="primary-button inline-button" href="/projects">بازگشت به پروژه‌ها</Link></section>;
  return <>
    <div className="breadcrumb"><Link href="/projects">پروژه‌ها</Link><span aria-hidden="true">/</span><span>جزئیات پروژه</span></div>
    <section className="detail-header"><div><div className="eyebrow"><span className="eyebrow-line"/> پرونده پروژه</div><h1>{project.title}</h1><p className="lead">اطلاعات ثبت‌شده برای این مسئله راهبردی</p></div><span className="badge status-badge large-badge">{statusName(project.status)}</span></section>
    <div className="detail-grid">
      <section className="panel issue-detail"><div className="section-heading"><div><span className="section-kicker">شرح اولیه</span><h2>مسئله ثبت‌شده</h2></div></div><p className="issue-quote">{project.issueDescription}</p></section>
      <section className="panel metadata-panel"><div className="section-heading"><div><span className="section-kicker">مشخصات</span><h2>اطلاعات پروژه</h2></div></div><dl className="metadata-list"><div><dt>مسیر راهبردی</dt><dd>{strategyName(project.strategyPath)}</dd></div><div><dt>وضعیت</dt><dd>{statusName(project.status)}</dd></div><div><dt>تاریخ ایجاد</dt><dd>{formatDate(project.createdAt)}</dd></div><div><dt>آخرین به‌روزرسانی</dt><dd>{formatDate(project.updatedAt)}</dd></div></dl></section>
    </div>
    <FileLibrary projectId={project.id}/>
    {project.strategyPath === 'brand'
      ? <StrategyConsultation key={project.id} projectId={project.id}/>
      : <div className="planned-note"><span aria-hidden="true">i</span><p>مشاوره تعاملی در این مسیر در نسخه‌های بعدی برنامه‌ریزی شده است. این مسیر فعلاً Demo است و تحلیل هوشمند انجام نمی‌دهد.</p></div>}
  </>;
}
