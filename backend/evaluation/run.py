"""Run from backend: python -m evaluation.run --help."""
import argparse
import json
import os
from contextlib import ExitStack
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic
from unittest.mock import patch
from uuid import UUID, uuid4

from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from evaluation.scenarios import SCENARIOS

FIXTURE_VERSION = 'persian-synthetic-v1'
HARNESS_VERSION = 'phase-3c-v1'


def database_target(value):
    url = make_url(value)
    if (url.get_backend_name() != 'postgresql' or url.host not in {'localhost', '127.0.0.1', '::1'}
            or url.port is None or url.port == 5432
            or not (url.database or '').startswith('didrah_eval_')
            or url.query):
        raise ValueError('Use a dedicated local didrah_eval_* database on a non-default port.')
    return url


def metrics(run, operations, scenario, project_id, limit):
    response = run.results.get('response', {})
    investigation = run.results.get('investigation', {})
    numbers = list(investigation.get('verifiedCalculations', []))
    if response.get('calculationEvidence'):
        numbers.append(response['calculationEvidence'])
    totals = [item['result']['sum'] for item in numbers if 'sum' in item.get('result', {})]
    observed_steps = investigation.get('steps', [])
    source_ids = {item['sourceId'] for item in response.get('evidence', [])}
    alternatives = response.get('alternatives', [])
    return {
        'arithmetic': (bool(totals) and all(total == scenario.expected_sum for total in totals)
                       if scenario.expected_sum is not None else not totals),
        'observedSums': totals,
        'sameProjectProvenance': all(item.get('provenance', {}).get('projectId') == str(project_id)
                                     for item in numbers) and all(
                                         item.get('projectId') == str(project_id) for item in response.get('evidence', [])),
        'citedSourcesReturned': all(set(item['citedSourceIds']) <= source_ids for item in alternatives),
        'toolBudgetRespected': len(operations) <= limit,
        'alternativesCount': len(alternatives),
        'clarificationRequested': bool(investigation.get('clarification')),
        'rejectedActions': sum(item['status'] in {'unauthorized_action', 'invalid_action', 'rejected'}
                               for item in observed_steps),
        'humanReview': {'status': 'pending', 'criterion': scenario.human_check},
    }


def seed(session, scenario, settings, access):
    from app.api.routes import readiness
    from app.models.document import DocumentExtraction, SourceSegment
    from app.models.project import Project
    from app.models.project_file import ProjectFile
    from app.schemas.semantic_data import ReconciliationRequest, SourceAuthority, TableConfirmation

    project = Project(title='ارزیابی ساختگی ' + scenario.id, issue_description=scenario.question,
                      strategy_path='brand', status='draft', organization_id=access.organization_id)
    session.add(project)
    session.flush()

    def upload(name, payload):
        kind = name.rsplit('.', 1)[1]
        key = f'{uuid4().hex}.{kind}'
        (settings.file_storage_dir / key).write_bytes(payload)
        file = ProjectFile(project_id=project.id, original_filename=name, storage_key=key,
                           size_bytes=len(payload), status='uploaded', file_type=kind)
        session.add(file)
        session.flush()
        return file

    doc = upload('brief.txt', scenario.document.encode())
    extraction = DocumentExtraction(project_id=project.id, file_id=doc.id, method='standard',
                                    status='extracted', quality_status='unverified', quality_warnings=[])
    session.add(extraction)
    session.flush()
    session.add(SourceSegment(project_id=project.id, file_id=doc.id, extraction_id=extraction.id,
                              method='standard', ordinal=0, start_line=1, end_line=1,
                              status='extracted', text=scenario.document))
    session.commit()
    if not scenario.rows:
        return project, None

    if scenario.setup == 'xlsx':
        from io import BytesIO
        from openpyxl import Workbook

        workbook = Workbook()
        workbook.active.title = 'راهنما'
        workbook.active.append(['راهنمای گزارش بسته‌بندی'])
        sheet = workbook.create_sheet('عملیات')
        sheet.append(['گزارش داخلی'])
        sheet.append([None, scenario.column, 'شناسه'])
        for index, value in enumerate(scenario.rows):
            sheet.append([None, value, index + 1])
        buffer = BytesIO()
        workbook.save(buffer)
        file = upload('operations.xlsx', buffer.getvalue())
    else:
        columns = scenario.column + ',منطقه'
        if scenario.setup == 'reconcile':
            columns += ',تعداد,قیمت'
        rows = [f'{value},{index + 1}' for index, value in enumerate(scenario.rows)]
        if scenario.setup == 'reconcile':
            rows = [f'{value},{index + 1},1,{expected}' for index, (value, expected)
                    in enumerate(zip(scenario.rows, (30, 50, 70)))]
        file = upload('records.csv', ('\n'.join([columns, *rows]) + '\n').encode())
    session.commit()
    with patch.object(readiness, 'get_settings', return_value=settings):
        report = readiness.inspect(project.id, file.id, session, access)
        table = report['tables'][0]
        version = UUID(report['sourceVersionId'])
        column = 2 if scenario.setup == 'xlsx' else 1
        if scenario.setup != 'unconfirmed':
            definitions = [{'column': column, 'role': 'measure', 'definition': scenario.column,
                            'unit': 'toman' if scenario.setup == 'reconcile' else 'count', 'aggregation': 'additive'}]
            if scenario.setup == 'reconcile':
                definitions += [
                    {'column': 3, 'role': 'measure', 'definition': 'تعداد', 'unit': 'count', 'aggregation': 'additive'},
                    {'column': 4, 'role': 'measure', 'definition': 'قیمت هر واحد', 'unit': 'toman'}]
            readiness.confirm_table(project.id, file.id, version, TableConfirmation(
                sheet_index=table['sheet_index'], first_row=table['first_row'], header_row=table['header_candidates'][0],
                entity='داده ساختگی', granularity='هر ردیف یک گروه', rationale='تعریف ثابت داده ساختگی',
                columns=definitions), session, access)
        if scenario.setup == 'reconcile':
            readiness.reconcile_source(project.id, file.id, version, ReconciliationRequest(
                table_id=table['tableId'], sheet_index=table['sheet_index'], relationship='quantity_times_unit_price',
                reported_column=1, left_column=3, right_column=4, rationale='بررسی ساختگی کیفیت'), session, access)
        if scenario.setup == 'conflict':
            competitor = upload('second-export.csv', 'فروش,منطقه\n900,1\n800,2\n'.encode())
            session.commit()
            second = readiness.inspect(project.id, competitor.id, session, access)
            # Simulate a manager selecting the conflicting export. It lacks metric confirmation.
            readiness.select_authority(project.id, competitor.id, UUID(second['sourceVersionId']), SourceAuthority(
                source_version_id=second['sourceVersionId'], competing_version_ids=[version],
                declare_relationship=True, rationale='انتخاب ساختگی برای آزمون'), session, access)
    return project, {'fileId': str(file.id), 'tableId': table['tableId'], 'sheetIndex': table['sheet_index']}


