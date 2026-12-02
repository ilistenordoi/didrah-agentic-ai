"""Version-bound authorization for the existing deterministic arithmetic engine."""
import hashlib
from dataclasses import dataclass
from csv import Error as CsvError
from xml.etree.ElementTree import ParseError
from zipfile import BadZipFile
from pathlib import Path

from sqlalchemy import func, select

from app.models.intelligence import SourceVersion
from app.models.project_file import ProjectFile
from app.models.readiness import ReadinessReport
from app.services.readiness import inspect_readiness, report_table_id
from app.services.dataset_processing import ProcessingError, summarize
from app.services.table_discovery import read_tables
from app.services.metric_compatibility import validate_period_pair


@dataclass(frozen=True)
class ResolvedTable:
    profile: dict
    rows: list
    provenance: dict


class ReadinessBlocked(Exception):
    pass


def source_digest(path: Path, limit: int) -> str:
    digest = hashlib.sha256()
    size = 0
    with path.open('rb') as stream:
        while chunk := stream.read(65536):
            size += len(chunk)
            if size > limit:
                raise ReadinessBlocked('Source exceeds the processing limit.')
            digest.update(chunk)
    return digest.hexdigest()


def competing_versions(session, file, digest, *, allowed_file_ids=None):
    """Same file revisions or same-named uploads that have been versioned."""
    query = select(SourceVersion).join(ProjectFile, SourceVersion.file_id == ProjectFile.id).where(
        SourceVersion.project_id == file.project_id, ProjectFile.project_id == file.project_id,
        func.lower(ProjectFile.original_filename) == file.original_filename.lower(),
    )
    if allowed_file_ids is not None:
        query = query.where(ProjectFile.id.in_(allowed_file_ids))
    versions = session.scalars(query.limit(101)).all()
    if len(versions) > 100:
        raise ReadinessBlocked('Too many versions share this source name.')
    return [version for version in versions if version.sha256 != digest]


def authority_events(session, project_id, version_ids, *, allowed_file_ids=None):
    query = select(ReadinessReport).where(ReadinessReport.project_id == project_id,
                                         ReadinessReport.report.has_key('authority'))
    if allowed_file_ids is not None:
        query = query.where(ReadinessReport.file_id.in_(allowed_file_ids))
    reports = session.scalars(query.limit(101)).all()
    if len(reports) > 100:
        raise ReadinessBlocked('Source authority history exceeds the supported project limit.')
    known = set(version_ids)
    events = []
    pending = [event for report in reports for event in report.report['authority']]
    while True:
        matched = []
        for event in pending:
            members = {event['sourceVersionId'], *event['competingVersionIds']}
            if allowed_file_ids is not None and not members.issubset(version_ids):
                continue
            if not known.isdisjoint(members):
                known.update(members)
                matched.append(event)
        if not matched:
            return events, known
        events.extend(matched)
        pending = [event for event in pending if event not in matched]


