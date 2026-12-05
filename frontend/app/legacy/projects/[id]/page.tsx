'use client';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { KeyboardEvent, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { formatDate, projectRepository, strategyName, statusName, type Project } from '@/lib/projects';
import { DidrahApiError, isBackendModeEnabled, projectApi } from '@/lib/project-api';
import { FileLibrary } from '@/components/file-library';
import { StrategyConsultation } from '@/components/strategy-consultation';
import { ProjectIssueEditor } from '@/components/project-issue-editor';
import { getPendingQuestion, subscribePendingQuestion, takePendingQuestion } from '@/lib/question-handoff';
import { initialWorkspaceStage, keyboardWorkspaceStage, workspaceStages, type WorkspaceStageId } from '@/lib/workspace-navigation';

const compactStages = '(max-width: 760px)';
function subscribeStageOrientation(listener: () => void) {
  const query = window.matchMedia(compactStages);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
function getCompactStages() { return window.matchMedia(compactStages).matches; }
function getServerCompactStages() { return false; }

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
  if (!project) return <section className="panel not-found"><span className="not-found-code">۴۰۴</span><h1>پروژه پیدا نشد</h1><p>ممکن است شناسه نامعتبر باشد یا پروژه در این مرورگر ذخیره نشده باشد.</p><Link className="primary-button inline-button" href="/legacy/projects">بازگشت به پروژه‌ها</Link></section>;
  return <>
    <Suspense fallback={<p role="status">در حال آماده‌سازی فضای پروژه…</p>}>
    <ProjectWorkspace key={project.id} project={project} onProjectUpdated={updated => {
      if (isBackendModeEnabled) setRemoteState({ id, status: 'ready', project: updated });
    }}/>
    </Suspense>
  </>;
}

function ProjectWorkspace({ project, onProjectUpdated }: { project: Project; onProjectUpdated: (project: Project) => void }) {
  const pendingQuestion = useSyncExternalStore(
    listener => subscribePendingQuestion(project.id, listener),
    () => getPendingQuestion(project.id),
    () => '',
  );
  const stageParam = useSearchParams().get('stage');
  const compact = useSyncExternalStore(subscribeStageOrientation, getCompactStages, getServerCompactStages);
  const [questionDraft, setQuestionDraft] = useState<string | null>(null);
  const tabRefs = useRef<Partial<Record<WorkspaceStageId, HTMLButtonElement | null>>>({});
  const activeStage = initialWorkspaceStage(pendingQuestion, stageParam);

  function selectStage(stage: WorkspaceStageId) {
    const handedOffQuestion = takePendingQuestion(project.id);
    if (handedOffQuestion) {
      setQuestionDraft(current => current ?? handedOffQuestion);
    }
    if (stage === activeStage && stageParam === stage) return;
    const url = new URL(window.location.href);
    url.searchParams.set('stage', stage);
    window.history.pushState(null, '', url);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!compact && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return;
    const key = compact ? event.key : ({ ArrowDown: 'ArrowLeft', ArrowUp: 'ArrowRight' }[event.key] ?? event.key);
    const next = keyboardWorkspaceStage(activeStage, key);
    if (!next) return;
    event.preventDefault();
    selectStage(next);
    tabRefs.current[next]?.focus();
  }

  function preserveQuestionStage() {
    if (stageParam) return;
    const url = new URL(window.location.href);
    url.searchParams.set('stage', activeStage);
    window.history.replaceState(null, '', url);
  }

  return <article className="project-workspace">
    <header className="project-workspace-header">
      <nav className="project-workspace-breadcrumb" aria-label="مسیر پروژه">
        <Link href="/legacy/projects">پروژه‌ها</Link><span aria-hidden="true">/</span><span>فضای پروژه</span>
      </nav>
      <div className="project-workspace-title-row">
        <div className="project-workspace-title">
          <h1 dir="auto">{project.title}</h1>
          <div className="project-workspace-context">
            <span>{strategyName(project.strategyPath)}</span>
            <span className={`workspace-project-status status-${project.status}`}>{statusName(project.status)}</span>
          </div>
        </div>
        <details className="project-workspace-info">
          <summary>اطلاعات پروژه</summary>
          <dl>
            <div><dt>تاریخ ایجاد</dt><dd>{formatDate(project.createdAt)}</dd></div>
            <div><dt>آخرین به‌روزرسانی</dt><dd>{formatDate(project.updatedAt)}</dd></div>
          </dl>
        </details>
      </div>
    </header>
    <div className="dossier-layout">
    <div className="workspace-tabs" role="tablist" aria-label="بخش‌های فضای پروژه" aria-orientation={compact ? 'horizontal' : 'vertical'}>
      {workspaceStages.map((stage) => <button
        key={stage.id}
        ref={node => { tabRefs.current[stage.id] = node; }}
        type="button"
        role="tab"
        id={`workspace-tab-${stage.id}-${project.id}`}
        aria-selected={activeStage === stage.id}
        aria-controls={`workspace-panel-${stage.id}-${project.id}`}
        tabIndex={activeStage === stage.id ? 0 : -1}
        className={activeStage === stage.id ? 'workspace-tab workspace-tab-active' : 'workspace-tab'}
        onClick={() => selectStage(stage.id)}
        onKeyDown={handleTabKeyDown}
      ><span className="dossier-tab-marker" aria-hidden="true"/>{stage.label}</button>)}
    </div>

    <div className="workspace-canvas">
    <section className="workspace-stage-panel" role="tabpanel" tabIndex={0} id={`workspace-panel-issue-${project.id}`} aria-labelledby={`workspace-tab-issue-${project.id}`} hidden={activeStage !== 'issue'}>
      <ProjectIssueEditor project={project} onUpdated={onProjectUpdated}/>
      <div className="workspace-issue-next">
        <button className="secondary-button" type="button" onClick={() => {
          selectStage('evidence');
          tabRefs.current.evidence?.focus();
        }}>بررسی منابع داده <span aria-hidden="true">←</span></button>
      </div>
    </section>

    <section className="workspace-stage-panel" role="tabpanel" tabIndex={0} id={`workspace-panel-evidence-${project.id}`} aria-labelledby={`workspace-tab-evidence-${project.id}`} hidden={activeStage !== 'evidence'}>
      <FileLibrary projectId={project.id}/>
    </section>

    {project.strategyPath === 'brand'
      ? <StrategyConsultation
          key={project.id}
          projectId={project.id}
          activeStage={activeStage}
          onStageChange={selectStage}
          onQuestionInteraction={preserveQuestionStage}
          questionDraft={questionDraft}
          onQuestionDraftChange={setQuestionDraft}
        />
      : workspaceStages.filter(stage => stage.id !== 'issue' && stage.id !== 'evidence').map(stage =>
          <section key={stage.id} className="workspace-stage-panel panel" role="tabpanel" tabIndex={0}
            id={`workspace-panel-${stage.id}-${project.id}`} aria-labelledby={`workspace-tab-${stage.id}-${project.id}`}
            hidden={activeStage !== stage.id}>
            <p className="planned-note">این بخش برای مسیر {strategyName(project.strategyPath)} هنوز در دسترس نیست.</p>
          </section>)}
    </div>
    </div>
  </article>;
}
