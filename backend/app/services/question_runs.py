"""Readiness and atomic admission for explicitly started strategic questions."""

import json
from datetime import datetime, timezone
from uuid import uuid5

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.models.analysis_run import AnalysisRun
from app.models.dataset import Dataset
from app.models.document import DocumentExtraction, SourceSegment
from app.models.question import AnalysisRunSource, QuestionClarification, QuestionEvent
from app.models.intelligence import SourceVersion
from app.models.project_file import ProjectFile
from app.repositories.analysis_runs import record_run_status
from app.repositories.questions import list_sources
from app.schemas.analysis_run import AnalysisRunCreate, QuestionRunStart
from app.schemas.question import QuestionReadiness
from app.services.analysis_workflow import execute_run
from app.services.dataset_processing import ProcessingError, original_path
from app.services.domains import DOMAINS
from app.services.evidence_versions import snapshot_source
from app.services.questions import record_event
from app.services.strategy_consultation import _question_language

ACTIVE = ('pending', 'running', 'awaiting_clarification')


def question_runs(session, question):
    return select(AnalysisRun).where(
        AnalysisRun.project_id == question.project_id, AnalysisRun.question_id == question.id,
    ).order_by(AnalysisRun.created_at.desc(), AnalysisRun.id.desc())


def new_sources(session, question, attachments):
    latest = session.scalar(question_runs(session, question).limit(1))
    if latest is None:
        return [file.id for _, file, _, _ in attachments]
    rows = session.execute(select(AnalysisRunSource.file_id, AnalysisRunSource.source_version_id).where(
        AnalysisRunSource.project_id == question.project_id, AnalysisRunSource.run_id == latest.id,
    ))
    versions = {(file_id, version_id) for file_id, version_id in rows}
    return [file.id for _, file, version, _ in attachments
            if version is None or (file.id, version.id) not in versions]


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
    persian = _question_language(question.title) == 'Persian'
    missing = [
        {'category': category,
         'impact': (f'یافته‌های وابسته به «{domain.category_labels_fa[category]}» در حد فرضیه می‌مانند.'
                    if persian else f'Findings that depend on {category.replace("_", " ")} will remain unverified.')}
        for category in domain.required_evidence if category not in grouped
    ]
    blocked = None
    if question.status == 'archived':
        blocked = 'Archived questions cannot start an analysis.'
    elif domain.status != 'reference_mvp':
        blocked = 'This strategic domain is not executable.'
    elif not any(file['readable'] for file in files):
        blocked = 'Attach at least one readable source before starting.'
    return QuestionReadiness(needed=needed, missing=missing, files=files, can_start=blocked is None, blocked_reason=blocked,
                             new_sources_since_latest_run=new_sources(session, question, attachments))


def active_run_id(session, project_id, question_id):
    return session.scalar(select(AnalysisRun.id).where(
        AnalysisRun.project_id == project_id, AnalysisRun.question_id == question_id, AnalysisRun.status.in_(ACTIVE),
    ))


def active_conflict(run_id):
    return HTTPException(409, {'code': 'active_run_exists', 'runId': str(run_id)})


