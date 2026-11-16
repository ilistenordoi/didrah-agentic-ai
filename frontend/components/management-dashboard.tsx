'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ProjectList } from '@/components/project-list';
import { formatDate, projectRepository, type Project } from '@/lib/projects';
import { DidrahApiError, isBackendModeEnabled, projectApi, projectApiBaseUrl } from '@/lib/project-api';
import { createStrategyApi, type ManagerDecision } from '@/lib/strategy-api';
import { setPendingQuestion } from '@/lib/question-handoff';

const strategyApi = createStrategyApi(projectApiBaseUrl);

type ProjectsState = { status: 'loading' } | { status: 'ready'; projects: Project[] } | { status: 'error'; message: string };
type DecisionsState = { status: 'loading' } | { status: 'ready'; items: { project: Project; decision: ManagerDecision }[] } | { status: 'error' };

function apiMessage(error: unknown): string {
  return error instanceof DidrahApiError ? error.message : 'دریافت اطلاعات انجام نشد. دوباره تلاش کنید.';
}

export function ManagementDashboard() {
  const router = useRouter();
  const localProjects = useSyncExternalStore(projectRepository.subscribe, projectRepository.list, projectRepository.getServerSnapshot);
  const [projectsState, setProjectsState] = useState<ProjectsState>(() => isBackendModeEnabled ? { status: 'loading' } : { status: 'ready', projects: [] });
  const [decisionsState, setDecisionsState] = useState<DecisionsState>(() => isBackendModeEnabled ? { status: 'loading' } : { status: 'ready', items: [] });
  const [reloadVersion, setReloadVersion] = useState(0);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [createdProject, setCreatedProject] = useState<Project | null>(null);
  const createLock = useRef(false);

  useEffect(() => {
    if (!isBackendModeEnabled) return;
    let active = true;
    projectApi.list().then(projects => {
      if (active) setProjectsState({ status: 'ready', projects });
    }).catch((reason: unknown) => {
      if (active) {
        setProjectsState({ status: 'error', message: apiMessage(reason) });
        setDecisionsState({ status: 'error' });
      }
    });
    return () => { active = false; };
  }, [reloadVersion]);

  useEffect(() => {
    if (!isBackendModeEnabled || projectsState.status !== 'ready') return;
    let active = true;
    const brandProjects = projectsState.projects.filter(project => project.strategyPath === 'brand').slice(0, 10);
    Promise.all(brandProjects.map(async project => ({
      project,
      decisions: await strategyApi.listDecisions(project.id),
    }))).then(groups => {
      if (!active) return;
      const items = groups.flatMap(group => group.decisions.map(decision => ({ project: group.project, decision })));
      items.sort((a, b) => b.decision.createdAt.localeCompare(a.decision.createdAt));
      setDecisionsState({ status: 'ready', items: items.slice(0, 5) });
    }).catch(() => { if (active) setDecisionsState({ status: 'error' }); });
    return () => { active = false; };
  }, [projectsState, reloadVersion]);

  const projects = isBackendModeEnabled
    ? projectsState.status === 'ready' ? projectsState.projects : []
    : localProjects;
  const brandProjects = projects.filter(project => project.strategyPath === 'brand');

  function validQuestion(): string | null {
    const clean = question.trim();
    if (!clean) { setError('پرسش راهبردی را وارد کنید.'); return null; }
    if (clean.length > 2000) { setError('پرسش حداکثر می‌تواند ۲۰۰۰ نویسه باشد.'); return null; }
    setError('');
    return clean;
  }

  function continueWithExisting(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = validQuestion();
    if (!clean) return;
    const project = brandProjects.find(item => item.id === selectedProjectId);
    if (!project) { setError('یک پروژه استراتژی برند انتخاب کنید.'); return; }
    if (!setPendingQuestion(project.id, clean)) {
      setError('پرسش برای انتقال موقت در این مرورگر ذخیره نشد. تنظیمات ذخیره‌سازی مرورگر را بررسی کنید.');
      return;
    }
    router.push(`/projects/${encodeURIComponent(project.id)}`);
  }

  async function createAndContinue() {
    const clean = validQuestion();
    if (!clean || createLock.current) return;
    createLock.current = true;
    setIsCreating(true);
    setCreatedProject(null);
    try {
      const project = isBackendModeEnabled
        ? await projectApi.create(clean)
        : projectRepository.create(clean);
      if (!setPendingQuestion(project.id, clean)) {
        setCreatedProject(project);
        setError('پروژه ساخته شد، اما پرسش برای انتقال موقت ذخیره نشد. می‌توانید پروژه را باز و پرسش را در بخش مشاوره وارد کنید.');
        return;
      }
      router.push(`/projects/${encodeURIComponent(project.id)}`);
    } catch (reason) {
      setError(apiMessage(reason));
    } finally {
      createLock.current = false;
      setIsCreating(false);
    }
  }

  return <>
    <section className="management-hero">
      <div className="eyebrow"><span className="eyebrow-line"/> پنل مدیریت راهبردی</div>
      <h1>از مسئله تا تصمیم، در یک فضای کاری روشن</h1>
      <p className="lead">مسئله را صورت‌بندی کنید، شواهد پروژه را بررسی کنید و تصمیم نهایی را خودتان ثبت کنید.</p>
    </section>

    <div className="management-grid">
      <section className="panel question-start" aria-labelledby="question-start-title">
        <div className="section-heading"><div><span className="section-kicker">شروع بررسی</span><h2 id="question-start-title">چه مسئله‌ای می‌خواهید بررسی کنید؟</h2></div><span className="question-mark" aria-hidden="true">؟</span></div>
        <form onSubmit={continueWithExisting}>
          <label htmlFor="management-question">پرسش راهبردی</label>
          <textarea id="management-question" value={question} onChange={event => { setQuestion(event.target.value); setError(''); setCreatedProject(null); }} maxLength={2000} rows={4} placeholder="پرسش یا تصمیمی را که نیاز به بررسی دارد بنویسید…" aria-describedby="management-question-hint" aria-invalid={Boolean(error)} />
          <p className="field-hint" id="management-question-hint">می‌توانید پرسش را به یک پروژه استراتژی برند ببرید یا با آن پروژه تازه‌ای بسازید.</p>
          <label htmlFor="existing-brand-project">پروژه استراتژی برند</label>
          {isBackendModeEnabled && projectsState.status === 'loading'
            ? <p className="data-state" role="status">در حال دریافت پروژه‌ها…</p>
            : projectsState.status === 'error' && isBackendModeEnabled
              ? <div className="data-state error-state" role="alert"><p>{projectsState.message}</p><button className="secondary-button" type="button" onClick={() => { setProjectsState({ status: 'loading' }); setReloadVersion(value => value + 1); }}>تلاش دوباره</button></div>
              : <select id="existing-brand-project" value={selectedProjectId} onChange={event => setSelectedProjectId(event.target.value)} disabled={brandProjects.length === 0}>
                <option value="">{brandProjects.length ? 'انتخاب پروژه موجود…' : 'پروژه استراتژی برند موجود نیست'}</option>
                {brandProjects.map(project => <option value={project.id} key={project.id}>{project.title}</option>)}
              </select>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="question-actions">
            <button className="primary-button" type="submit" disabled={!selectedProjectId || isCreating}>ادامه با پروژه انتخاب‌شده <span aria-hidden="true">←</span></button>
            <button className="secondary-button" type="button" onClick={createAndContinue} disabled={isCreating || Boolean(createdProject)} aria-busy={isCreating}>{isCreating ? 'در حال ایجاد پروژه…' : 'ایجاد پروژه و ادامه'}</button>
          </div>
          {createdProject && <Link className="handoff-link" href={`/projects/${encodeURIComponent(createdProject.id)}`}>بازکردن پروژه ایجادشده: {createdProject.title}</Link>}
        </form>
      </section>

      <section className="panel recent-panel" aria-labelledby="recent-projects-title">
        <div className="section-heading"><div><span className="section-kicker">فضای کاری</span><h2 id="recent-projects-title">پروژه‌های اخیر</h2></div><Link href="/projects" className="text-link">همه پروژه‌ها <span aria-hidden="true">←</span></Link></div>
        <ProjectList limit={5}/>
      </section>
    </div>

    <section className="panel dashboard-decisions" aria-labelledby="dashboard-decisions-title">
      <div className="section-heading"><div><span className="section-kicker">از ۱۰ پروژه استراتژی برند اخیر</span><h2 id="dashboard-decisions-title">تصمیم‌های ثبت‌شده مدیر</h2></div><span className="badge neutral-badge">اطلاعات واقعی پروژه‌ها</span></div>
      {!isBackendModeEnabled && <p className="honest-empty">تاریخچه تصمیم‌ها از backend دریافت می‌شود؛ در حالت localStorage فقط پروژه‌های این مرورگر در دسترس هستند.</p>}
      {isBackendModeEnabled && decisionsState.status === 'loading' && <p className="data-state" role="status">در حال دریافت تصمیم‌های پروژه‌های برند…</p>}
      {isBackendModeEnabled && decisionsState.status === 'error' && <div className="data-state error-state" role="alert"><p>تاریخچه تصمیم‌ها بارگذاری نشد.</p><button className="secondary-button" type="button" onClick={() => { setDecisionsState({ status: 'loading' }); setProjectsState({ status: 'loading' }); setReloadVersion(value => value + 1); }}>تلاش دوباره</button></div>}
      {isBackendModeEnabled && decisionsState.status === 'ready' && decisionsState.items.length === 0 && <p className="honest-empty">در پروژه‌های استراتژی برند اخیر هنوز تصمیمی ثبت نشده است.</p>}
      {isBackendModeEnabled && decisionsState.status === 'ready' && decisionsState.items.length > 0 && <ul className="dashboard-decision-list">{decisionsState.items.map(({ project, decision }) => <li key={decision.id}><Link href={`/projects/${encodeURIComponent(project.id)}`}><span><strong>{decision.selectedAlternative ?? decision.managerDecision ?? 'تصمیم مدیر'}</strong><small>{project.title} · {decision.consultationQuestion ?? 'بدون پرسش مرتبط'}</small></span><time dateTime={decision.createdAt}>{formatDate(decision.createdAt)}</time></Link></li>)}</ul>}
    </section>
  </>;
}
