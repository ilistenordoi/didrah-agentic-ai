"""Read-only projections for the strategic question workspace."""

from sqlalchemy import and_, select

from app.models.intelligence import ArtifactEvent, PersistedAlternative, SourceVersion
from app.models.project_file import ProjectFile
from app.models.question import QuestionEvent, StrategicQuestion
from app.models.readiness import ReadinessReport
from app.repositories.questions import list_sources
from app.schemas.project import ProjectRead
from app.services.domains import DOMAINS
from app.services import question_decisions as decisions, question_runs as runs

RUN_STATES = {
    'pending': 'running', 'running': 'running', 'awaiting_clarification': 'blocked',
    'blocked': 'blocked', 'continued': 'blocked', 'cancelled': 'failed',
    'failed': 'failed', 'partial': 'partial', 'awaiting_decision': 'complete', 'completed': 'complete',
}
ACTIVITY_LABELS = {
    'created': 'پرسش ساخته شد', 'updated': 'پرسش ویرایش شد', 'archived': 'پرسش بایگانی شد',
    'analysis_started': 'بررسی آغاز شد', 'decision_recorded': 'تصمیم ثبت شد',
    'source_attached': 'منبع پیوست شد', 'source_detached': 'منبع جدا شد',
    'clarification_answered': 'پاسخ ثبت شد', 'clarification_invalidated': 'اعتبار پاسخ لغو شد',
    'run_status_changed': 'وضعیت بررسی تغییر کرد',
}


def approval_dates(session, artifacts):
    return dict(session.execute(select(ArtifactEvent.version_id, ArtifactEvent.created_at).where(
        ArtifactEvent.version_id.in_([item['id'] for item in artifacts]),
        ArtifactEvent.action == 'approved',
    ).order_by(ArtifactEvent.created_at)).all())


def decision_data(item, title, artifacts, approvals):
    alternatives = item.content.get('alternative')
    label = alternatives.get('title') if isinstance(alternatives, dict) else item.content.get('managerDecision')
    approved = next((artifact for artifact in artifacts if artifact['decisionId'] == item.id
                     and artifact['state'] == 'approved'), None)
    return {
        **item.model_dump(by_alias=True), 'questionTitle': title,
        'choice': {'kind': 'option' if item.alternative_id else 'authored', 'optionId': item.alternative_id, 'label': label},
        'rationale': item.content.get('rationale'), 'decidedBy': item.actor_id, 'decidedAt': item.created_at,
        'evidenceCount': len(item.content.get('evidence') or []),
        'approval': 'approved' if approved else 'pending',
        'approvedAt': approvals.get(approved['id']) if approved else None,
        'version': approved['version'] if approved else None,
    }


def artifact_data(artifacts):
    return [{**item, 'title': item['artifactType'], 'status': item['state'], 'updatedAt': item['createdAt']}
            for item in artifacts]


def open_needs(latest):
    if latest is None or latest.status != 'awaiting_clarification':
        return []
    request = latest.results.get('clarificationRequest') or {}
    prompt = request.get('question') or (latest.results.get('investigation') or {}).get('clarification')
    if not prompt:
        return []
    return [{'id': request.get('id'), 'type': None, 'responseType': request.get('responseType'),
             'prompt': prompt, 'choices': [], 'context': None, 'impact': None,
             'browserSupported': False, 'answer': None}]


def status_label(question, readiness, latest, needs, decision, review):
    if question.status == 'archived':
        return 'بایگانی'
    if latest and latest.status in {'pending', 'running'}:
        label = 'در حال بررسی'
    elif needs:
        label = 'منتظر شما'
    elif latest and latest.status == 'awaiting_decision':
        label = 'آماده تصمیم'
    elif latest and latest.status == 'failed':
        label = 'بررسی کامل نشد'
    elif decision:
        label = 'تأییدشده' if decision['approval'] == 'approved' else 'تصمیم ثبت شد'
    else:
        label = 'آماده بررسی' if readiness.can_start else 'پیش‌نویس · منتظر داده'
    return f'{label} · نیازمند بازبینی' if review.needs_review else label


def question_state(session, question, settings):
    attachments = list_sources(session, question.project_id, question.id)
    ready = runs.readiness(session, question, settings, attachments)
    latest = session.scalar(runs.question_runs(session, question).limit(1))
    artifacts = decisions.list_artifacts(session, question)
    approvals = approval_dates(session, artifacts)
    ledger = [decision_data(item, question.title, artifacts, approvals)
              for item in decisions.list_decisions(session, question)]
    current = next((item for item in ledger if item['isCurrent']), None)
    review = decisions.review(session, question)
    needs = open_needs(latest)
    summary = {
        'id': question.id, 'title': question.title, 'domainId': question.domain_id,
        'stateLabel': status_label(question, ready, latest, needs, current, review),
        'needsYou': len(needs), 'updatedAt': question.updated_at, 'status': question.status,
    }
    return summary, ready, latest, artifacts, ledger, current, review, needs