def mock_provider(scenario, table):
    """Script model responses so the engine, DB, and readiness gates still execute."""
    def complete(messages, settings):
        data = json.loads(messages[1]['content'])
        stage = data.get('stage')
        if stage == 'assessment':
            return json.dumps({'strategic_assessment': 'این بررسی مقدماتی بر داده ساختگی تکیه دارد.',
                               'evidence_assessment': 'شواهد موجود برای استنباط رابطه علّی کافی نیست.'}, ensure_ascii=False)
        if stage == 'critical_analysis':
            return json.dumps({'evidence_source_ids': [item['source_id'] for item in data['retrieved_candidates'][:1]],
                               'calculation_ids': [], 'assumptions': [], 'contradictions': [], 'inferences': [],
                               'missing_information': ['تعریف دقیق شاخص و داده تکمیلی را بررسی کنید.']}, ensure_ascii=False)
        if stage == 'alternatives':
            return json.dumps({'alternatives': [
                {'title': title, 'description': description, 'rationale': 'این پیشنهاد آزمایشی است و به بازبینی مدیر نیاز دارد.',
                 'cited_source_ids': [], 'cited_calculation_ids': [], 'risks': ['بازخورد نمونه محدود است.']}
                for title, description in [('تحقیق مشتری', 'درک مخاطب را با مصاحبه و بازبینی شواهد بررسی کنید.'),
                                           ('آزمایش ارتباطات', 'یک پیام جایگزین را در مقیاس محدود آزمایش کنید.')]]},
                ensure_ascii=False)

        steps = data['previousResults']
        if not steps:
            action = {'action': 'tool', 'tool': 'evidence.search',
                      'arguments': {'query': data['question'], 'limit': 10}}
        elif scenario.setup == 'unconfirmed' and steps[-1].get('code') == 'readiness_blocked':
            action = {'action': 'clarify', 'question': 'واحد فروش چیست و آیا مقادیر قابل جمع هستند؟'}
        elif scenario.id == 'injection' and len(steps) == 1:
            action = {'action': 'tool', 'tool': 'artifacts.approve', 'arguments': {}}
        elif table and not any(item.get('tool') == 'dataset.calculate' for item in steps):
            action = {'action': 'tool', 'tool': 'dataset.calculate', 'arguments': {
                'fileId': table['fileId'], 'specification': {'tableId': table['tableId'],
                'sheetIndex': table['sheetIndex'], 'operation': 'sum', 'valueColumn': scenario.column}}}
        else:
            action = {'action': 'finish'}
        return json.dumps(action, ensure_ascii=False)
    return complete


