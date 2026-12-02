"""Readiness and atomic admission for explicitly started strategic questions."""

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.models.analysis_run import AnalysisRun
from app.models.dataset import Dataset
from app.models.document import DocumentExtraction, SourceSegment
from app.models.question import AnalysisRunSource
from app.repositories.questions import list_sources
from app.schemas.analysis_run import AnalysisRunCreate
from app.schemas.question import QuestionReadiness
from app.services.analysis_workflow import execute_run
from app.services.dataset_processing import ProcessingError, original_path
from app.services.domains import DOMAINS
from app.services.evidence_versions import snapshot_source
from app.services.questions import record_event

ACTIVE = ('pending', 'running', 'awaiting_clarification')


def readiness(session, question, settings, attachments):
    domain = DOMAINS[question.domain_id]
    attached_ids = [file.id for _, file, _, _ in attachments]
    processed = set(session.scalars(select(Dataset.file_id).where(
        Dataset.project_id == question.project_id, Dataset.file_id.in_(attached_ids), Dataset.outcome == 'processed',
    )))
    extracted = set(session.scalars(select(DocumentExtraction.file_id).where(
        DocumentExtraction.project_id == question.project_id, DocumentExtraction.file_id.in_(attached_ids),
        DocumentExtraction.status == 'extracted',
        select(SourceSegment.id).where(
            SourceSegment.extraction_id == DocumentExtraction.id,
            SourceSegment.project_id == question.project_id, SourceSegment.file_id == DocumentExtraction.file_id,
            SourceSegment.text != '',
        ).exists(),
    )))
    grouped = {}
    files = []
    for link, file, _, report in attachments:
        grouped.setdefault(link.evidence_category, []).append(file.id)
        problems = []
        has_content = (file.id in processed and file.status == 'processed'
                       if file.file_type in {'csv', 'xlsx'} else file.id in extracted)
        if not has_content:
            problems.append('No processed dataset or successful text extraction is available.')
        try:
            original_path(file.storage_key, file.file_type, settings)
        except ProcessingError:
            problems.append('Stored source file is unavailable.')
        readable = not problems
        summary = None
        if report is not None:
            summary = {'status': report.get('status'), 'tableCount': len(report.get('tables', []))}
            if summary['status'] == 'clarification_required':
                problems.append('Table readiness requires clarification.')
        files.append({'fileId': file.id, 'fileType': file.file_type, 'processingStatus': file.status,
                      'latestReadinessReport': summary, 'readable': readable, 'problems': problems})

    needed = {
        kind: [{'category': category, 'attached': category in grouped, 'fileIds': grouped.get(category, [])}
               for category in categories]
        for kind, categories in (('required', domain.required_evidence), ('optional', domain.optional_evidence))
    }
    missing = [{'category': category, 'impact': f'Findings that depend on {category.replace("_", " ")} will remain unverified.'}
               for category in domain.required_evidence if category not in grouped]
    blocked = None
    if question.status == 'archived':
        blocked = 'Archived questions cannot start an analysis.'
    elif domain.status != 'reference_mvp':
        blocked = 'This strategic domain is not executable.'
    elif not any(file['readable'] for file in files):
        blocked = 'Attach at least one readable source before starting.'
    return QuestionReadiness(needed=needed, missing=missing, files=files, can_start=blocked is None, blocked_reason=blocked)


def active_run_id(session, project_id, question_id):
    return session.scalar(select(AnalysisRun.id).where(
        AnalysisRun.project_id == project_id, AnalysisRun.question_id == question_id, AnalysisRun.status.in_(ACTIVE),
    ))


def active_conflict(run_id):
    return HTTPException(409, {'code': 'active_run_exists', 'runId': str(run_id)})


def start_question_run(session, question, settings, access, data):
    project_id, question_id = question.project_id, question.id
    attachments = list_sources(session, project_id, question_id)
    report = readiness(session, question, settings, attachments)
    if not report.can_start:
        raise HTTPException(409, {'code': 'readiness_blocked', 'message': report.blocked_reason,
                                  'blockedReason': report.blocked_reason})
    if existing := active_run_id(session, project_id, question_id):
        raise active_conflict(existing)
    previous = session.scalar(select(AnalysisRun.id).where(
        AnalysisRun.project_id == project_id, AnalysisRun.question_id == question_id,
    ).order_by(AnalysisRun.created_at.desc(), AnalysisRun.id.desc()).limit(1))
    request = AnalysisRunCreate(
        question=question.title, domain_id=question.domain_id, adaptive=data.adaptive,
        calculation_request=data.calculation_request,
    )
    file_ids = {file.id for _, file, _, _ in attachments}
    if request.calculation_request and request.calculation_request.file_id is not None:
        if request.calculation_request.file_id not in file_ids:
            raise HTTPException(404, 'Calculation source is not attached to this question')
    context = {'id': str(question_id), 'title': question.title, 'framing': question.framing,
               'missingEvidence': [item.model_dump(by_alias=True) for item in report.missing]}
    run = AnalysisRun(
        project_id=project_id, question_id=question_id, domain_id=request.domain_id, question=request.question,
        status='pending', current_stage='pending', results={'questionContext': context},
        run_reason=data.reason or ('manual_review' if previous else 'initial'),
        previous_run_id=previous, snapshot_status='complete',
    )
    session.add(run)
    try:
        session.flush()
    except IntegrityError as exc:
        session.rollback()
        if getattr(getattr(exc.orig, 'diag', None), 'constraint_name', None) == 'uq_analysis_runs_active_question':
            if existing := active_run_id(session, project_id, question_id):
                raise active_conflict(existing) from None
        raise
    for link, file, _, _ in attachments:
        try:
            version = snapshot_source(session, project_id, file.id, settings, access)
        except (OSError, ProcessingError):
            raise HTTPException(409, 'An attached source could not be snapshotted.') from None
        session.add(AnalysisRunSource(
            project_id=project_id, run_id=run.id, file_id=file.id, source_version_id=version.id,
            sha256=version.sha256, evidence_category=link.evidence_category,
        ))
    if question.status == 'draft':
        question.status = 'active'
    record_event(session, question, access.actor_id, 'analysis_started',
                 {'runId': str(run.id), 'reason': run.run_reason})
    return execute_run(session, project_id, request, settings, access, prepared_run=run)