def project_sources(session, project_id):
    latest = select(SourceVersion.id).where(
        SourceVersion.project_id == project_id, SourceVersion.file_id == ProjectFile.id,
    ).correlate(ProjectFile).order_by(SourceVersion.created_at.desc(), SourceVersion.id.desc()).limit(1).scalar_subquery()
    rows = session.execute(select(ProjectFile, SourceVersion, ReadinessReport.report).outerjoin(
        SourceVersion, SourceVersion.id == latest,
    ).outerjoin(ReadinessReport, and_(
        ReadinessReport.source_version_id == SourceVersion.id,
        ReadinessReport.project_id == project_id, ReadinessReport.file_id == ProjectFile.id,
    )).where(ProjectFile.project_id == project_id).order_by(ProjectFile.uploaded_at.desc(), ProjectFile.id))
    return [{
        'id': file.id, 'fileName': file.original_filename, 'kind': file.file_type, 'processingStatus': file.status,
        'readiness': ('issues' if report.get('status') == 'clarification_required' else 'ready'
                      if report.get('status') == 'qualified' else None) if report else None,
        'detail': report.get('status') if report else None,
        'tables': len(report.get('tables') or []) if report else None, 'rows': None,
        'latestSourceVersion': {'id': version.id, 'sha256': version.sha256, 'createdAt': version.created_at} if version else None,
    } for file, version, report in rows]


def project_workspace(session, project, settings):
    questions = list(session.scalars(select(StrategicQuestion).where(
        StrategicQuestion.project_id == project.id,
    ).order_by(StrategicQuestion.updated_at.desc(), StrategicQuestion.id)))
    summaries, artifacts, ledger = [], [], []
    for question in questions:
        summary, _, _, outputs, records, _, _, _ = question_state(session, question, settings)
        summaries.append(summary)
        artifacts.extend(artifact_data(outputs))
        ledger.extend(records)
    ledger.sort(key=lambda item: item['createdAt'], reverse=True)
    ledger.sort(key=lambda item: not item['isCurrent'])
    artifacts.sort(key=lambda item: item['createdAt'], reverse=True)
    activity = session.scalars(select(QuestionEvent).where(
        QuestionEvent.project_id == project.id,
    ).order_by(QuestionEvent.created_at.desc(), QuestionEvent.id.desc()).limit(20))
    return {
        'project': ProjectRead.model_validate(project).model_dump(by_alias=True),
        'id': project.id, 'name': project.title, 'isSample': False, 'manager': None, 'today': None,
        'domains': [{'id': domain.id, 'name': domain.name_fa, 'availability': 'live'
                     if domain.status == 'reference_mvp' else 'preview', 'contractNote': None}
                    for domain in DOMAINS.values()],
        'questions': summaries, 'decisions': ledger, 'artifacts': artifacts,
        'sources': project_sources(session, project.id),
        'history': [{'id': item['id'], 'day': None, 'date': item['createdAt'], 'kind': 'decision',
                     'title': item['questionTitle'], 'meta': item['choice']['label']}
                    for item in sorted(ledger, key=lambda item: item['createdAt'], reverse=True)],
        'activity': [{'id': event.id, 'at': event.created_at, 'action': event.action,
                      'actorId': event.actor_id, 'questionId': event.question_id,
                      'text': ACTIVITY_LABELS.get(event.action, event.action)} for event in activity],
        'focusQuestionId': next((q.id for q in questions if q.status in {'draft', 'active'}), None),
    }


def stored_findings(response):
    sources = {}
    for item in response.get('evidence') or []:
        identifier = item.get('sourceId')
        if identifier and item.get('fileName'):
            sources[identifier] = {
                'id': identifier, 'fileName': item['fileName'], 'location': item.get('sheetName'),
                'fileId': item.get('fileId'), 'pageNumber': item.get('pageNumber'),
                'startLine': item.get('startLine'), 'endLine': item.get('endLine'),
            }
    findings = []
    evidence_assessment = response.get("evidenceAssessment")
    if isinstance(evidence_assessment, str) and evidence_assessment.strip():
        findings.append({
            "id": "evidence_assessment:0", "kind": "unclassified", "text": [{"t": evidence_assessment}],
            "sources": [], "status": "normal",
        })
    for field in ("inferences", "contradictions"):
        for index, value in enumerate(response.get(field) or []):
            text = value.get("description") if isinstance(value, dict) else value
            if not isinstance(text, str) or not text:
                continue
            references = value.get("sourceIds", []) if isinstance(value, dict) else []
            findings.append({
                "id": f"{field}:{index}", "kind": "unclassified",
                "text": [{"t": text}], "sources": [sources[key] for key in references if key in sources],
                "status": "normal",
            })
    return findings, list(sources.values())


