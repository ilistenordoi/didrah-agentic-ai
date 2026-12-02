from sqlalchemy import select
from app.models.analysis_run import AnalysisRun
from app.models.question import QuestionEvent

TRANSITIONS = {
    'pending': {'running', 'cancelled'},
    'running': {'awaiting_clarification', 'partial', 'blocked', 'awaiting_decision', 'failed'},
    'awaiting_clarification': {'cancelled', 'continued'}, 'partial': {'cancelled'},
    'blocked': {'cancelled'}, 'awaiting_decision': {'completed', 'cancelled'},
    'continued': set(), 'completed': set(), 'failed': set(), 'cancelled': set(),
}

def create_run(session, project_id, domain_id, question, initial_results=None):
    run = AnalysisRun(project_id=project_id, domain_id=domain_id, question=question,
                      status='pending', current_stage='pending', results=initial_results or {})
    session.add(run)
    session.commit()
    session.refresh(run)
    return run


class RunStopped(Exception):
    pass


def record_run_status(session, run, previous, actor_id='system'):
    if getattr(run, 'question_id', None) is not None and previous != run.status:
        session.add(QuestionEvent(
            project_id=run.project_id, question_id=run.question_id, actor_id=actor_id,
            action='run_status_changed',
            detail={'runId': str(run.id), 'oldStatus': previous, 'status': run.status, 'stage': run.current_stage},
        ))


def transition(session, run, status, stage, *, results=None, error_code=None):
    session.refresh(run, with_for_update=True)
    if run.status == 'cancelled' or run.error_code == 'interrupted':
        raise RunStopped()
    if status != run.status and status not in TRANSITIONS[run.status]:
        raise ValueError('Illegal analysis run transition')
    if status == run.status and status != 'running':
        raise ValueError('Terminal analysis run cannot be rewritten')
    previous = run.status
    run.status, run.current_stage, run.error_code = status, stage, error_code
    record_run_status(session, run, previous)
    if results is not None:
        run.results = results
    session.commit()
    session.refresh(run)
    return run


def get_run(session, project_id, run_id):
    return session.scalar(select(AnalysisRun).where(AnalysisRun.id == run_id, AnalysisRun.project_id == project_id))


def list_runs(session, project_id, limit=50):
    return list(session.scalars(select(AnalysisRun).where(AnalysisRun.project_id == project_id)
                               .order_by(AnalysisRun.created_at.desc(), AnalysisRun.id).limit(limit)).all())