def start_question_run(session, question, settings, access, data, *, parent=None, continuation=None):
    project_id, question_id = question.project_id, question.id
    attachments = list_sources(session, project_id, question_id)
    report = readiness(session, question, settings, attachments)
    if not report.can_start:
        raise HTTPException(409, {'code': 'readiness_blocked', 'message': report.blocked_reason,
                                  'blockedReason': report.blocked_reason})
    if existing := active_run_id(session, project_id, question_id):
        raise active_conflict(existing)
    latest = session.scalar(question_runs(session, question).limit(1))
    previous = parent.id if parent is not None else latest.id if latest is not None else None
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
    if previous:
        context['clarificationAnswers'] = valid_answers(session, question)
    run = AnalysisRun(
        project_id=project_id, question_id=question_id, domain_id=request.domain_id, question=request.question,
        status='pending', current_stage='pending', results={'questionContext': context},
        run_reason='clarification' if continuation else data.reason or ('manual_review' if previous else 'initial'),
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
    return execute_run(session, project_id, request, settings, access, prepared_run=run, continuation=continuation)


def list_clarifications(session, question):
    return select(QuestionClarification).where(
        QuestionClarification.project_id == question.project_id,
        QuestionClarification.question_id == question.id,
    ).order_by(QuestionClarification.answered_at.desc(), QuestionClarification.id.desc())


def valid_answers(session, question):
    payload = []
    size = 2
    for row in session.scalars(list_clarifications(session, question).where(QuestionClarification.still_valid)):
        item = {'clarificationId': str(row.clarification_id), 'question': row.question_text, 'answer': row.answer}
        item_size = len(json.dumps(item, ensure_ascii=False).encode()) + bool(payload) * 2
        if size + item_size > 5800:
            # Preserve the newest answer even when its prompt alone exceeds the context budget.
            if not payload:
                item['question'] = item['question'][:500]
                item['answer'] = item['answer'][:800]
                payload.append(item)
            break
        payload.append(item)
        size += item_size
    return list(reversed(payload))


def require_run(session, question, run_id):
    run = session.scalar(question_runs(session, question).where(AnalysisRun.id == run_id).with_for_update().execution_options(populate_existing=True))
    if run is None:
        raise HTTPException(404, 'Question run not found')
    return run


def continue_question_run(session, question, run_id, data, settings, access):
    parent = require_run(session, question, run_id)
    prompt = parent.results.get('investigation', {}).get('clarification')
    if parent.status != 'awaiting_clarification' or not isinstance(prompt, str) or not prompt:
        raise HTTPException(409, 'Analysis is not awaiting clarification')
    if data.clarification_id != uuid5(parent.id, 'clarification'):
        raise HTTPException(404, 'Clarification not found')

    event = {
        'originRunId': str(parent.id), 'clarificationId': str(data.clarification_id),
        'question': prompt, 'answer': data.answer, 'actorId': access.actor_id, 'resolvedAt': datetime.now(timezone.utc).isoformat(),
        'status': 'answered', 'evidencePolicy': 'recompute_from_current_sources',
    }
    if data.confirmation:
        selection = data.confirmation
        if not any(file.id == selection.file_id for _, file, _, _ in list_sources(session, question.project_id, question.id)):
            raise HTTPException(404, 'Confirmation source is not attached to this question')
        from app.api.routes.analysis_runs import apply_confirmation
        event['readinessConfirmation'] = apply_confirmation(session, question.project_id, selection, settings, access)

    session.add(QuestionClarification(
        project_id=question.project_id, question_id=question.id, run_id=parent.id,
        clarification_id=data.clarification_id, question_text=prompt, answer=data.answer, actor_id=access.actor_id,
    ))
    session.add(QuestionEvent(
        project_id=question.project_id, question_id=question.id, actor_id=access.actor_id,
        action='clarification_answered', detail={'runId': str(parent.id), 'clarificationId': str(data.clarification_id)},
    ))
    previous_status = parent.status
    parent.status = 'continued'
    parent.current_stage = 'continued'
    record_run_status(session, parent, previous_status, access.actor_id)
    session.flush()
    return start_question_run(session, question, settings, access, QuestionRunStart(
        adaptive=True, calculation_request=parent.results.get('input', {}).get('calculation_request'),
    ), parent=parent, continuation=event)


def restart_question_run(session, question, run_id, settings, access):
    parent = require_run(session, question, run_id)
    if parent.status not in {'failed', 'partial', 'blocked', 'cancelled', 'awaiting_clarification'}:
        raise HTTPException(409, 'Run cannot be restarted')
    data = parent.results.get('input', {})
    previous_status = parent.status
    parent.status = 'continued'
    parent.current_stage = 'continued'
    record_run_status(session, parent, previous_status, access.actor_id)
    session.flush()
    return start_question_run(session, question, settings, access, QuestionRunStart(
        reason='retry', adaptive=data.get('adaptive', False), calculation_request=data.get('calculation_request'),
    ), parent=parent)


def invalidate_clarification(session, question, clarification_id, access):
    row = session.scalar(list_clarifications(session, question).where(
        QuestionClarification.id == clarification_id,
    ).with_for_update())
    if row is None:
        raise HTTPException(404, 'Question clarification not found')
    if row.still_valid:
        row.still_valid = False
        record_event(session, question, access.actor_id, 'clarification_invalidated', {'clarificationId': str(row.id)})
    return row


def history(session, question):
    runs = list(session.scalars(question_runs(session, question)))
    sources = session.execute(select(AnalysisRunSource, SourceVersion, ProjectFile).join(
        SourceVersion, SourceVersion.id == AnalysisRunSource.source_version_id,
    ).join(ProjectFile, ProjectFile.id == AnalysisRunSource.file_id).where(
        AnalysisRunSource.project_id == question.project_id,
        AnalysisRunSource.run_id.in_([run.id for run in runs]),
        SourceVersion.project_id == question.project_id, SourceVersion.file_id == ProjectFile.id,
        ProjectFile.project_id == question.project_id,
    ).order_by(AnalysisRunSource.captured_at, AnalysisRunSource.id))
    snapshots = {}
    for source, version, file in sources:
        snapshots.setdefault(source.run_id, []).append({
            'fileId': source.file_id,
            'fileName': version.metadata_snapshot.get('originalFilename') or file.original_filename,
            'shortHash': source.sha256[:12],
        })
    return [{'id': run.id, 'status': run.status, 'runReason': run.run_reason, 'previousRunId': run.previous_run_id,
             'createdAt': run.created_at, 'snapshotStatus': run.snapshot_status, 'snapshot': snapshots.get(run.id, [])}
            for run in runs]
