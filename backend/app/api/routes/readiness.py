from datetime import datetime, timezone
import json
from csv import Error as CsvError
from uuid import UUID, uuid5
from zipfile import BadZipFile
from xml.etree.ElementTree import ParseError

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.access import local_access, require_scoped_project
from app.core.config import get_settings
from app.db import get_db
from app.models.project_file import ProjectFile
from app.models.intelligence import SourceVersion
from app.models.readiness import ReadinessReport
from app.services.dataset_processing import ProcessingError, original_path
from app.services.evidence_versions import snapshot_source
from app.services.readiness import inspect_readiness, report_table_id
from app.schemas.semantic_data import ReconciliationRequest, SourceAuthority, TableConfirmation
from app.services.semantic_readiness import ReadinessBlocked, competing_versions, authority_events

def present_report(report, version_id):
    return {**report, 'tables': [
        {**table, 'tableId': str(report_table_id(version_id, table))} for table in report['tables']
    ]}


router = APIRouter(prefix='/projects/{project_id}/files/{file_id}/readiness', tags=['data readiness'])


@router.post('')
def inspect(project_id: UUID, file_id: UUID, session: Session = Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session, project_id, access)
    file = session.scalar(select(ProjectFile).where(
        ProjectFile.project_id == project_id, ProjectFile.id == file_id).with_for_update())
    if file is None:
        raise HTTPException(404, 'File not found')
    if file.file_type not in {'csv', 'xlsx'}:
        raise HTTPException(415, 'Readiness inspection supports CSV and XLSX')
    settings = get_settings()
    try:
        version = snapshot_source(session, project_id, file_id, settings, access)
        saved = session.get(ReadinessReport, version.id)
        if saved is not None:
            return present_report(saved.report, version.id)
        report = inspect_readiness(original_path(file.storage_key, file.file_type, settings), file.file_type, settings)
    except ProcessingError as exc:
        raise HTTPException(422, str(exc)) from None
    except (UnicodeError, OSError, ValueError, CsvError, BadZipFile, ParseError, KeyError):
        raise HTTPException(422, 'The source table could not be read') from None
    copies = session.scalars(select(SourceVersion.file_id).where(
        SourceVersion.project_id == project_id, SourceVersion.sha256 == version.sha256,
        SourceVersion.file_id != file_id).distinct().limit(50)).all()
    report.update(projectId=str(project_id), fileId=str(file_id), sourceVersionId=str(version.id),
                  sha256=version.sha256, exactDuplicateFileIds=[str(item) for item in copies])
    for table in report['tables']:
        for index, finding in enumerate(table['findings']):
            finding.update(id=str(uuid5(version.id, f"{table['sheet_index']}:{table['first_row']}:{index}")),
                           resolutionStatus='open')
    if len(json.dumps(report, ensure_ascii=False).encode()) > settings.max_run_result_bytes:
        raise HTTPException(422, 'Readiness report exceeds the result size limit')
    session.add(ReadinessReport(source_version_id=version.id, project_id=project_id, file_id=file_id, report=report))
    session.commit()
    return present_report(report, version.id)


@router.get('/{version_id}')
def get_report(project_id: UUID, file_id: UUID, version_id: UUID, session: Session = Depends(get_db),
               access=Depends(local_access)):
    require_scoped_project(session, project_id, access)
    record = session.scalar(select(ReadinessReport).where(
        ReadinessReport.project_id == project_id, ReadinessReport.file_id == file_id,
        ReadinessReport.source_version_id == version_id))
    if record is None:
        raise HTTPException(404, 'Readiness report not found')
    return present_report(record.report, version_id)


def locked_report(session, project_id, file_id, version_id):
    report = session.scalar(select(ReadinessReport).where(
        ReadinessReport.project_id == project_id, ReadinessReport.file_id == file_id,
        ReadinessReport.source_version_id == version_id).with_for_update())
    if report is None:
        raise HTTPException(404, 'Readiness report not found')
    return report


@router.post('/{version_id}/confirm')
def confirm_table(project_id: UUID, file_id: UUID, version_id: UUID, data: TableConfirmation,
                  session: Session = Depends(get_db), access=Depends(local_access)):
    require_scoped_project(session, project_id, access)
    event = record_table_confirmation(session, project_id, file_id, version_id, data, access)
    session.commit()
    return event


def record_table_confirmation(session, project_id, file_id, version_id, data, access):
    record = locked_report(session, project_id, file_id, version_id)
    table = next((item for item in record.report['tables']
                  if item['sheet_index'] == data.sheet_index and item['first_row'] == data.first_row), None)
    if table is None or data.header_row not in table['header_candidates']:
        raise HTTPException(422, 'Select one of the recorded header candidates')
    if any(item.column not in table['columns'] for item in data.columns):
        raise HTTPException(422, 'Column does not belong to the selected table')
    event = {**data.model_dump(mode='json', by_alias=True), 'actorId': access.actor_id,
             'confirmedAt': datetime.now(timezone.utc).isoformat(), 'state': 'confirmed'}
    history = record.report.get('confirmations', [])
    if data.merge_columns:
        previous = next((item for item in reversed(history)
                         if item['sheetIndex'] == data.sheet_index and item['firstRow'] == data.first_row), None)
        if previous and previous['headerRow'] == data.header_row:
            definitions = {item['column']: item for item in previous['columns']}
            definitions.update({item['column']: item for item in event['columns']})
            event['columns'] = list(definitions.values())
    if len(history) >= 100:
        raise HTTPException(409, 'Confirmation history limit reached')
    record.report = {**record.report, 'confirmations': [*history, event]}
    return event