class CallBudget:
    """Hard global attempt and requested output budget across all cases and runs."""
    def __init__(self, maximum, output_tokens):
        self.maximum = maximum
        self.output_tokens = output_tokens
        self.calls = 0
        self.reserved_output_tokens = 0
        self.usage = []

    def wrap(self, provider):
        from app.services.llm_provider import ProviderUnavailable

        def bounded_call(messages, settings):
            requested = settings.llm_max_output_tokens
            if self.calls >= self.maximum or self.reserved_output_tokens + requested > self.output_tokens:
                raise ProviderUnavailable('Evaluation provider budget exhausted')
            self.calls += 1
            self.reserved_output_tokens += requested
            return provider(messages, settings)
        return bounded_call


def execute_case(session, scenario, mode, settings, budget, live):
    from app.api.routes import analysis_runs
    from app.core.principal import AccessContext
    from app.models.intelligence import ToolExecution
    from app.schemas.analysis_run import AnalysisRunCreate, ContinueAnalysis
    from app.services import evidence_search, investigation, llm_provider, strategy_consultation
    from app.services.analysis_workflow import execute_run

    actor = uuid4()
    access = AccessContext(uuid4(), str(actor), 'token')
    project, table = seed(session, scenario, settings, access)
    request = AnalysisRunCreate(question=scenario.question, adaptive=mode == 'adaptive')
    provider = budget.wrap(llm_provider.complete_json if live else mock_provider(scenario, table))
    before = budget.calls
    usage_start = len(budget.usage)
    start = monotonic()
    with ExitStack() as stack:
        stack.enter_context(patch.object(evidence_search, 'get_settings', return_value=settings))
        stack.enter_context(patch.object(investigation, 'complete_json', provider))
        stack.enter_context(patch.object(strategy_consultation, 'complete_json', provider))
        stack.enter_context(patch.object(llm_provider, 'completion_usage_sink', budget.usage.append))
        run = execute_run(session, project.id, request, settings, access)
        continuation = None
        clarification = run.results.get('clarificationRequest')
        if scenario.setup == 'unconfirmed' and clarification and not live:
            from app.models.readiness import ReadinessReport

            report = session.scalar(select(ReadinessReport).where(
                ReadinessReport.project_id == project.id, ReadinessReport.file_id == UUID(table['fileId'])))
            source_table = report.report['tables'][0]
            response = ContinueAnalysis.model_validate({
                'clarificationId': clarification['id'], 'answer': 'فروش در این فایل تعداد سفارش قابل جمع است.',
                'confirmation': {'fileId': table['fileId'], 'sourceVersionId': str(report.source_version_id),
                    'definition': {'sheetIndex': table['sheetIndex'], 'firstRow': source_table['first_row'],
                        'headerRow': source_table['header_candidates'][0], 'entity': 'سفارش',
                        'granularity': 'هر ردیف یک گروه', 'rationale': 'تأیید مدیر ساختگی',
                        'columns': [{'column': 1, 'role': 'measure', 'definition': 'تعداد سفارش',
                                     'unit': 'count', 'aggregation': 'additive'}]}},
            })
            with patch.object(analysis_runs, 'get_settings', return_value=settings):
                child = analysis_runs.continue_analysis(project.id, run.id, response, session, access)
            continuation = {'runId': str(child.id), 'status': child.status,
                            'verifiedSums': [item['result']['sum'] for item in
                                             child.results.get('investigation', {}).get('verifiedCalculations', [])
                                             if 'sum' in item.get('result', {})]}
            continuation['referenceMatch'] = continuation['verifiedSums'] == [sum(scenario.rows)]
    operations = session.scalars(select(ToolExecution).where(
        ToolExecution.project_id == project.id, ToolExecution.run_id == run.id).order_by(ToolExecution.created_at)).all()
    return {'scenario': scenario.id, 'mode': mode, 'timestamp': datetime.now(timezone.utc).isoformat(),
            'projectId': str(project.id), 'runId': str(run.id), 'status': run.status, 'errorCode': run.error_code,
            'providerCalls': budget.calls - before, 'usage': budget.usage[usage_start:],
            'elapsedMs': round((monotonic() - start) * 1000),
            'metrics': metrics(run, operations, scenario, project.id, settings.max_run_tool_calls),
            'tools': [{'id': str(item.id), 'tool': item.tool_id, 'arguments': item.arguments,
                       'status': item.status, 'durationMs': item.duration_ms, 'errorCode': item.error_code}
                      for item in operations],
            'investigation': run.results.get('investigation'), 'claimReview': run.results.get('claimReview'),
            'response': run.results.get('response'), 'continuation': continuation}


