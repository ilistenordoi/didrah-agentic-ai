import pytest

from app.services.claim_review import Claim, review_claim


@pytest.mark.parametrize(('kind', 'extras', 'expected'), [
    ('number', {'reference_id': 'calc', 'field': 'sum', 'value': 31}, ('rejected', 'numeric_mismatch')),
    ('number', {'reference_id': 'blocked', 'field': 'sum', 'value': 30}, ('rejected', 'unknown_or_unverified_calculation')),
    ('number', {'reference_id': 'calc', 'field': 'sum', 'value': 30}, ('matched', 'structured_value_matches')),
    ('source_quote', {'reference_id': 'forged', 'quote': 'Report says this'}, ('rejected', 'unknown_source')),
    ('source_quote', {'reference_id': 'segment', 'quote': 'Report says that'}, ('rejected', 'quote_not_found')),
    ('source_quote', {'reference_id': 'segment', 'quote': 'Report says this'}, ('matched', 'quotation_matches_unverified_source')),
    ('causal', {}, ('qualified', 'causality_not_verified')),
    ('assumption', {}, ('qualified', 'assumption_not_fact')),
])
def test_review_distinguishes_matching_fields_from_semantic_support(kind, extras, expected):
    claim = Claim(kind=kind, statement='Model-proposed claim', **extras)
    assert review_claim(claim, [{'executionId': 'calc', 'result': {'sum': 30}}],
                        [{'segment_id': 'segment', 'text': 'Report says this'}]) == expected


@pytest.mark.parametrize('text', [
    'بر اساس شمارش ردیف‌ها، تعداد سفارش ۳ مورد است.',
    'The number of orders is 3.',
    'There are 3 orders in the rows.',
    'There are 3 customers.',
])
def test_row_count_cannot_verify_business_count(text):
    claim = Claim(kind='number', statement=text, reference_id='row', field='count', value=3)
    assert review_claim(claim, [{'executionId': 'row', 'result': {'count': 3},
                                'provenance': {'operation': 'row_count'}}], []) == (
        'rejected', 'metric_operation_mismatch')


def test_explicit_row_count_can_be_verified():
    claim = Claim(kind='number', statement='جدول ۳ ردیف دارد.', reference_id='row', field='count', value=3)
    assert review_claim(claim, [{'executionId': 'row', 'result': {'count': 3},
                                'provenance': {'operation': 'row_count'}}], [])[0] == 'matched'