@router.post('/{version_id}/authority')
def select_authority(project_id: UUID, file_id: UUID, version_id: UUID, data: SourceAuthority,
                     session: Session = Depends(get_db), access=Depends(local_access)):
    project = require_scoped_project(session, project_id, access)
    session.refresh(project, with_for_update=True)
    record = locked_report(session, project_id, file_id, version_id)
    file = session.get(ProjectFile, file_id)
    version = session.get(SourceVersion, version_id)
    if data.source_version_id != version_id or version is None or version.file_id != file_id:
        raise HTTPException(422, 'Authority selection must match the inspected source version')
    try:
        conflicts = {str(item.id) for item in competing_versions(session, file, version.sha256)}
        submitted = {str(item) for item in data.competing_version_ids}
        seeds = conflicts | {str(version_id)}
        if data.declare_relationship:
            seeds.update(submitted)
        _, related = authority_events(session, project_id, seeds)
    except ReadinessBlocked as exc:
        raise HTTPException(409, str(exc)) from None
    scoped_reports = session.scalars(select(ReadinessReport.source_version_id).where(
        ReadinessReport.project_id == project_id,
        ReadinessReport.source_version_id.in_(data.competing_version_ids))).all()
    if submitted != {str(item) for item in scoped_reports} or submitted != related - {str(version_id)}:
        raise HTTPException(409, 'Inspect and include every competing source version')
    history = record.report.get('authority', [])
    if len(history) >= 100:
        raise HTTPException(409, 'Authority history limit reached')
    event = {**data.model_dump(mode='json', by_alias=True), 'actorId': access.actor_id,
             'confirmedAt': datetime.now(timezone.utc).isoformat()}
    record.report = {**record.report, 'authority': [*history, event]}
    session.commit()
    return event


@router.get('/{version_id}/relationships')
def relationship_candidates(project_id: UUID, file_id: UUID, version_id: UUID,
                            session: Session = Depends(get_db), access=Depends(local_access)):
    from app.services.table_discovery import normalize

    require_scoped_project(session, project_id, access)
    record = locked_report(session, project_id, file_id, version_id)

    def schemas(report):
        return {
            frozenset(normalize(column['name']) for column in table.get('columns_profile', []))
            for table in report.get('tables', []) if len(table.get('columns_profile', [])) >= 2
        }

    candidates = []
    source_schemas = schemas(record.report)
    others = session.scalars(select(ReadinessReport).where(
        ReadinessReport.project_id == project_id, ReadinessReport.source_version_id != version_id
    ).order_by(ReadinessReport.created_at.desc(), ReadinessReport.source_version_id).limit(101)).all()
    for other in others[:100]:
        is_duplicate = other.report['sha256'] == record.report['sha256']
        similar = bool(source_schemas & schemas(other.report))
        if is_duplicate or similar:
            candidates.append({'sourceVersionId': other.source_version_id, 'fileId': other.file_id,
                               'kind': 'exact_duplicate' if is_duplicate else 'potential_overlap',
                               'reason': 'same_source_hash' if is_duplicate else 'matching_normalized_headers'})
    return {'candidates': candidates, 'truncated': len(others) > 100}


@router.post('/{version_id}/reconciliations')
def reconcile_source(project_id: UUID, file_id: UUID, version_id: UUID, rule: ReconciliationRequest,
                     session: Session = Depends(get_db), access=Depends(local_access)):
    from types import SimpleNamespace
    from app.schemas.data_analysis import AnalysisRequest
    from app.services.reconciliation import reconcile
    from app.services.semantic_readiness import enforce_readiness

    require_scoped_project(session, project_id, access)
    record = locked_report(session, project_id, file_id, version_id)
    file = session.get(ProjectFile, file_id)
    settings = get_settings()
    try:
        table = enforce_readiness(
            session, file, SimpleNamespace(sheet_index=rule.sheet_index),
            original_path(file.storage_key, file.file_type, settings), settings,
            AnalysisRequest(operation='row_count', sheet_index=rule.sheet_index, table_id=rule.table_id))
        if table.provenance['source_version_id'] != version_id:
            raise ReadinessBlocked('Reconciliation requires the current source version.')
        stored_table = next(item for item in record.report['tables']
                            if report_table_id(version_id, item) == rule.table_id)
        confirmed = next((item for item in reversed(record.report.get('confirmations', []))
                          if item['sheetIndex'] == rule.sheet_index and item['firstRow'] == stored_table['first_row']),
                         None)
        definitions = {item['column']: item for item in (confirmed or {}).get('columns', [])}
        diagnostic = reconcile(table, definitions, rule)
    except (ProcessingError, ReadinessBlocked, ValueError) as exc:
        raise HTTPException(409, str(exc)) from None
    history = record.report.get('reconciliations', [])
    if len(history) >= 100:
        raise HTTPException(409, 'Reconciliation history limit reached')
    event = {**rule.model_dump(mode='json', by_alias=True), **diagnostic,
             'sourceVersionId': str(version_id), 'sha256': table.provenance['source_sha256'],
             'sourceHeaderRow': table.provenance['source_header_row'],
             'sourceLastRow': table.provenance['source_last_row'],
             'confirmedDefinitions': [definitions[column] for column in
                                      (rule.reported_column, rule.left_column, rule.right_column)],
             'actorId': access.actor_id, 'createdAt': datetime.now(timezone.utc).isoformat()}
    record.report = {**record.report, 'reconciliations': [*history, event]}
    session.commit()
    return event
