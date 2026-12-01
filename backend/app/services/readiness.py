"""Read-only, deterministic readiness findings scoped to discovered table regions."""
from dataclasses import asdict
from uuid import UUID, uuid5
from decimal import Decimal, InvalidOperation
import re

from app.services.dataset_processing import ProcessingError
from app.services.table_discovery import normalize, read_tables, regions


def numeric(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        result = Decimal(normalize(str(value)).replace('٫', '.'))
        return result if result.is_finite() and abs(result) <= Decimal('1e100') else None
    except InvalidOperation:
        return None


def profile_table(rows, region):
    result = asdict(region)
    result['columns'] = list(region.columns)
    result['header_candidates'] = list(region.header_candidates)
    findings = []
    result.update(columns_profile=[], findings=findings)
    if len(region.header_candidates) != 1:
        findings.append({'category': 'header_confirmation', 'severity': 'blocking',
                         'affects': 'column-based analysis', 'suggestedResolution': 'Confirm the header row'})
        return result
    header = region.header_candidates[0]
    body = rows[header:region.last_row]
    seen_rows = set()
    duplicates = []
    for row_number, row in enumerate(body, header + 1):
        fingerprint = tuple(str(value) for value in row)
        if fingerprint in seen_rows:
            duplicates.append(row_number)
        seen_rows.add(fingerprint)
    if duplicates:
        findings.append({'category': 'duplicate_rows', 'severity': 'warning',
                         'count': len(duplicates), 'rows': duplicates[:50]})
    for column in region.columns:
        name = str(rows[header - 1][column - 1])
        label = normalize(name)
        values = [row[column - 1] if len(row) >= column else None for row in body]
        missing = [i for i, value in enumerate(values, header + 1) if value is None or str(value).strip() == '']
        present = [value for value in values if value is not None and str(value).strip()]
        amount = [numeric(value) for value in present]
        is_numeric = bool(amount) and all(value is not None for value in amount)
        currency = [unit for unit in ('rial', 'toman', 'ریال', 'تومان') if re.search(r'(?<![^\W_])' + unit + r'(?![^\W_])', label)]
        ratio = '%' in label or '٪' in label or bool(re.search(r'\b(percent|ratio|share|rate)\b|درصد|نرخ|سهم', label))
        result['columns_profile'].append({
            'name': name, 'column': column, 'kind': 'measure_candidate' if is_numeric else 'unknown',
            'meaningStatus': 'unconfirmed', 'currencyCandidates': currency,
            'aggregation': 'requires_denominator_or_definition' if ratio else 'unconfirmed',
            'identifierCandidate': bool(values) and not missing and len(set(map(str, values))) == len(values),
        })
        if missing:
            findings.append({'category': 'missing_values', 'severity': 'warning', 'column': column,
                             'count': len(missing), 'rows': missing[:50]})
        if len(currency) > 1:
            findings.append({'category': 'ambiguous_units', 'severity': 'blocking', 'column': column,
                             'affects': 'currency conversion and comparison'})
        if ratio:
            findings.append({'category': 'undefined_metric', 'severity': 'blocking', 'column': column,
                             'affects': 'aggregation of ratio-like column',
                             'suggestedResolution': 'Confirm the definition, denominator and weighting'})
    return result


def inspect_readiness(path, file_type, settings):
    sheets, format_info = read_tables(path, file_type, settings)
    tables = []
    for index, name, rows in sheets:
        for region in regions(rows, index, name):
            if len(tables) >= 100:
                raise ProcessingError('processing_limit', 'Table region limit exceeded')
            tables.append(profile_table(rows, region))
    return {'format': format_info, 'tables': tables,
            'status': 'clarification_required' if not tables or any(
                finding['severity'] == 'blocking' for table in tables for finding in table['findings']
            ) else 'qualified', 'semanticDefinitionsConfirmed': False}


def report_table_id(version_id, table):
    """Stable identity within the discovered layout of a source version."""
    return uuid5(UUID(str(version_id)), f"table:{table['sheet_index']}:{table['first_row']}:{table['last_row']}")
