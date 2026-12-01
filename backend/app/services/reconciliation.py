"""Diagnostic arithmetic over explicitly mapped and confirmed source columns."""
from decimal import Decimal

from app.services.metric_compatibility import convert
from app.services.readiness import numeric


def reconcile(table, definitions, rule):
    positions = {coordinate: index for index, coordinate in enumerate(table.provenance['source_columns'].values())}
    columns = (rule.reported_column, rule.left_column, rule.right_column)
    metrics = [definitions.get(column) for column in columns]
    if any(column not in positions for column in columns) or any(
        item is None or item['role'] != 'measure' or item['unit'] == 'none' for item in metrics
    ):
        raise ValueError('Confirm all three measure columns and their units before reconciliation.')
    reported, left, right = metrics

    def to(value, source, target):
        return convert(value, source['unit'], source['scale'], target['unit'], target['scale'])

    if rule.relationship == 'quantity_times_unit_price':
        if left['unit'] != 'count' or right['unit'] not in {'rial', 'toman'}:
            raise ValueError('Product requires a count and a confirmed monetary price per single count.')
        factor = Decimal(left['scale']) * to(Decimal(1), right, reported)
        estimate = lambda a, b: a * b * factor
    elif rule.relationship == 'difference':
        left_factor = to(Decimal(1), left, reported)
        right_factor = to(Decimal(1), right, reported)
        estimate = lambda a, b: a * left_factor - b * right_factor
    else:
        right_factor = to(Decimal(1), right, left)
        factor = convert(Decimal(1), 'ratio', 1, reported['unit'], reported['scale'])
        estimate = lambda a, b: (a / (b * right_factor)) * factor

    failures, total, unchecked = [], 0, 0
    for row_number, row in enumerate(table.rows, table.provenance['source_header_row'] + 1):
        actual, a, b = [numeric(row[positions[column]]) for column in columns]
        if None in (actual, a, b) or (rule.relationship == 'ratio' and b == 0):
            unchecked += 1
            continue
        expected = estimate(a, b)
        difference = actual - expected
        limit = max(Decimal(str(rule.absolute_tolerance)),
                    abs(expected) * Decimal(str(rule.relative_tolerance)))
        if abs(difference) <= limit:
            continue
        total += 1
        if len(failures) < 100:
            factor_hint = None
            if actual and expected and actual * expected > 0:
                order = (abs(actual / expected)).adjusted()
                for exponent in (order, order + 1):
                    candidate = Decimal(10) ** exponent
                    if exponent and abs(actual / expected - candidate) <= candidate * Decimal('0.01'):
                        factor_hint = str(candidate)
                        break
            failures.append({'sourceRow': row_number, 'originalValue': str(actual),
                             'diagnosticReconstruction': str(expected), 'difference': str(difference),
                             'possibleScaleFactor': factor_hint})
    return {'materialCount': total, 'uncheckedCount': unchecked, 'examples': failures,
            'truncated': total > len(failures), 'status': 'diagnostic_only'}