def enforce_readiness(session, file, dataset, path, settings, request, *, allowed_file_ids=None):
    try:
        digest = source_digest(path, settings.max_upload_size_bytes)
        version = session.scalar(select(SourceVersion).where(
            SourceVersion.project_id == file.project_id, SourceVersion.file_id == file.id,
            SourceVersion.sha256 == digest))
        saved = session.get(ReadinessReport, version.id) if version else None
        report = saved.report if saved else inspect_readiness(path, file.file_type, settings)
    except (ProcessingError, OSError, ValueError, CsvError, BadZipFile, ParseError) as exc:
        raise ReadinessBlocked('The source could not be verified for this operation.') from exc

    tables = [table for table in report['tables'] if table['sheet_index'] == dataset.sheet_index]
    if request.table_id:
        if version is None or saved is None:
            raise ReadinessBlocked('Inspect the current source version before selecting a table.')
        tables = [table for table in tables if report_table_id(version.id, table) == request.table_id]
    if len(tables) != 1:
        raise ReadinessBlocked('Select one discovered table from the current source version.')
    table = tables[0]
    confirmation = next((item for item in reversed(report.get('confirmations', []))
                         if item['sheetIndex'] == dataset.sheet_index and item['firstRow'] == table['first_row']), None)
    header = confirmation['headerRow'] if confirmation else (
        table['header_candidates'][0] if len(table['header_candidates']) == 1 else None)
    if header is None:
        raise ReadinessBlocked('Confirm the header for the selected table before calculating.')
    try:
        sheets, _ = read_tables(path, file.file_type, settings)
        _, name, rows = next(item for item in sheets if item[0] == dataset.sheet_index)
        if source_digest(path, settings.max_upload_size_bytes) != digest:
            raise ReadinessBlocked('Source changed during inspection. Retry with a current source version.')
    except (ProcessingError, OSError, StopIteration, ValueError, CsvError, BadZipFile, ParseError) as exc:
        raise ReadinessBlocked('The discovered source could not be read.') from exc
    selected_rows = rows[header - 1:table['last_row']]
    if not selected_rows or len(rows) < table['last_row']:
        raise ReadinessBlocked('The recorded table boundaries do not match the source.')
    coordinates = tuple(index for index, value in enumerate(selected_rows[0], 1)
                        if value is not None and str(value).strip())
    if not coordinates or any(
        value is not None and str(value).strip() and index not in coordinates
        for row in selected_rows for index, value in enumerate(row, 1)
    ):
        raise ReadinessBlocked('The selected header does not cover every populated data column.')
    matrix = [[row[column - 1] if len(row) >= column else None for column in coordinates]
              for row in selected_rows]
    profile = summarize(matrix, dataset.sheet_index, name)
    names = {column['name']: original for column, original in zip(profile['columns'], coordinates)}
    if len(names) != len(coordinates):
        raise ReadinessBlocked('Duplicate column names need a unique table interpretation.')
    context = ResolvedTable(profile, matrix[1:], {
        'source_sha256': digest, 'source_version_id': version.id if version else None,
        'table_id': report_table_id(version.id, table) if version else None,
        'source_header_row': header, 'source_last_row': table['last_row'],
        'source_columns': names,
        'readiness_status': 'structural_only',
    })
    if request.operation == 'row_count' and not request.filters:
        return context

    uninspected_query = select(ProjectFile.id).where(
        ProjectFile.project_id == file.project_id, ProjectFile.id != file.id,
        func.lower(ProjectFile.original_filename) == file.original_filename.lower(),
        ~select(SourceVersion.id).where(SourceVersion.file_id == ProjectFile.id,
                                        SourceVersion.project_id == file.project_id).exists())
    if allowed_file_ids is not None:
        uninspected_query = uninspected_query.where(ProjectFile.id.in_(allowed_file_ids))
    uninspected = session.scalar(uninspected_query.limit(1))
    if uninspected:
        raise ReadinessBlocked('Inspect the other uploads with this source name before calculating a metric.')
    conflicts = competing_versions(session, file, digest, allowed_file_ids=allowed_file_ids)
    competing_ids = {str(item.id) for item in conflicts}
    if version:
        events, related = authority_events(session, file.project_id, competing_ids | {str(version.id)},
                                           allowed_file_ids=allowed_file_ids)
        competing_ids.update(related - {str(version.id)})
        latest = max(events, key=lambda event: event['confirmedAt'], default=None)
    else:
        latest = None
    if competing_ids and (not version or not latest or latest['sourceVersionId'] != str(version.id)
                          or not competing_ids.issubset(latest['competingVersionIds'])):
        raise ReadinessBlocked('Select the authoritative source version before calculating a metric.')

    definitions = {item['column']: item for item in (confirmation or {}).get('columns', [])}
    if request.value_column:
        metric = definitions.get(names.get(request.value_column))
        if not metric or metric['role'] != 'measure' or metric['unit'] == 'none':
            raise ReadinessBlocked('Confirm the selected measure and its unit before calculating.')
        for diagnostic in report.get('reconciliations', []):
            if (diagnostic['tableId'] == str(context.provenance['table_id'])
                    and diagnostic['reportedColumn'] == names.get(request.value_column)
                    and (diagnostic['materialCount'] or diagnostic['uncheckedCount'])):
                raise ReadinessBlocked('The selected measure has an unresolved reconciliation finding.')
        context.provenance['metric_definition'] = metric['definition']
        context.provenance['source_granularity'] = confirmation['granularity']
        context.provenance['source_unit'] = metric['unit']
        context.provenance['source_unit_scale'] = metric['scale']
        aggregation = (request.aggregation if request.operation in {'filtered_aggregation', 'percentage_change'}
                       else request.operation.removeprefix('group_by_'))
        if aggregation == 'sum' and metric['aggregation'] != 'additive':
            raise ReadinessBlocked('The selected measure is not confirmed as additive.')
        if aggregation == 'mean' and metric['aggregation'] != 'mean':
            raise ReadinessBlocked('Confirm that an unweighted mean is appropriate for the selected measure.')
        if request.operation in {'weighted_average', 'aggregate_ratio'}:
            denominator_position = names.get(request.denominator_column)
            if metric.get('denominatorColumn') != denominator_position:
                raise ReadinessBlocked('Confirm this exact denominator or weight for the selected measure.')
            denominator = definitions.get(denominator_position)
            if (not denominator or denominator['role'] != 'measure'
                    or denominator['unit'] == 'none' or denominator['aggregation'] != 'additive'):
                raise ReadinessBlocked('Confirm an additive denominator or weight.')
            if any(diagnostic['tableId'] == str(context.provenance['table_id'])
                   and diagnostic['reportedColumn'] == denominator_position
                   and (diagnostic['materialCount'] or diagnostic['uncheckedCount'])
                   for diagnostic in report.get('reconciliations', [])):
                raise ReadinessBlocked('The denominator has an unresolved reconciliation finding.')
            if request.operation == 'weighted_average' and metric['aggregation'] != 'weighted_mean':
                raise ReadinessBlocked('Confirm that the selected measure supports a weighted mean.')
            if request.operation == 'aggregate_ratio' and metric['aggregation'] != 'additive':
                raise ReadinessBlocked('The numerator must be confirmed as additive.')
            context.provenance.update(denominator_column=request.denominator_column,
                                      denominator_unit=denominator['unit'],
                                      denominator_unit_scale=denominator['scale'])
        if request.operation == 'percentage_change':
            comparison = definitions.get(names.get(request.comparison_column))
            if not comparison or comparison['role'] != 'dimension':
                raise ReadinessBlocked('Confirm the comparison dimension before comparing groups or periods.')
            try:
                validate_period_pair(comparison, request.baseline_value, request.comparison_value)
            except ValueError as exc:
                raise ReadinessBlocked(str(exc)) from exc
            if metric['unit'] in {'percent', 'ratio'}:
                raise ReadinessBlocked('Ratio comparisons require a separately defined denominator and method.')
    context.provenance['readiness_status'] = 'confirmed_measure' if request.value_column else 'filtered_rows'
    return context
