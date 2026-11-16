'use client';

import { FormEvent, useState } from 'react';
import { DidrahApiError, isBackendModeEnabled, projectApi } from '@/lib/project-api';
import { projectRepository, type Project } from '@/lib/projects';
import { projectIssueState } from '@/lib/project-issue';

export function ProjectIssueEditor({ project, onUpdated }: { project: Project; onUpdated: (project: Project) => void }) {
  const [editing, setEditing] = useState(false);
  const [description, setDescription] = useState(project.issueDescription ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const state = projectIssueState(project.title, project.issueDescription);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!description.trim()) { setError('شرح مسئله راهبردی را وارد کنید.'); return; }
    setSaving(true);
    setError('');
    try {
      const updated = isBackendModeEnabled
        ? await projectApi.update(project.id, { issueDescription: description.trim() })
        : projectRepository.update(project.id, { issueDescription: description.trim() });
      onUpdated(updated);
      setDescription(updated.issueDescription);
      setEditing(false);
    } catch (reason) {
      setError(reason instanceof DidrahApiError ? reason.message : reason instanceof Error ? reason.message : 'ذخیره شرح مسئله انجام نشد.');
    } finally {
      setSaving(false);
    }
  }

  const explanation = state === 'same_as_name'
    ? 'شرح مسئله با نام پروژه یکسان است؛ نام پروژه به‌تنهایی شرح مسئله راهبردی محسوب نمی‌شود.'
    : 'شرح مسئله راهبردی هنوز ثبت نشده است. نام پروژه فقط برای شناسایی پرونده است.';

  return <section className="panel issue-detail" aria-labelledby="project-issue-title">
    <div className="section-heading"><div><span className="section-kicker">شرح اولیه</span><h3 id="project-issue-title">مسئله ثبت‌شده</h3></div>
      {!editing && <button className="secondary-button" type="button" onClick={() => { setDescription(project.issueDescription ?? ''); setError(''); setEditing(true); }}>{state === 'described' ? 'ویرایش شرح مسئله' : 'افزودن شرح مسئله'}</button>}
    </div>
    {state !== 'described' && !editing && <div className="issue-missing-state"><p>{explanation}</p></div>}
    {state === 'described' && !editing && <p className="issue-quote" dir="auto">{project.issueDescription}</p>}
    {editing && <form className="issue-edit-form" onSubmit={save} noValidate>
      <label htmlFor="project-issue-description">شرح مسئله راهبردی</label>
      <p className="field-hint" id="project-issue-help">شرح باید مسئله یا تصمیم را توصیف کند، نه فقط نام پروژه را.</p>
      <textarea id="project-issue-description" value={description} onChange={event => { setDescription(event.target.value); setError(''); }} maxLength={20000} rows={5} disabled={saving} aria-describedby="project-issue-help" aria-invalid={Boolean(error)}/>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="issue-edit-actions"><button className="primary-button" type="submit" disabled={saving} aria-busy={saving}>{saving ? 'در حال ذخیره…' : 'ذخیره شرح مسئله'}</button><button className="secondary-button" type="button" onClick={() => { setEditing(false); setError(''); }} disabled={saving}>انصراف</button></div>
    </form>}
  </section>;
}
