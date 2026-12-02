from app.services.question_calculation import prefer_discovered_contexts
"""Allowlisted, typed tools; callers cannot supply project IDs, code, paths or URLs."""
import hashlib
import json
import time
from types import SimpleNamespace
from app.repositories.project_files import get_project_file
from dataclasses import dataclass
from uuid import UUID
from pydantic import ConfigDict, Field, ValidationError
from sqlalchemy import select
from fastapi import HTTPException
from app.core.access import require_scoped_project
from app.models.analysis_run import AnalysisRun
from app.models.intelligence import ToolExecution
from app.models.question import AnalysisRunSource
from app.models.project_file import ProjectFile
from app.services.dataset_processing import original_path
from app.services.semantic_readiness import source_digest
from app.schemas.intelligence import StrictInput
from app.schemas.evidence_readiness import ReadinessFinding
from app.schemas.data_analysis import AnalysisRequest, AnalysisRead
from app.schemas.project import EvidenceSearchRead
from app.schemas.question_calculation import QuestionCalculationRequest, QuestionCalculationRead
from app.services.evidence_search import search_project
from app.services.question_calculation import project_dataset_contexts, plan_and_execute
from app.services.data_analysis import analyze_dataset, AnalysisError
from app.services.evidence_versions import snapshot_source

class SearchInput(StrictInput):
    query: str = Field(min_length=1, max_length=2000)
    limit: int = Field(default=10, ge=1, le=25)
class DatasetInput(StrictInput):
    file_id: UUID | None = None
class ToolAnalysisRequest(AnalysisRequest):
    model_config = ConfigDict(extra='forbid')

class CalculationInput(StrictInput):
    file_id: UUID
    specification: ToolAnalysisRequest = Field(description="For discovered tables pass the exact tableId and sheetIndex from tables.discover. A fileId does not identify a table.")
class PlannedInput(QuestionCalculationRequest):
    pass

class DatasetInspection(StrictInput):
    file_id: UUID
    dataset_id: UUID
    sheet_index: int
    columns: list[dict]
    row_count: int
    findings: list[ReadinessFinding]
    semantic_readiness: str

class DatasetInspectionRead(StrictInput):
    datasets: list[DatasetInspection]

class TableCatalogRead(StrictInput):
    tables: list[dict]
    truncated: bool


TOOLS = {
    'tables.discover': (DatasetInput, 'Scoped inspected tables with source versions and confirmed definitions', TableCatalogRead),
    'evidence.search': (SearchInput, 'Lexical project evidence; unverified claims', EvidenceSearchRead),
    'datasets.inspect': (DatasetInput, 'Processed schemas and structural readiness findings', DatasetInspectionRead),
    'dataset.calculate': (CalculationInput, 'Bounded deterministic row counts, aggregations and comparisons', AnalysisRead),
    'question.calculate': (PlannedInput, 'Conservative deterministic question planner', QuestionCalculationRead),
}

class BudgetExceeded(Exception):
    pass

@dataclass
class ExecutionBudget:
    settings: object
    provider_calls: int = 0
    iterations: int = 0
    def provider(self):
        if self.provider_calls >= self.settings.max_run_provider_calls:
            raise BudgetExceeded('provider_call_budget')
        self.step()
        self.provider_calls += 1
    def step(self):
        if self.iterations >= self.settings.max_run_iterations:
            raise BudgetExceeded('iteration_budget')
        self.iterations += 1


def run_sources(session, run):
    return list(session.scalars(select(AnalysisRunSource).where(
        AnalysisRunSource.project_id == run.project_id, AnalysisRunSource.run_id == run.id,
    )))


