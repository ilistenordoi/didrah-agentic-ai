'use client';
import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { projectRepository } from '@/lib/projects';

export function ProjectForm() {
  const [issue, setIssue] = useState('');
  const [error, setError] = useState('');
  const router = useRouter();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!issue.trim()) { setError('لطفاً شرح مسئله را وارد کنید.'); return; }
    try {
      const project = projectRepository.create(issue);
      router.push(`/projects/${encodeURIComponent(project.id)}`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'ذخیره پروژه انجام نشد.'); }
  }
  return <form onSubmit={submit} className="issue-form" noValidate>
    <label htmlFor="issue-description">مسئله یا تصمیم راهبردی خود را شرح دهید</label>
    <p className="field-hint" id="issue-hint">شرح کوتاهی از موقعیت، چالش یا تصمیمی که سازمان با آن روبه‌روست بنویسید.</p>
    <textarea id="issue-description" value={issue} onChange={event => { setIssue(event.target.value); if (error) setError(''); }} aria-describedby={`issue-hint${error ? ' issue-error' : ''}`} aria-invalid={Boolean(error)} placeholder="برای مثال: چگونه می‌توان جایگاه برند را در بازار جدید تقویت کرد؟" rows={5}/>
    {error && <p className="form-error" id="issue-error" role="alert">{error}</p>}
    <div className="form-bottom"><span className="path-hint"><span className="mini-dot"/> مسیر پیش‌فرض: استراتژی برند</span><button className="primary-button" type="submit">شروع بررسی <span aria-hidden="true">←</span></button></div>
  </form>;
}
