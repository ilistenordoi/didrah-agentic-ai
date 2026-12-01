"""Explicit compatibility rules for confirmed units and reporting buckets."""
import re
from decimal import Decimal

from app.services.table_discovery import normalize

_UNITS = {
    'rial': ('money', Decimal(1)), 'toman': ('money', Decimal(10)),
    'count': ('count', Decimal(1)),
    'kg': ('mass', Decimal(1000)), 'g': ('mass', Decimal(1)),
    'liter': ('volume', Decimal(1000)), 'ml': ('volume', Decimal(1)),
    'percent': ('ratio', Decimal('0.01')), 'ratio': ('ratio', Decimal(1)),
}


def convert(value: Decimal, source_unit: str, source_scale: int, target_unit: str, target_scale: int) -> Decimal:
    source, target = _UNITS.get(source_unit), _UNITS.get(target_unit)
    if not source or not target or source[0] != target[0]:
        raise ValueError('Units are unknown or incompatible.')
    return value * source[1] * source_scale / (target[1] * target_scale)


def validate_period_pair(definition: dict, baseline, comparison):
    frequency, calendar = definition.get('frequency'), definition.get('calendar')
    if not frequency:
        return
    patterns = {
        'monthly': r'([0-9]{4})[-/]([0-9]{1,2})',
        'quarterly': r'([0-9]{4})[-/]q([1-4])',
        'annual': r'([0-9]{4})',
    }
    buckets = []
    for value in (baseline, comparison):
        match = re.fullmatch(patterns[frequency], normalize(str(value)))
        if not match:
            raise ValueError('Comparison values must match the confirmed reporting frequency.')
        year = int(match[1])
        period = int(match[2]) if len(match.groups()) > 1 else 1
        # Supported ranges prevent interpreting contemporary Jalali labels as Gregorian or vice versa.
        supported_years = range(1300, 1500) if calendar == 'jalali' else range(1900, 2200)
        if year not in supported_years or (frequency == 'monthly' and not 1 <= period <= 12):
            raise ValueError('Comparison values do not match the confirmed reporting calendar.')
        buckets.append((year, period))
    if buckets[0] == buckets[1]:
        raise ValueError('Select two distinct reporting periods.')
