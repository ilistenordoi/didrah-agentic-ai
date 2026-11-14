'use client';
import { FormEvent, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { projectRepository } from '@/lib/projects';
import { isBackendModeEnabled, projectApi } from '@/lib/project-api';

export function ProjectForm() {
  const [issue, setIssue] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submissionInProgress = useRef(false);
  const router = useRouter();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionInProgress.current) return;
    if (!issue.trim()) { setError('لطفاً شرح مسئله را وارد کنید.'); return; }
    submissionInProgress.current = true;
    setIsSubmitting(true);
    let submissionSucceeded = false;
    try {
      const project = isBackendModeEnabled
        ? await projectApi.create(issue)
        : projectRepository.create(issue);
      submissionSucceeded = true;
      router.push(`/projects/${encodeURIComponent(project.id)}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'ثبت پروژه انجام نشد.');
    } finally {
      if (!submissionSucceeded) {
        submissionInProgress.current = false;
        setIsSubmitting(false);
      }
    }
  }
  return <form onSubmit={submit} className="issue-form" noValidate>
    <label htmlFor="issue-description">مسئله یا تصمیم راهبردی خود را شرح دهید</label>
    <p className="field-hint" id="issue-hint">شرح کوتاهی از موقعیت، چالش یا تصمیمی که سازمان با آن روبه‌روست بنویسید.</p>
    <textarea id="issue-description" value={issue} disabled={isSubmitting} onChange={event => { setIssue(event.target.value); if (error) setError(''); }} aria-describedby={`issue-hint${error ? ' issue-error' : ''}`} aria-invalid={Boolean(error)} placeholder="برای مثال: چگونه می‌توان جایگاه برند را در بازار جدید تقویت کرد؟" rows={5}/>
    {error && <p className="form-error" id="issue-error" role="alert">{error}</p>}
    <div className="form-bottom"><span className="path-hint"><span className="mini-dot"/> مسیر پیش‌فرض: استراتژی برند</span><button className="primary-button" type="submit" disabled={isSubmitting} aria-busy={isSubmitting}>{isSubmitting ? 'در حال ثبت…' : 'شروع بررسی'} {!isSubmitting && <span aria-hidden="true">←</span>}</button></div>
  </form>;
}