def stored_numbers(response, investigation):
    calculation = response.get('calculationEvidence')
    calculations = [calculation] if isinstance(calculation, dict) else []
    calculations.extend((investigation or {}).get('verifiedCalculations') or [])
    numbers = {}
    for item in calculations:
        if not isinstance(item, dict):
            continue
        identifier = item.get('calculationId') or item.get('executionId')
        values, provenance = item.get('result'), item.get('provenance')
        if not identifier or not isinstance(values, dict) or not isinstance(provenance, dict):
            continue
        source_unit = provenance.get('sourceUnit') or provenance.get('unit')
        result_unit = provenance.get('targetUnit') or source_unit
        units = {
            'percentageChange': 'percent', 'rowCount': 'rows', 'originalValue': source_unit,
            'denominatorTotal': provenance.get('denominatorUnit'), 'totalWeight': provenance.get('denominatorUnit'),
            'ratio': None, 'weightedSum': None,
        }
        entries = [(field, field, value, None) for field, value in values.items()]
        for field in ('baseline', 'comparison'):
            bucket = values.get(field)
            if isinstance(bucket, dict):
                entries.extend((f'{field}.{key}', key, bucket.get(key), bucket.get('value'))
                               for key in ('aggregate', 'rowCount'))
        for index, group in enumerate(values.get('groups') or []):
            if isinstance(group, dict):
                entries.extend((f'groups.{index}.{key}', key, value, group.get('value'))
                               for key, value in group.items() if key != 'value')
        for field, metric, value, group in entries:
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                continue
            key = f'{identifier}:{field}'
            numbers[key] = {'id': key, 'value': value, 'unit': units.get(metric, result_unit),
                            'provenance': provenance, 'calculationId': identifier, 'metric': metric, 'group': group}
    return numbers


def question_workspace(session, question, settings):
    summary, ready, latest, artifacts, _, current, review, needs = question_state(session, question, settings)
    history = runs.history(session, question)
    response = (latest.results.get('response') or {}) if latest else {}
    run = None
    options = []
    if latest:
        limitations = response.get('limitations') or latest.results.get('limitations') or []
        state = RUN_STATES[latest.status]
        if state == 'complete' and limitations:
            state = 'complete_limited'
        run = {'id': latest.id, 'number': len(history), 'startedAt': latest.created_at, 'state': state,
               'status': latest.status, 'events': [], 'limitations': limitations}
        alternatives = session.scalars(select(PersistedAlternative).where(
            PersistedAlternative.project_id == question.project_id, PersistedAlternative.run_id == latest.id,
        ).order_by(PersistedAlternative.ordinal))
        for option in alternatives:
            options.append({
                'id': option.id, 'letter': None, 'title': option.content.get('title'),
                'summary': option.content.get('description'), 'cells': {}, 'content': option.content,
            })
    eligible = question.status != 'archived' and decisions.decision_is_eligible(latest)
    if question.status == 'archived':
        step = {'kind': 'archived'}
    elif run and run['state'] == 'running':
        step = {'kind': 'running'}
    elif needs:
        step = {'kind': 'answer', 'item': needs[0], 'remaining': len(needs)}
    elif eligible:
        step = {'kind': 'compare' if options else 'decide'}
    elif run and latest.status == 'failed':
        step = {'kind': 'failed'}
    elif current:
        step = {'kind': ('approve' if any(item['state'] in {'draft', 'awaiting_review', 'needs_review'}
                                          and item['decisionId'] == current['id'] for item in artifacts)
                         else 'done')}
    else:
        step = {'kind': 'start' if ready.can_start else 'attach_sources'}
    findings, references = stored_findings(response)
    can_start = ready.can_start and runs.active_run_id(session, question.project_id, question.id) is None
    return {
        'question': {**summary, 'status': question.status, 'framing': question.framing,
                     'context': [{'label': key, 'value': value} for key, value in question.framing.items()
                                 if isinstance(value, str)]},
        'run': run, 'needs': needs, 'findings': findings,
        'assumptions': response.get('assumptions') or [], 'missingInformation': response.get('missingInformation') or [],
        'numbers': stored_numbers(response, latest.results.get('investigation') if latest else None),
        'criteria': [], 'options': options, 'decision': current, 'artifacts': artifact_data(artifacts),
        'runHistory': [{**item, 'number': len(history) - index, 'startedAt': item['createdAt'],
                        'summary': item['status']} for index, item in enumerate(history[1:], 1)],
        'evidenceLinks': None, 'evidenceGaps': None, 'chat': [],
        'sourcePreview': None, 'briefSources': references,
        'nextStep': step, 'decisionEligibility': {'eligible': eligible, 'reason': None if eligible else (
            'پرسش بایگانی شده است.' if question.status == 'archived' else 'اجرای آماده برای ثبت تصمیم وجود ندارد.'
        )}, 'canStart': can_start, 'review': review.model_dump(by_alias=True), 'readiness': ready.model_dump(by_alias=True),
    }
