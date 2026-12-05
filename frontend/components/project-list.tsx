'use client';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { formatDate, projectRepository, strategyName, type Project, statusName } from '@/lib/projects';
import { DidrahApiError, isBackendModeEnabled, projectApi } from '@/lib/project-api';

type RemoteProjectsState =
  | { status: 'loading' }
  | { status: 'ready'; projects: Project[] }
  | { status: 'error'; message: string };

export function ProjectList({ limit }: { limit?: number }) {
  const localProjects: Project[] = useSyncExternalStore(
    projectRepository.subscribe,
    projectRepository.list,
    projectRepository.getServerSnapshot,
  );
  const [remoteState, setRemoteState] = useState<RemoteProjectsState | null>(
    () => isBackendModeEnabled ? { status: 'loading' } : null,
  );
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => {
    if (!isBackendModeEnabled) return;
    let active = true;
    projectApi.list().then(projects => {
      if (active) setRemoteState({ status: 'ready', projects });
    }).catch((error: unknown) => {
      if (active) setRemoteState({
        status: 'error',
        message: error instanceof DidrahApiError
          ? error.message
          : 'دریافت پروژه‌ها انجام نشد. دوباره تلاش کنید.',
      });
    });
    return () => { active = false; };
  }, [reloadVersion]);

  if (isBackendModeEnabled && remoteState?.status === 'loading') {
    return <div className="data-state" role="status">در حال دریافت پروژه‌ها…</div>;
  }
  if (isBackendModeEnabled && remoteState?.status === 'error') {
    return <div className="data-state error-state" role="alert"><strong>پروژه‌ها بارگذاری نشدند</strong><p>{remoteState.message}</p><button className="secondary-button" type="button" onClick={() => { setRemoteState({ status: 'loading' }); setReloadVersion(value => value + 1); }}>تلاش دوباره</button></div>;
  }

  const projects = isBackendModeEnabled && remoteState?.status === 'ready'
    ? remoteState.projects
    : localProjects;
  const shown = limit ? projects.slice(0, limit) : projects;
  if (!projects.length) return <div className="empty-state"><span className="empty-icon" aria-hidden="true">▤</span><strong>هنوز پروژه‌ای ثبت نشده است</strong><p>با ثبت یک مسئله راهبردی، نخستین پروژه خود را آغاز کنید.</p></div>;
  return <div className="project-list">{shown.map(project => <Link href={`/legacy/projects/${encodeURIComponent(project.id)}`} className="project-row" key={project.id}>
    <span className="project-symbol" aria-hidden="true">◈</span><span className="project-main"><strong>{project.title}</strong><small>{strategyName(project.strategyPath)} <i>·</i> {formatDate(project.createdAt)}</small></span><span className={`badge status-badge status-${project.status}`}>{statusName(project.status)}</span><span className="row-arrow" aria-hidden="true">←</span>
  </Link>)}</div>;
}
