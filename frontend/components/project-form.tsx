'use client';

import { FormEvent, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { projectRepository, type Project } from '@/lib/projects';
import { DidrahApiError, isBackendModeEnabled, projectApi } from '@/lib/project-api';

export function ProjectForm() {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdProject, setCreatedProject] = useState<Project | null>(null);
  const submitLock = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;
    const cleanTitle = title.trim();
    const cleanDescription = description.trim();
    if (!cleanTitle) { setError('نام پروژه را وارد کنید.'); return; }
    if (!cleanDescription) { setError('شرح مسئله راهبردی را وارد کنید.'); return; }

    submitLock.current = true;
    setIsSubmitting(true);
    setError('');
    try {
      if (createdProject && isBackendModeEnabled) {
        const renamed = await projectApi.update(createdProject.id, { title: cleanTitle });
        router.push(`/legacy/projects/${encodeURIComponent(renamed.id)}`);
        return;
      }
      if (!isBackendModeEnabled) {
        const project = projectRepository.create(cleanDescription, cleanTitle);
        router.push(`/legacy/projects/${encodeURIComponent(project.id)}`);
        return;
      }
      const created = await projectApi.create(cleanDescription);
      try {
        const project = created.title === cleanTitle ? created : await projectApi.update(created.id, { title: cleanTitle });
        router.push(`/legacy/projects/${encodeURIComponent(project.id)}`);
      } catch (reason) {
        setCreatedProject(created);
        setError(`پروژه ایجاد شد، اما نام آن به‌روزرسانی نشد. نام خودکار ثبت‌شده: «${created.title}». ${reason instanceof DidrahApiError ? reason.message : 'دوباره تلاش کنید.'}`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ایجاد پروژه انجام نشد.');
    } finally {
      submitLock.current = false;
      setIsSubmitting(false);
    }
  }

  return <section className="project-create-box" aria-labelledby="new-project-title">
    <div className="section-heading">
      <div><span className="section-kicker">فضای کاری</span><h2 id="new-project-title">پروژه جدید</h2></div>
      <button className="primary-button" type="button" onClick={() => { setIsOpen(value => !value); setError(''); }} aria-expanded={isOpen} aria-controls="project-create-form" disabled={isSubmitting}>
        {isOpen ? 'بستن فرم' : 'پروژه جدید'}
      </button>
    </div>
    <div id="project-create-form" hidden={!isOpen}>
    {isOpen && <form className="project-create-form" onSubmit={submit} noValidate>
      <label htmlFor="project-name">نام پروژه</label>
      <input id="project-name" value={title} onChange={event => { setTitle(event.target.value); setError(''); }} maxLength={160} placeholder="مثلاً: بازنگری جایگاه برند" disabled={isSubmitting}/>
      <label htmlFor="project-description">شرح مسئله راهبردی</label>
      <p className="field-hint">نام پروژه برای شناسایی است؛ شرح زیر مسئله‌ای است که در پرونده پروژه نگهداری می‌شود.</p>
      <textarea id="project-description" value={description} onChange={event => { setDescription(event.target.value); setError(''); }} maxLength={20000} rows={4} placeholder="زمینه، چالش یا تصمیمی را که نیاز به بررسی دارد توضیح دهید…" disabled={isSubmitting}/>
      {error && <p role="alert" className="form-error">{error}</p>}
      {createdProject && <Link className="handoff-link" href={`/legacy/projects/${encodeURIComponent(createdProject.id)}`}>بازکردن پروژه با نام ثبت‌شده: {createdProject.title}</Link>}
      <div className="project-create-actions"><span className="path-hint">مسیر پیش‌فرض: استراتژی برند</span><button className="primary-button" type="submit" disabled={isSubmitting} aria-busy={isSubmitting}>{isSubmitting ? 'در حال ایجاد…' : 'ایجاد پروژه'}</button></div>
    </form>}
    </div>
  </section>;
}