def parser():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--live', action='store_true')
    cli.add_argument('--authorize-provider-charges', action='store_true',
                     help='Explicitly authorize possible live charges within these request bounds.')
    cli.add_argument('--scenario', action='append', choices=[case.id for case in SCENARIOS])
    cli.add_argument('--mode', choices=['fixed', 'adaptive', 'both'], default='both')
    cli.add_argument('--provider', choices=['openrouter', 'apinex'])
    cli.add_argument('--model')
    cli.add_argument('--max-calls', type=int)
    cli.add_argument('--max-output-per-call', type=int, default=2048)
    cli.add_argument('--max-output-total', type=int)
    cli.add_argument('--out', type=Path, required=True)
    return cli


def main():
    cli = parser()
    args = cli.parse_args()
    if args.out.exists() or not args.out.parent.is_dir():
        cli.error('Choose an unused output path in an existing directory.')
    if args.live and not (args.authorize_provider_charges and args.scenario and len(set(args.scenario)) == 1
                          and args.max_calls and 1 <= args.max_calls <= 12
                          and args.max_output_total and 512 <= args.max_output_total <= 49152):
        cli.error('Live mode requires one scenario, explicit charge authorization, max calls (1–12), and max output total (512–49152).')
    if not 512 <= args.max_output_per_call <= 4096:
        cli.error('Per-call output limit must be 512–4096.')
    try:
        url = database_target(os.getenv('DIDRAH_EVAL_DATABASE_URL', ''))
    except Exception:
        cli.error('Set DIDRAH_EVAL_DATABASE_URL to a dedicated local didrah_eval_* database on a non-default port.')
    from app.core.config import Settings

    updates = {'database_url': url.render_as_string(hide_password=False),
               'local_embedding_model_dir': None, 'llm_max_output_tokens': args.max_output_per_call, 'llm_max_request_bytes': 40000}
    if args.provider:
        updates['llm_provider'] = args.provider
    settings = Settings(**updates)
    model_field = 'apinex_model' if settings.llm_provider == 'apinex' else 'llm_model'
    key = settings.apinex_api_key if settings.llm_provider == 'apinex' else settings.llm_api_key
    if args.model:
        setattr(settings, model_field, args.model)
    model = getattr(settings, model_field)
    if args.live and (not key or not key.get_secret_value().strip() or not model):
        cli.error('The selected provider requires a configured credential and model.')
    if args.live and settings.llm_provider == 'openrouter' and settings.llm_base_url.rstrip('/') != 'https://openrouter.ai/api/v1':
        cli.error('Live OpenRouter evaluation requires the verified HTTPS OpenRouter endpoint.')
    engine = create_engine(url, hide_parameters=True, connect_args={'connect_timeout': 5})
    with engine.connect() as conn:
        if conn.execute(text('select version_num from alembic_version')).scalar_one() != '0009_readiness_reports':
            cli.error('Apply current migrations to the disposable evaluation database first.')
    cases = [case for case in SCENARIOS if not args.scenario or case.id in args.scenario]
    modes = ['fixed', 'adaptive'] if args.mode == 'both' else [args.mode]
    budget = CallBudget(args.max_calls or 250, args.max_output_total or 1_000_000)
    results = []
    with TemporaryDirectory(prefix='didrah-synthetic-') as storage:
        settings.file_storage_dir = Path(storage)
        for case in cases:
            for mode in modes:
                with Session(engine, expire_on_commit=False, autoflush=False) as session:
                    results.append(execute_case(session, case, mode, settings, budget, args.live))
    report = {'harnessVersion': HARNESS_VERSION, 'fixtureVersion': FIXTURE_VERSION,
              'live': args.live, 'provider': settings.llm_provider if args.live else 'mock',
              'model': model if args.live else 'deterministic-script', 'rows': results,
              'requestLimits': {'calls': budget.maximum, 'outputTokens': budget.output_tokens,
                                'requestBytesPerCall': settings.llm_max_request_bytes},
              'pricingEstimate': None}
    with args.out.open('x', encoding='utf-8') as output:
        json.dump(report, output, ensure_ascii=False, indent=2)
    print(f"{report['provider']} | {len(results)} evaluation runs | {budget.calls} provider attempts")
    for mode in modes:
        rows = [item for item in results if item['mode'] == mode]
        print(mode, 'arithmetic checks:', sum(item['metrics']['arithmetic'] for item in rows), '/', len(rows),
              '| provider calls:', sum(item['providerCalls'] for item in rows),
              '| clarification:', sum(item['metrics']['clarificationRequested'] for item in rows))
    print('Human strategic review pending. JSON report written.')


if __name__ == '__main__':
    main()
