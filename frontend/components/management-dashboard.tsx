'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ProjectList } from '@/components/project-list';
import { formatDate, projectRepository, type Project } from '@/lib/projects';
import { DidrahApiError, isBackendModeEnabled, projectApi, projectApiBaseUrl } from '@/lib/project-api';
import { createStrategyApi, type ManagerDecision } from '@/lib/strategy-api';
import { setPendingQuestion } from '@/lib/question-handoff';
import { DashboardBusinessOverview } from '@/components/dashboard-business-overview';

import { canStartDomain, listStrategicDomains, localDomains, suggestStrategicDomain, type StrategicDomain, type StrategicDomainId } from '@/lib/strategic-domains';

const strategyApi = createStrategyApi(projectApiBaseUrl);

type ProjectsState = { status: 'loading' } | { status: 'ready'; projects: Project[] } | { status: 'error'; message: string };
type DecisionsState = { status: 'loading' } | { status: 'ready'; items: { project: Project; decision: ManagerDecision }[] } | { status: 'error' };

function apiMessage(error: unknown): string {
  return error instanceof DidrahApiError ? error.message : 'دریافت اطلاعات انجام نشد. دوباره تلاش کنید.';
}

function MetricIcon({ kind }: { kind: 'projects' | 'active' | 'decisions' }) {
  const shapes = {
    projects: <><path d="M4 7.5h6l2 2h8v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5z"/><path d="M4 7.5V6a1.5 1.5 0 0 1 1.5-1.5h4l2 2H18A1.5 1.5 0 0 1 19.5 8"/></>,
    active: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></>,
    decisions: <><path d="M7 4.5h10A1.5 1.5 0 0 1 18.5 6v14l-6.5-3-6.5 3V6A1.5 1.5 0 0 1 7 4.5Z"/><path d="m9 10 2 2 4-4"/></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{shapes[kind]}</svg>;
}

function formatCount(value: number): string {
  return new Intl.NumberFormat('fa-IR').format(value);
}

export function ManagementDashboard() {
  const router = useRouter();
  const localProjects = useSyncExternalStore(projectRepository.subscribe, projectRepository.list, projectRepository.getServerSnapshot);
  const [projectsState, setProjectsState] = useState<ProjectsState>(() => isBackendModeEnabled ? { status: 'loading' } : { status: 'ready', projects: [] });
  const [decisionsState, setDecisionsState] = useState<DecisionsState>(() => isBackendModeEnabled ? { status: 'loading' } : { status: 'ready', items: [] });
  const [reloadVersion, setReloadVersion] = useState(0);
  const [domains, setDomains] = useState<StrategicDomain[]>(() => isBackendModeEnabled ? [] : localDomains);
  const [domainError, setDomainError] = useState('');
  const [selectedDomain, setSelectedDomain] = useState<StrategicDomainId | ''>('');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [question, setQuestion] = useState('');
  const [error, setError] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [createdProject, setCreatedProject] = useState<Project | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const createLock = useRef(false);

  useEffect(() => {
    if (!isBackendModeEnabled) return;
    let active = true;
    listStrategicDomains(projectApiBaseUrl).then(items => {
      if (active) setDomains(items);
    }).catch(reason => {
      if (active) setDomainError(apiMessage(reason));
    });
    return () => { active = false; };
  }, [reloadVersion]);

  const suggestion = domains.find(domain => domain.id === suggestStrategicDomain(question));
  const domainCanStart = !domainError && canStartDomain(domains, selectedDomain);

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
    Promise.all(brandProjects.map(async project => ({ project, decisions: (await Promise.all([strategyApi.listDecisions(project.id), strategyApi.listRunDecisions(project.id)])).flat() })))
      .then(groups => {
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
  const activeProjects = projects.filter(project => project.status !== 'completed');
  const hasProjects = projects.length > 0;
  const decisions = decisionsState.status === 'ready' ? decisionsState.items : [];
  const projectMetric = projectsState.status === 'loading' ? '…' : projectsState.status === 'error' ? '—' : formatCount(projects.length);
  const activeMetric = projectsState.status === 'loading' ? '…' : projectsState.status === 'error' ? '—' : formatCount(activeProjects.length);
  const decisionMetric = !isBackendModeEnabled ? 'ناموجود' : decisionsState.status === 'loading' ? '…' : decisionsState.status === 'error' ? '—' : formatCount(decisions.length);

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
    if (!clean || !domainCanStart) return;
    const project = brandProjects.find(item => item.id === selectedProjectId);
    if (!project) { setError('یک پروژه استراتژی برند انتخاب کنید.'); return; }
    if (!setPendingQuestion(project.id, clean)) {
      setError('پرسش برای انتقال موقت در این مرورگر ذخیره نشد. تنظیمات ذخیره‌سازی مرورگر را بررسی کنید.');
      return;
    }
    router.push(`/legacy/projects/${encodeURIComponent(project.id)}`);
  }

  async function createAndContinue() {
    const clean = validQuestion();
    if (!clean || !domainCanStart || createLock.current) return;
    createLock.current = true;
    setIsCreating(true);
    setCreatedProject(null);
    try {
      const project = isBackendModeEnabled ? await projectApi.create(clean) : projectRepository.create(clean);
      if (!setPendingQuestion(project.id, clean)) {
        setCreatedProject(project);
        setError('پروژه ساخته شد، اما پرسش برای انتقال موقت ذخیره نشد. می‌توانید پروژه را باز و پرسش را در بخش مشاوره وارد کنید.');
        return;
      }
      router.push(`/legacy/projects/${encodeURIComponent(project.id)}`);
    } catch (reason) {
      setError(apiMessage(reason));
    } finally {
      createLock.current = false;
      setIsCreating(false);
    }
  }

  function retryDashboardData() {
    setDomainError('');
    if (domainError) setDomains([]);
    setProjectsState({ status: 'loading' });
    setDecisionsState({ status: 'loading' });
    setReloadVersion(value => value + 1);
  }

  return <div className="dashboard-page">
    <section className="desk-heading" aria-labelledby="dashboard-title">
      <div><p>میز کار دیدراه</p><h1 id="dashboard-title">امروز چه تصمیمی باید بگیرید؟</h1></div>
      <a className="primary-button" href="#question-start">پرسش راهبردی تازه <span aria-hidden="true">＋</span></a>
    </section>

    <div className="dashboard-main-grid">
      <section className="dashboard-card question-card" id="question-start" aria-labelledby="question-start-title">
        <div className="dashboard-card-heading"><div><span className="dashboard-kicker">ورود به گردش کار</span><h2 id="question-start-title">پرسش راهبردی تازه</h2><p>پرسش را بنویسید و مسیر مناسب را پیش از ورود به پروژه تأیید کنید.</p></div><span className="question-card-icon" aria-hidden="true">؟</span></div>
        <form className="dashboard-question-form" onSubmit={continueWithExisting}>
          <label htmlFor="management-question">پرسش راهبردی</label>
          <textarea id="management-question" name="strategic-question" autoComplete="off" spellCheck value={question} onChange={event => { setQuestion(event.target.value); setSelectedDomain(''); setError(''); setCreatedProject(null); }} maxLength={2000} rows={3} placeholder="مسئله یا سؤال استراتژیک خود را مطرح کنید…" aria-describedby="management-question-hint" aria-invalid={Boolean(error)} />
          <p className="field-hint" id="management-question-hint">پرسش فقط برای انتقال به فضای پروژه استفاده می‌شود؛ هیچ تحلیل یا داده‌ای از پیش ساخته نشده است.</p>
          <label htmlFor="strategic-domain">مسیر راهبردی</label>
          {isBackendModeEnabled && domains.length === 0 && !domainError && <p role="status">در حال دریافت مسیرهای راهبردی…</p>}
          {domainError && <div role="alert" className="data-state error-state"><p>{domainError}</p><button className="secondary-button" type="button" onClick={retryDashboardData}>تلاش دوباره</button></div>}
          {suggestion ? <p className="field-hint">پیشنهاد اولیه بر اساس واژه‌های پرسش: <strong>{suggestion.label}</strong>. مسیر را تأیید یا تغییر دهید.</p>
            : question.trim() && domains.length > 0 && <p className="field-hint">مسیر روشنی از متن به دست نیامد. مسیر بررسی را انتخاب کنید.</p>}
          {suggestion?.status === 'contract_only' && <p className="field-hint">اجرای مسیر پیشنهادی هنوز در دسترس نیست.</p>}
          <select id="strategic-domain" value={selectedDomain} disabled={!domains.length || isCreating} onChange={event => {
            const domain = domains.find(item => item.id === event.target.value);
            setSelectedDomain(domain?.id ?? ''); setSelectedProjectId(''); setError('');
          }}>
            <option value="">انتخاب و تأیید مسیر…</option>
            {domains.map(domain => <option key={domain.id} value={domain.id}>{domain.label}{domain.status === 'contract_only' ? ' · در دسترس نیست' : ''}</option>)}
          </select>
          {selectedDomain && !domainCanStart && <p className="field-hint" role="status">این مسیر هنوز قابل اجرا نیست. برای ادامه استراتژی برند را انتخاب کنید.</p>}
          {domainCanStart && <>
          <div className="project-select-label"><label htmlFor="existing-brand-project">پروژه استراتژی برند</label><Link href="/legacy/projects">مدیریت پروژه‌ها <span aria-hidden="true">←</span></Link></div>
          {isBackendModeEnabled && projectsState.status === 'loading'
            ? <p className="data-state" role="status">در حال دریافت پروژه‌ها…</p>
            : projectsState.status === 'error' && isBackendModeEnabled
              ? <div className="data-state error-state" role="alert"><p>{projectsState.message}</p><button className="secondary-button" type="button" onClick={retryDashboardData}>تلاش دوباره</button></div>
              : <select id="existing-brand-project" name="project" value={selectedProjectId} onChange={event => setSelectedProjectId(event.target.value)} disabled={brandProjects.length === 0}>
                <option value="">{brandProjects.length ? 'انتخاب پروژه موجود…' : 'پروژه استراتژی برند موجود نیست'}</option>
                {brandProjects.map(project => <option value={project.id} key={project.id}>{project.title}</option>)}
              </select>}
          </>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="question-actions">
            <button className="primary-button" type="submit" disabled={!domainCanStart || !selectedProjectId || isCreating}>ادامه با پروژه انتخاب‌شده <span aria-hidden="true">←</span></button>
            <button className="secondary-button" type="button" onClick={createAndContinue} disabled={!domainCanStart || isCreating || Boolean(createdProject)} aria-busy={isCreating}>{isCreating ? 'در حال ایجاد پروژه…' : 'ایجاد پروژه و ادامه'}</button>
          </div>
          {createdProject && <Link className="handoff-link" href={`/legacy/projects/${encodeURIComponent(createdProject.id)}`}>بازکردن پروژه ایجادشده: {createdProject.title}</Link>}
        </form>
      </section>

      {!hasProjects && projectsState.status !== 'loading' && <section className="dashboard-card workflow-card" aria-labelledby="workflow-title">
        <div className="dashboard-card-heading"><div><span className="dashboard-kicker">از پرسش تا تصمیم</span><h2 id="workflow-title">مسیر بررسی در دیدراه</h2></div><span className="workflow-label">نسخه MVP</span></div>
        <ol className="workflow-list">
          <li><span className="workflow-step-number">۱</span><span><strong>تعریف مسئله</strong><small>پرسش راهبردی در پروژه برند</small></span><span className="workflow-step-state current">شروع</span></li>
          <li><span className="workflow-step-number">۲</span><span><strong>منابع داده</strong><small>فایل‌های پروژه و منابع مرتبط</small></span><span className="workflow-step-state">پروژه‌ای</span></li>
          <li><span className="workflow-step-number">۳</span><span><strong>مشاوره و تحلیل</strong><small>ارزیابی، نقد و گزینه‌های راهبردی</small></span><span className="workflow-step-state">مشورتی</span></li>
          <li><span className="workflow-step-number">۴</span><span><strong>تصمیم مدیر</strong><small>انتخاب و ثبت توسط مدیر</small></span><span className="workflow-step-state">با شما</span></li>
        </ol>
        <p className="workflow-note"><span aria-hidden="true">i</span> این مسیر در هر پروژه اجرا می‌شود؛ گزارش سراسری سازمانی هنوز ارائه نمی‌شود.</p>
      </section>}
    </div>

    <div className="dashboard-section-heading">
      <div><span className="dashboard-kicker">تصویر واقعی فضای کاری</span><h2>وضعیت پروژه‌ها و تصمیم‌ها</h2></div>
      <button className="dashboard-refresh" type="button" onClick={retryDashboardData} disabled={!isBackendModeEnabled} aria-label="به‌روزرسانی اطلاعات داشبورد" title={isBackendModeEnabled ? 'به‌روزرسانی اطلاعات' : 'در حالت محلی داده مدیریتی backend در دسترس نیست'}>↻</button>
    </div>
    <section className="dashboard-metrics" aria-label="خلاصه وضعیت واقعی">
      <article className="metric-card"><span className="metric-icon"><MetricIcon kind="projects"/></span><div><span>کل پروژه‌ها</span><strong dir="auto">{projectMetric}</strong><small>{projectsState.status === 'error' ? 'دریافت پروژه‌ها ناموفق بود' : isBackendModeEnabled ? 'بر اساس پروژه‌های ثبت‌شده در backend' : 'پروژه‌های ذخیره‌شده در این مرورگر'}</small></div><span className="metric-index">۰۱</span></article>
      <article className="metric-card"><span className="metric-icon metric-icon-blue"><MetricIcon kind="active"/></span><div><span>پروژه‌های باز</span><strong dir="auto">{activeMetric}</strong><small>پیش‌نویس و در حال بررسی</small></div><span className="metric-index">۰۲</span></article>
      <article className="metric-card"><span className="metric-icon metric-icon-ice"><MetricIcon kind="decisions"/></span><div><span>تصمیم‌های اخیر</span><strong dir="auto">{decisionMetric}</strong><small>{!isBackendModeEnabled ? 'تاریخچه تصمیم در حالت محلی در دسترس نیست' : decisionsState.status === 'error' ? 'دریافت تاریخچه ناموفق بود' : 'تصمیم‌های دریافت‌شده از پروژه‌های برند'}</small></div><span className="metric-index">۰۳</span></article>
    </section>

    <DashboardBusinessOverview demoMode={demoMode} onDemoModeChange={setDemoMode}/>

    <div className="dashboard-lower-grid">
      <section className="dashboard-card dashboard-projects" aria-labelledby="recent-projects-title">
        <div className="dashboard-card-heading"><div><span className="dashboard-kicker">{hasProjects ? 'ادامه کار' : 'شروع کار'}</span><h2 id="recent-projects-title">پروژه‌های اخیر</h2></div><Link href="/legacy/projects" className="dashboard-text-link">{hasProjects ? 'مدیریت پروژه‌ها' : 'همه پروژه‌ها'} <span aria-hidden="true">←</span></Link></div>
        <ProjectList limit={4}/>
      </section>

      <section className="dashboard-card dashboard-decisions" id="recent-decisions" aria-labelledby="dashboard-decisions-title">
        <div className="dashboard-card-heading"><div><span className="dashboard-kicker">اختیار با مدیر</span><h2 id="dashboard-decisions-title">تصمیم‌های ثبت‌شده</h2></div><span className="real-data-badge">داده واقعی</span></div>
        {!isBackendModeEnabled && <p className="dashboard-empty"><strong>تاریخچه در این حالت در دسترس نیست</strong><span>تصمیم‌ها از backend خوانده می‌شوند؛ پروژه‌های محلی این مرورگر به آن متصل نیستند.</span></p>}
        {isBackendModeEnabled && decisionsState.status === 'loading' && <p className="data-state" role="status">در حال دریافت تصمیم‌های ثبت‌شده…</p>}
        {isBackendModeEnabled && decisionsState.status === 'error' && <div className="data-state error-state" role="alert"><p>تاریخچه تصمیم‌ها بارگذاری نشد.</p><button className="secondary-button" type="button" onClick={retryDashboardData}>تلاش دوباره</button></div>}
        {isBackendModeEnabled && decisionsState.status === 'ready' && decisions.length === 0 && <p className="dashboard-empty"><strong>هنوز تصمیمی ثبت نشده است</strong><span>پس از یک مشاوره کامل، مدیر می‌تواند تصمیم خود را در پروژه ثبت کند.</span></p>}
        {isBackendModeEnabled && decisionsState.status === 'ready' && decisions.length > 0 && <ul className="dashboard-decision-list">{decisions.map(({ project, decision }) => <li key={decision.id}><Link href={`/legacy/projects/${encodeURIComponent(project.id)}`}><span className="decision-list-icon" aria-hidden="true"><MetricIcon kind="decisions"/></span><span className="decision-list-copy"><strong>{decision.selectedAlternative ?? decision.managerDecision ?? 'تصمیم مدیر'}</strong><small>{project.title}{decision.consultationQuestion ? ` · ${decision.consultationQuestion}` : ''}</small></span><time dateTime={decision.createdAt}>{formatDate(decision.createdAt)}</time></Link></li>)}</ul>}
      </section>
    </div>

  </div>;
}
