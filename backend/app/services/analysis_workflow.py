from time import monotonic
from uuid import uuid5
"""Persistent adapter around the existing bounded Brand Strategy workflow."""
from fastapi import HTTPException
from app.core.access import require_scoped_project
from app.repositories.analysis_runs import create_run, transition, RunStopped
from app.services.domains import DOMAINS
from app.services.strategy_consultation import consult, InvalidConsultation, CalculationDatasetNotFound
from app.services.llm_provider import InvalidProviderResponse, ProviderUnavailable
from app.schemas.strategy import StrategyConsultationRead
from app.services.analytical_tools import ExecutionBudget, BudgetExceeded, dispatch, run_sources
from app.models.intelligence import PersistedAlternative
from app.services.investigation import investigate, summarize_sufficiency, bounded


def execute_run(session, project_id, request, settings, access, *, continuation=None, prepared_run=None):
    started = monotonic()
    project = require_scoped_project(session, project_id, access)
    domain = DOMAINS.get(request.domain_id)
    if domain is None:
        raise HTTPException(422, 'Unknown strategic domain')
    if prepared_run is not None and (prepared_run.project_id != project_id or prepared_run.question_id is None
                                     or prepared_run.domain_id != domain.id):
        raise HTTPException(409, 'Prepared run does not match the strategic question')
    if prepared_run is None and domain.project_path != project.strategy_path:
        raise HTTPException(409, 'Strategic domain does not match project')
    if domain.status != 'reference_mvp':
        raise HTTPException(409, 'Strategic domain workflow is not implemented')
    initial = {'continuation': continuation} if continuation else {}
    run = prepared_run if prepared_run is not None else (create_run(session, project_id, domain.id, request.question, initial)
           if continuation else create_run(session, project_id, domain.id, request.question))
    question_context = run.results['questionContext'] if prepared_run is not None else None
    scope = ({'allowed_file_ids': {source.file_id for source in run_sources(session, run)}}
             if prepared_run is not None else {})
    if question_context:
        initial['questionContext'] = question_context
        initial['limitations'] = [item['impact'] for item in question_context['missingEvidence']]
    manager_context = question_context.get('clarificationAnswers', []) if question_context else continuation
    snapshot = {**initial, 'provider': settings.llm_provider, 'model': settings.apinex_model if settings.llm_provider == 'apinex' else settings.llm_model, 'workflow_version': 'brand-adaptive-v1' if request.adaptive else 'brand-stages-v1',
                'input': request.model_dump(mode='json'), 'approval_status': 'not_approved'}
    transition(session, run, 'running', 'evidence_preparation', results=snapshot)

    def checkpoint(stage, data):
        nonlocal snapshot
        snapshot = {**snapshot, **data, 'executionMetrics': execution_metrics()}
        transition(session, run, 'running', stage, results=snapshot)

    budget = ExecutionBudget(settings)
    reused = {}
    tool_calls = 0

    def execution_metrics():
        return {'providerCalls': budget.provider_calls, 'toolAttempts': tool_calls,
                'iterations': budget.iterations, 'elapsedMs': round((monotonic() - started) * 1000)}

    def execute(tool_id, arguments):
        nonlocal tool_calls
        session.refresh(run)
        if run.status == 'cancelled' or run.error_code == 'interrupted':
            raise RunStopped()
        tool_calls += 1
        return dispatch(session, run, tool_id, arguments, settings, access, budget, **scope)

    def tool_executor(tool_id, arguments):
        cached = reused.get(tool_id)
        if cached is None:
            execution = execute(tool_id, arguments)
            if execution.status != 'succeeded':
                raise BudgetExceeded(execution.error_code or 'tool_failed')
            cached = execution.result['output']
        if tool_id != 'evidence.search':
            return cached
        # Promote follow-up retrieval to normal citation candidates and deduplicate by real IDs.
        merged = dict(cached)
        for key, identity in (('documents', 'segment_id'), ('structured_data', 'dataset_id')):
            seen = set()
            matches = []
            for source in [cached, *reused.get('follow_up', [])]:
                for item in source.get(key, []):
                    if item[identity] not in seen:
                        matches.append(item)
                        seen.add(item[identity])
            merged[key] = matches[:10]
        return merged

    def before_provider(reserve=0):
        session.refresh(run)
        if run.status == 'cancelled' or run.error_code == 'interrupted':
            raise RunStopped()
        if reserve and (budget.provider_calls + reserve >= settings.max_run_provider_calls
                        or budget.iterations + reserve >= settings.max_run_iterations):
            raise BudgetExceeded("provider_retry_budget")
        budget.provider()

    try:
        extra = {}
        if request.adaptive:
            investigation, reused = investigate(
                request.question, domain, settings, budget, before_provider, execute, checkpoint,
                manager_context=manager_context)
            sufficiency = summarize_sufficiency(domain, investigation)
            checkpoint('evidence_sufficiency', {'sufficiency': sufficiency})
            if investigation['clarification']:
                blocker = next((step for step in reversed(investigation['steps'])
                                if step.get('code') == 'readiness_blocked' and step.get('executionId')), None)
                clarification = {
                    'id': str(uuid5(run.id, 'clarification')), 'originRunId': str(run.id),
                    'question': investigation['clarification'], 'responseType': 'manager_context',
                    'status': 'open', 'unresolvedToolOutcomes': sufficiency['unresolvedToolOutcomes'],
                    'affectedToolExecutionId': blocker['executionId'] if blocker else None,
                }
                checkpoint('clarification', {'clarificationRequest': clarification})
                return transition(session, run, 'awaiting_clarification', 'investigation', results=snapshot)
            extra['investigation_context'] = {
                'sufficiency': sufficiency,
                'managerContext': manager_context,
                'claimReviews': bounded(investigation['claimReviews'], 6000),
                'toolCalculations': bounded(investigation['verifiedCalculations'], 12000),
            }
        if question_context:
            extra.update(scope, question_context=question_context)
        result = consult(session, project_id, request.question, settings,
                         request.calculation_request, checkpoint=checkpoint, tool_executor=tool_executor,
                         provider_budget=before_provider, provider_retry_budget=before_provider, **extra)
    except RunStopped:
        session.rollback()
        session.refresh(run)
        return run
    except BudgetExceeded as exc:
        return transition(session, run, 'partial' if 'assessment' in snapshot else 'blocked', 'stopped', results={**snapshot, 'executionMetrics': execution_metrics()}, error_code=str(exc))
    except (ProviderUnavailable, InvalidProviderResponse, InvalidConsultation, CalculationDatasetNotFound) as exc:
        # Never persist raw exceptions: they may contain provider or request content.
        code = {ProviderUnavailable: 'provider_unavailable', InvalidProviderResponse: 'invalid_provider_response',
                InvalidConsultation: 'invalid_consultation', CalculationDatasetNotFound: 'dataset_not_found'}[type(exc)]
        return transition(session, run, 'failed', 'stopped', results={**snapshot, 'executionMetrics': execution_metrics()}, error_code=code)
    snapshot = {**snapshot, 'executionMetrics': execution_metrics(), 'response': result.model_dump(mode='json', by_alias=True)}
    if isinstance(result, StrategyConsultationRead):
        status = 'awaiting_decision' if result.completeness_status == 'complete' else 'partial'
        deterministic = snapshot.get('context', {}).get('deterministic_analysis', {})
        target = deterministic.get('requested_value_column')
        computations = snapshot.get('investigation', {}).get('verifiedCalculations', [])
        resolved_measure = target and any(
            item.get('provenance', {}).get('valueColumn') == target
            and item.get('provenance', {}).get('operation') != 'row_count'
            for item in computations
        )
        if (request.adaptive and result.calculation_status == 'needs_clarification'
                and deterministic.get('calculation_error_code') == 'readiness_blocked'
                and not resolved_measure):
            question = ('برای تکمیل محاسبه، کدام منبع و تعریف شاخص معتبر است؟ '
                        'لطفاً تعریف، واحد یا تفسیر جدول را بر اساس پیام محاسبه تأیید کنید.')
            snapshot['investigation'] = {**snapshot.get('investigation', {}),
                                         'clarification': question}
            snapshot['clarificationRequest'] = {
                'id': str(uuid5(run.id, 'clarification')), 'originRunId': str(run.id),
                'question': question, 'responseType': 'manager_context', 'status': 'open',
                'unresolvedToolOutcomes': ['readiness_blocked'],
            }
            status = 'awaiting_clarification'

    else:
        status = 'awaiting_clarification' if result.status == 'needs_clarification' else 'blocked'
    if isinstance(result, StrategyConsultationRead):
        for ordinal, alternative in enumerate(result.alternatives):
            session.add(PersistedAlternative(project_id=project_id,run_id=run.id,ordinal=ordinal,
                                             content=alternative.model_dump(mode='json',by_alias=True)))
    try:
        return transition(session, run, status, 'returned', results=snapshot)
    except RunStopped:
        session.rollback()
        session.refresh(run)
        return run
