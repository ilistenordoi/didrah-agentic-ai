'use client';
import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { formatDate, projectRepository, strategyName, type Project, statusName } from '@/lib/projects';

export function ProjectList({ limit }: { limit?: number }) {
  const projects: Project[] = useSyncExternalStore(
    projectRepository.subscribe,
    projectRepository.list,
    projectRepository.getServerSnapshot,
  );
  const shown = limit ? projects.slice(0, limit) : projects;
  if (!projects.length) return <div className="empty-state"><span className="empty-icon" aria-hidden="true">▤</span><strong>هنوز پروژه‌ای ثبت نشده است</strong><p>با ثبت یک مسئله راهبردی، نخستین پروژه خود را آغاز کنید.</p></div>;
  return <div className="project-list">{shown.map(project => <Link href={`/projects/${encodeURIComponent(project.id)}`} className="project-row" key={project.id}>
    <span className="project-symbol" aria-hidden="true">◈</span><span className="project-main"><strong>{project.title}</strong><small>{strategyName(project.strategyPath)} <i>·</i> {formatDate(project.createdAt)}</small></span><span className="badge status-badge">{statusName(project.status)}</span><span className="row-arrow" aria-hidden="true">←</span>
  </Link>)}</div>;
}
