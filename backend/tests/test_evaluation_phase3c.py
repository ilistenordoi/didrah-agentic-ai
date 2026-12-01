from pathlib import Path

import pytest

from app.core.config import Settings
from app.services.hybrid_retrieval import hybrid_order
from app.services.llm_provider import ProviderUnavailable
from evaluation.run import CallBudget, database_target
from evaluation.scenarios import SCENARIOS


def test_synthetic_reference_counts_are_independently_reproducible():
    assert len({scenario.id for scenario in SCENARIOS}) == 9
    for scenario in SCENARIOS:
        if scenario.expected_sum is not None:
            assert sum(scenario.rows) == scenario.expected_sum


@pytest.mark.parametrize('url', [
    'postgresql+psycopg://127.0.0.1:5432/didrah_eval_invalid',
    'postgresql+psycopg://127.0.0.1:55439/didrah_dev',
    'postgresql+psycopg://remote.invalid:55439/didrah_eval_invalid',
    'postgresql+psycopg://127.0.0.1:55439/didrah_eval_invalid?host=remote.invalid',
])
def test_evaluation_target_refuses_development_and_remote_databases(url):
    with pytest.raises(ValueError):
        database_target(url)


def test_global_budget_reserves_requested_output_even_on_error():
    budget = CallBudget(8, 1024)
    settings = Settings(_env_file=None, database_url='postgresql://unused', llm_max_output_tokens=512)

    def simulate_failure(*args):
        raise ProviderUnavailable('synthetic failure')

    call = budget.wrap(simulate_failure)
    for _ in range(2):
        with pytest.raises(ProviderUnavailable, match='synthetic failure'):
            call([], settings)
    with pytest.raises(ProviderUnavailable, match='budget exhausted'):
        call([], settings)
    assert budget.calls == 2


def test_rrf_preserves_exact_matches_and_promotes_mocked_synonym():
    exact = {'segment_id': 'exact', 'matched_terms': ['وفاداری']}
    synonym = {'segment_id': 'synonym', 'matched_terms': []}
    irrelevant = {'segment_id': 'irrelevant', 'matched_terms': []}
    assert hybrid_order([exact, irrelevant, synonym], [.8, .1, .9]) == [exact, synonym, irrelevant]
    with pytest.raises(ValueError):
        hybrid_order([exact], [float('nan')])


def test_no_local_weights_means_deterministic_lexical_fallback(monkeypatch, tmp_path: Path):
    from types import SimpleNamespace
    from app.services import evidence_search

    extraction = SimpleNamespace(method='standard', quality_status='unverified', quality_warnings=[])
    segment = SimpleNamespace(id='segment', page_number=None, start_line=1, end_line=1, text='وفاداری مشتری')
    file = SimpleNamespace(id='file', original_filename='evidence.txt')
    session = SimpleNamespace(execute=lambda _statement: next(rows))
    rows = iter([[(segment, extraction, file)], []])
    monkeypatch.setattr(evidence_search, 'get_settings', lambda: SimpleNamespace(local_embedding_model_dir=tmp_path))
    def unavailable(*_):
        raise FileNotFoundError()
    monkeypatch.setattr(evidence_search, 'local_scores', unavailable)
    result = evidence_search.search_project(session, 'project', 'وفاداری')
    assert result['matching'] == 'lexical'
    assert [doc['segment_id'] for doc in result['documents']] == ['segment']
    assert result['documents'][0]['retrieval_eligible'] is False