def dispatch(session, run, tool_id, arguments, settings, access, budget=None, *, allowed_file_ids=None):
    require_scoped_project(session, run.project_id, access)
    # Serialize tool admission against cancellation and competing tool requests.
    locked = session.scalar(select(AnalysisRun).where(AnalysisRun.id == run.id, AnalysisRun.project_id == run.project_id).with_for_update())
    if locked is None or locked.status != 'running':
        raise HTTPException(409, 'Tools require a running analysis')
    if tool_id not in TOOLS:
        raise HTTPException(422, 'Tool is not permitted')
    try:
        data = TOOLS[tool_id][0].model_validate(arguments)
    except ValidationError:
        raise HTTPException(422, 'Invalid tool arguments') from None
    encoded = data.model_dump(mode='json', by_alias=True)
    fingerprint = hashlib.sha256(json.dumps([tool_id,encoded],sort_keys=True).encode()).hexdigest()
    executions = list(session.scalars(select(ToolExecution).where(ToolExecution.run_id == run.id, ToolExecution.project_id == run.project_id)).all())
    if len(executions) >= settings.max_run_tool_calls:
        raise BudgetExceeded('tool_call_budget')
    if any(item.fingerprint == fingerprint for item in executions):
        raise BudgetExceeded('repeated_operation')
    if budget: budget.step()
    record = ToolExecution(project_id=run.project_id,run_id=run.id,tool_id=tool_id,
                           fingerprint=fingerprint,arguments=encoded,status='running',result={})
    session.add(record)
    session.commit()
    started = time.monotonic()
    try:
        captures = None
        if locked.question_id is not None:
            captures = {source.file_id: source for source in run_sources(session, locked)}
            captured_ids = set(captures)
            allowed_file_ids = captured_ids if allowed_file_ids is None else captured_ids & allowed_file_ids
        if allowed_file_ids is not None:
            requested_file = getattr(data, 'file_id', None)
            if requested_file is not None and requested_file not in allowed_file_ids:
                raise HTTPException(404, 'File is outside the analysis snapshot')
            if captures is not None:
                candidates = {requested_file} if requested_file is not None else allowed_file_ids
                files = list(session.scalars(select(ProjectFile).where(
                    ProjectFile.project_id == run.project_id, ProjectFile.id.in_(candidates),
                )))
                if len(files) != len(candidates) or any(
                    source_digest(original_path(file.storage_key, file.file_type, settings),
                                  settings.max_upload_size_bytes) != captures[file.id].sha256
                    for file in files
                ):
                    raise HTTPException(409, 'Analysis snapshot source has changed')
        scope = {} if allowed_file_ids is None else {'allowed_file_ids': allowed_file_ids}

        def capture(file_id):
            source = (captures[file_id] if captures is not None
                      else snapshot_source(session, run.project_id, file_id, settings, access))
            version_id = source.source_version_id if captures is not None else source.id
            return {'id': str(version_id), 'fileId': str(file_id), 'sha256': source.sha256}

        versions = []
        if tool_id == 'tables.discover':
            from itertools import islice
            from app.services.planning_catalog import catalog_tables
            tables = list(islice(catalog_tables(session, run.project_id, settings, data.file_id, **scope), 13))
            if data.file_id and not tables:
                raise HTTPException(404, 'Inspected table not found')
            result = {'tables': [
                {'fileId': str(file.id), 'fileName': file.original_filename,
                 'sourceVersionId': str(table.source_version_id), 'tableId': str(table.id),
                 'sheetIndex': table.sheet_index, 'sheetName': table.sheet_name,
                 'headerRow': table.header, 'firstRow': table.first_row, 'lastRow': table.last_row,
                 'columns': table.columns[:40], 'definitions': table.definitions[:40],
                 'findings': table.findings, 'authority': table.authority_events,
                 'reconciliation': table.reconciliation}
                for file, table in tables[:12]], 'truncated': len(tables) > 12}
        elif tool_id == 'evidence.search':
            raw = search_project(session,run.project_id,data.query,data.limit, **scope)
            result = EvidenceSearchRead.model_validate(raw).model_dump(mode='json',by_alias=False)
            ids = {UUID(str(item['file_id'])) for item in [*raw['documents'], *raw['structured_data']]}
            for file_id in ids:
                versions.append(capture(file_id))
        else:
            contexts = project_dataset_contexts(session,run.project_id, **scope)
            if tool_id == 'question.calculate':
                contexts = prefer_discovered_contexts(session, run.project_id, settings, contexts, data.file_id, **scope)
            if tool_id == 'dataset.calculate' and data.specification.table_id:
                file = get_project_file(session, run.project_id, data.file_id)
                if file is None:
                    raise HTTPException(404, 'File not found')
                from app.services.question_calculation import DatasetContext
                contexts = [DatasetContext(file=file, dataset=SimpleNamespace(
                    project_id=run.project_id, file_id=file.id, sheet_index=data.specification.sheet_index))]
            if tool_id == 'dataset.calculate' and not data.specification.table_id:
                matching_file = get_project_file(session, run.project_id, data.file_id)
                if matching_file and not any(context.file.id == data.file_id for context in contexts):
                    from app.services.planning_catalog import catalog_tables

                    if next(catalog_tables(session, run.project_id, settings, data.file_id, **scope), None):
                        record.status = 'failed'
                        record.error_code = 'missing_table_id'
                        record.result = {'reason': 'از شناسه دقیق جدول و شماره برگه در فهرست جدول‌های همین فایل استفاده کنید.'}
                        record.duration_ms = int((time.monotonic() - started) * 1000)
                        session.commit()
                        return record
            if data.file_id:
                contexts = [item for item in contexts if item.file.id == data.file_id]
                if not contexts: raise HTTPException(404,'Processed dataset file not found')
            if tool_id == 'datasets.inspect':
                result = {'datasets':[{'fileId':str(c.file.id),'datasetId':str(c.dataset.id), 'sheetIndex':c.dataset.sheet_index,
                    'columns':c.dataset.columns,'rowCount':c.dataset.row_count,
                    'findings':[ReadinessFinding(severity='warning',category='structural_anomaly',detail=v).model_dump() for v in [*c.dataset.concerns,*c.dataset.observations]] + [ReadinessFinding(severity='informational',category='undefined_metric',detail={'note':'Metric definitions and units have not been independently validated'}).model_dump()],
                    'semanticReadiness':'not_assessed'} for c in contexts]}
            elif tool_id == 'question.calculate':
                result = plan_and_execute(data,contexts,settings, **scope).model_dump(mode='json',by_alias=True)
            else:
                context = next((c for c in contexts if c.dataset.sheet_index == data.specification.sheet_index),None)
                if context is None: raise HTTPException(404,'Worksheet not found')
                values, provenance = analyze_dataset(context.file,context.dataset,settings,data.specification, **scope)
                result = AnalysisRead(result=values,provenance=provenance).model_dump(mode='json',by_alias=True)
            ids = {c.file.id for c in contexts}
            for file_id in ids:
                versions.append(capture(file_id))
        result = TOOLS[tool_id][2].model_validate(result).model_dump(mode='json', by_alias=tool_id != 'evidence.search')
        if time.monotonic()-started > settings.max_tool_seconds:
            raise BudgetExceeded('tool_time_budget')
        if len(json.dumps(result,ensure_ascii=False).encode()) > settings.max_run_result_bytes:
            raise BudgetExceeded('result_size_budget')
        record.result = {'output':result,'sourceVersions':versions}
        record.status = 'succeeded'
    except (HTTPException, AnalysisError, BudgetExceeded) as exc:
        record.status = 'failed'
        if isinstance(exc, AnalysisError) and exc.code == 'readiness_blocked':
            record.result = {'reason': str(exc)}
        record.error_code = exc.code if isinstance(exc,AnalysisError) else str(exc) if isinstance(exc,BudgetExceeded) else 'invalid_source_or_scope'
    except Exception:
        session.rollback()
        record = session.get(ToolExecution,record.id)
        record.status = 'failed'
        record.error_code = 'tool_failed'
    record.duration_ms = int((time.monotonic()-started)*1000)
    session.commit()
    return record
