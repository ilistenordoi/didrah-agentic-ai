"""Read-only planner catalog derived from persisted, scoped readiness reports."""
from types import SimpleNamespace

from app.schemas.data_analysis import AnalysisRequest

from sqlalchemy import select

from app.models.project_file import ProjectFile
from app.models.readiness import ReadinessReport
from app.services.dataset_processing import ProcessingError, original_path
from app.services.readiness import report_table_id
from app.services.semantic_readiness import ReadinessBlocked, source_digest, enforce_readiness


def discovered_reports(session, project_id, settings, file_id=None, *, allowed_file_ids=None):
    query = select(ReadinessReport, ProjectFile).join(
        ProjectFile, (ProjectFile.id == ReadinessReport.file_id)
        & (ProjectFile.project_id == ReadinessReport.project_id)
    ).where(ReadinessReport.project_id == project_id)
    if file_id:
        query = query.where(ProjectFile.id == file_id)
    if allowed_file_ids is not None:
        query = query.where(ProjectFile.id.in_(allowed_file_ids))
    candidates = session.execute(query.order_by(
        ReadinessReport.created_at.desc(), ReadinessReport.source_version_id).limit(31)).all()
    digests = {}
    for record, file in candidates[:30]:
        try:
            if file.id not in digests:
                path = original_path(file.storage_key, file.file_type, settings)
                digests[file.id] = source_digest(path, settings.max_upload_size_bytes)
        except (OSError, ProcessingError, ReadinessBlocked):
            continue
        if digests[file.id] == record.report['sha256']:
            yield record, file


def catalog_tables(session, project_id, settings, file_id=None, *, allowed_file_ids=None):
    for record, file in discovered_reports(session, project_id, settings, file_id, allowed_file_ids=allowed_file_ids):
        for table in record.report['tables']:
            confirmation = next((item for item in reversed(record.report.get('confirmations', []))
                                 if item['sheetIndex'] == table['sheet_index']
                                 and item['firstRow'] == table['first_row']), None)
            header = (confirmation['headerRow'] if confirmation else
                      table['header_candidates'][0] if len(table['header_candidates']) == 1 else None)
            table_id = report_table_id(record.source_version_id, table)
            columns = [{'name': item['name'], 'sourceColumnIndex': item['column'],
                        'dataType': item.get('dataType', 'number' if item['kind'] == 'measure_candidate' else 'text')}
                       for item in table.get('columns_profile', [])]
            if confirmation and not columns:
                try:
                    resolved = enforce_readiness(
                        session, file, SimpleNamespace(sheet_index=table['sheet_index']),
                        original_path(file.storage_key, file.file_type, settings), settings,
                        AnalysisRequest(operation='row_count', sheet_index=table['sheet_index'], table_id=table_id))
                    coordinates = resolved.provenance['source_columns']
                    columns = [{**item, 'sourceColumnIndex': coordinates[item['name']]}
                               for item in resolved.profile['columns']]
                except (ProcessingError, ReadinessBlocked):
                    pass
            yield file, SimpleNamespace(
                project_id=file.project_id, file_id=file.id,
                table_id=table_id, id=table_id,
                source_version_id=record.source_version_id, sheet_index=table['sheet_index'],
                sheet_name=table['sheet_name'], header=header, first_row=table['first_row'],
                last_row=table['last_row'], row_count=table['last_row'] - header if header else 0,
                columns=columns,
                findings=table.get('findings', [])[:15],
                definitions=(confirmation or {}).get('columns', []),
                authority_events=record.report.get('authority', [])[-1:],
                reconciliation=[{'reportedColumn': item['reportedColumn'], 'materialCount': item['materialCount'],
                                 'uncheckedCount': item['uncheckedCount']}
                                for item in record.report.get('reconciliations', [])
                                if item['tableId'] == str(report_table_id(record.source_version_id, table))][:10],
            )
