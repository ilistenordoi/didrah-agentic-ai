"""Limited deterministic review of model-proposed structured claims."""
import re
from typing import Literal

from app.services.table_discovery import normalize

from pydantic import Field

from app.schemas.intelligence import StrictInput


class Claim(StrictInput):
    kind: Literal['number', 'source_quote', 'causal', 'assumption']
    statement: str = Field(min_length=1, max_length=400)
    reference_id: str | None = Field(default=None, max_length=80)
    metric: str | None = Field(default=None, max_length=255)
    field: str | None = Field(default=None, max_length=80)
    value: int | float | None = Field(default=None, allow_inf_nan=False)
    quote: str | None = Field(default=None, max_length=600)


def mislabels_row_count(statement, value):
    """Reject explicit business-count assertions tied to a row-count value."""
    text = normalize(statement)
    number = re.escape(normalize(str(value)))
    quantity = r'(?:تعداد|شمار|مجموع|کل)\s+(?:کل\s+)?(?:سفارش\w*|مشتری\w*|فروش|رخداد\w*|تراکنش\w*)'
    equals = r'(?:\s+(?:برابر\s+با|معادل|است|بود))?\s*[:=،]?\s*'
    return bool(re.search(quantity + equals + number + r'(?![0-9])', text)
                or re.search(number + r'\s+(?:مورد\s+)?(?:سفارش|مشتری|تراکنش)(?![\w])', text)
                or re.search(r'(?:number|count|total)\s+of\s+(?:orders|customers|transactions)' +
                             r'\s*(?:is|was|=|:)?\s*' + number + r'(?![0-9])', text)
                or re.search(number + r'\s+(?:orders|customers|transactions)\b', text))


def review_claim(claim, computations, documents):
    if claim.kind == 'causal':
        return 'qualified', 'causality_not_verified'
    if claim.kind == 'assumption':
        return 'qualified', 'assumption_not_fact'
    if not claim.reference_id:
        return 'rejected', 'reference_required'
    if claim.kind == 'number':
        computation = next((item for item in computations if item['executionId'] == claim.reference_id), None)
        if computation is None:
            return 'rejected', 'unknown_or_unverified_calculation'
        actual = computation['result'].get(claim.field)
        if type(actual) not in (int, float) or claim.value is None or actual != claim.value:
            return 'rejected', 'numeric_mismatch'
        provenance = computation.get('provenance', {})
        expected_metric = provenance.get('valueColumn') or provenance.get('value_column')
        if claim.metric and expected_metric and normalize(claim.metric) != normalize(expected_metric):
            return 'rejected', 'metric_operation_mismatch'
        if provenance.get('operation') == 'row_count' and (
            claim.field != 'count' or mislabels_row_count(claim.statement, actual)
            or not re.search(r'ردیف|سطر|\brows?\b', normalize(claim.statement))
        ):
            return 'rejected', 'metric_operation_mismatch'
        return 'matched', 'structured_value_matches'
    document = next((item for item in documents if str(item['segment_id']) == claim.reference_id), None)
    if document is None:
        return 'rejected', 'unknown_source'
    if not claim.quote or claim.quote not in document['text']:
        return 'rejected', 'quote_not_found'
    return 'matched', 'quotation_matches_unverified_source'
