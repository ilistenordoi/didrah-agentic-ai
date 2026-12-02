'use client';

import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { workspaceStages, type WorkspaceStageId } from '@/lib/workspace-navigation';

export interface AssistantContext {
  projectId: string;
  stage: WorkspaceStageId;
  status: string;
  tone: 'normal' | 'attention' | 'danger';
}

export function ContextualAssistant({ context, panel, handoff, composer, children }: {
  context: AssistantContext;
  panel: RefObject<HTMLDetailsElement | null>;
  handoff: string;
  composer: ReactNode;
  children: ReactNode;
}) {
  const trigger = useRef<HTMLElement>(null);
  const closeControl = useRef<HTMLButtonElement>(null);
  const autoOpened = useRef(false);

  useEffect(() => {
    if (handoff && !panel.current?.open) {
      autoOpened.current = true;
      panel.current?.setAttribute('open', '');
    }
  }, [handoff, panel]);

  function closePanel() {
    panel.current?.removeAttribute('open');
    trigger.current?.focus();
  }

  return <details ref={panel} className="workspace-assistant" onToggle={event => {
    if (event.currentTarget.open && window.matchMedia('(max-width: 1100px)').matches && !autoOpened.current) {
      closeControl.current?.focus();
    }
    autoOpened.current = false;
  }} onKeyDown={event => {
    if (event.key === 'Escape' && panel.current?.open) {
      event.stopPropagation();
      closePanel();
    }
  }}>
    <summary ref={trigger} aria-controls={`assistant-content-${context.projectId}`}>
      <AssistantIcon/>
      <span className="assistant-trigger-label">دستیار دیدراه</span>
      <span className="assistant-trigger-arrow" aria-hidden="true">⌄</span>
    </summary>
    <aside id={`assistant-content-${context.projectId}`} className="assistant-drawer" aria-label="دستیار دیدراه">
      <header className="assistant-header">
        <div><h2>دستیار دیدراه</h2><p>{workspaceStages.find(stage => stage.id === context.stage)?.label}</p></div>
        <button ref={closeControl} type="button" className="assistant-close" aria-label="جمع‌کردن دستیار دیدراه" onClick={closePanel}>×</button>
      </header>
      <div className="assistant-interaction">
        <p className="assistant-status" data-tone={context.tone} role="status">{context.tone !== 'normal' && <span aria-hidden="true">⚠ </span>}{context.status}</p>
        {children}
      </div>
      {composer}
    </aside>
  </details>;
}

function AssistantIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 5.5h14A1.5 1.5 0 0 1 20.5 7v9a1.5 1.5 0 0 1-1.5 1.5H10L5 21v-3.5A1.5 1.5 0 0 1 3.5 16V7A1.5 1.5 0 0 1 5 5.5Z"/>
    <path d="M8 10h8m-8 3.5h5"/>
  </svg>;
}
