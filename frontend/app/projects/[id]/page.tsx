'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { KeyboardEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { formatDate, projectRepository, strategyName, statusName, type Project } from '@/lib/projects';
import { DidrahApiError, isBackendModeEnabled, projectApi } from '@/lib/project-api';
import { FileLibrary } from '@/components/file-library';
import { StrategyConsultation } from '@/components/strategy-consultation';
import { ProjectIssueEditor } from '@/components/project-issue-editor';
import { getPendingQuestion, subscribePendingQuestion, takePendingQuestion } from '@/lib/question-handoff';
import { initialWorkspaceStage, keyboardWorkspaceStage, workspaceStages, type WorkspaceStageId } from '@/lib/workspace-navigation';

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
    <ProjectWorkspace key={project.id} project={project} onProjectUpdated={updated => {
      if (isBackendModeEnabled) setRemoteState({ id, status: 'ready', project: updated });
    }}/>
  </>;
}

function ProjectWorkspace({ project, onProjectUpdated }: { project: Project; onProjectUpdated: (project: Project) => void }) {
  const pendingQuestion = useSyncExternalStore(
    listener => subscribePendingQuestion(project.id, listener),
    () => getPendingQuestion(project.id),
    () => '',
  );
  const [selectedStage, setSelectedStage] = useState<WorkspaceStageId | null>(null);
  const [handoffSeen, setHandoffSeen] = useState(false);
  const [questionDraft, setQuestionDraft] = useState<string | null>(null);
  const tabRefs = useRef<Partial<Record<WorkspaceStageId, HTMLButtonElement | null>>>({});
  const activeStage = selectedStage ?? initialWorkspaceStage(pendingQuestion || (handoffSeen ? 'question received' : ''));

  function selectStage(stage: WorkspaceStageId) {
    const handedOffQuestion = takePendingQuestion(project.id);
    if (handedOffQuestion) {
      setQuestionDraft(current => current ?? handedOffQuestion);
      setHandoffSeen(true);
    }
    setSelectedStage(stage);
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const next = keyboardWorkspaceStage(activeStage, event.key);
    if (!next) return;
    event.preventDefault();
    selectStage(next);
    tabRefs.current[next]?.focus();
  }

  return <div className="project-workspace">
    <div className="workspace-tabs" role="tablist" aria-label="بخش‌های فضای پروژه" aria-orientation="horizontal">
      {workspaceStages.map((stage, index) => <button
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
      ><span className="workspace-tab-index">۰{index + 1}</span>{stage.label}</button>)}
    </div>

    <section className="workspace-stage-panel" role="tabpanel" tabIndex={0} id={`workspace-panel-issue-${project.id}`} aria-labelledby={`workspace-tab-issue-${project.id}`} hidden={activeStage !== 'issue'}>
      <div className="detail-grid">
        <ProjectIssueEditor project={project} onUpdated={onProjectUpdated}/>
        <section className="panel metadata-panel"><div className="section-heading"><div><span className="section-kicker">مشخصات</span><h3>اطلاعات پروژه</h3></div></div><dl className="metadata-list"><div><dt>مسیر راهبردی</dt><dd>{strategyName(project.strategyPath)}</dd></div><div><dt>وضعیت</dt><dd>{statusName(project.status)}</dd></div><div><dt>تاریخ ایجاد</dt><dd>{formatDate(project.createdAt)}</dd></div><div><dt>آخرین به‌روزرسانی</dt><dd>{formatDate(project.updatedAt)}</dd></div></dl></section>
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
          onQuestionInteraction={() => setHandoffSeen(true)}
          questionDraft={questionDraft}
          onQuestionDraftChange={setQuestionDraft}
        />
      : <>
          <section className="workspace-stage-panel" role="tabpanel" tabIndex={0} id={`workspace-panel-consultation-${project.id}`} aria-labelledby={`workspace-tab-consultation-${project.id}`} hidden={activeStage !== 'consultation'}>
            <div className="planned-note"><span aria-hidden="true">i</span><p>مشاوره تعاملی در این مسیر برنامه‌ریزی شده است. این مسیر فعلاً Demo است و تحلیل هوشمند انجام نمی‌دهد.</p></div>
          </section>
          <section className="workspace-stage-panel" role="tabpanel" tabIndex={0} id={`workspace-panel-decision-${project.id}`} aria-labelledby={`workspace-tab-decision-${project.id}`} hidden={activeStage !== 'decision'}>
            <div className="planned-note"><span aria-hidden="true">i</span><p>ثبت تصمیم در مسیرهای Demo هنوز در دسترس نیست.</p></div>
          </section>
        </>}
  </div>;
}
