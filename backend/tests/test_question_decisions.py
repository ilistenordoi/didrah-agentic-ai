import sqlalchemy as sa

from app.models.analysis_run import AnalysisRun
from app.models.intelligence import ArtifactVersion

from test_question_runs import attach, run_workspace  # noqa: F401
from test_questions import engine  # noqa: F401


def start(client, path):
    response = client.post(path + '/analysis-runs', json={})
    assert response.status_code == 201, response.text
    return response.json()['id']


def decide(client, path, run_id, **choice):
    return client.post(path + '/decisions', json={'runId': run_id, **choice})


def add_question(client, base):
    response = client.post(base + '/questions', json={
        'title': 'What market strategy should we consider?', 'domainId': 'brand_strategy', 'framing': {},
    })
    assert response.status_code == 201, response.text
    return f"{base}/questions/{response.json()['id']}"


def test_decision_scope_supersession_and_new_run_flags(run_workspace, engine):
    client, base, qid, file = run_workspace
    path = f'{base}/questions/{qid}'
    other = add_question(client, base)
    source = file('market.csv')
    attach(client, path, source)
    r1 = start(client, path)
    assert decide(client, other, r1, managerDecision='Wrong question').status_code == 404
    alternative = client.get(f'{base}/analysis-runs/{r1}/alternatives').json()[0]
    first = decide(client, path, r1, alternativeId=alternative['id'])
    assert first.status_code == 201, first.text
    assert first.json()['alternativeTitle'] == 'Research'
    assert first.json()['runNumber'] == 1 and first.json()['isCurrent']
    assert client.get(path + '/readiness').json()['canStart']
    assert client.get(path + '/review').json() == {
        'newSources': [], 'upstreamChanged': False, 'newerRunThanDecision': False, 'needsReview': False,
    }

    new_file = file('new.csv')
    attach(client, path, new_file)
    assert client.get(path + '/review').json()['newSources'] == [str(new_file.id)]
    r2 = start(client, path)
    assert client.get(path).json()['status'] == 'decided'
    assert client.get(path + '/decisions').json()[0]['id'] == first.json()['id']
    assert client.get(path + '/review').json() == {
        'newSources': [], 'upstreamChanged': False, 'newerRunThanDecision': True, 'needsReview': True,
    }
    with engine.begin() as connection:
        connection.execute(sa.update(AnalysisRun).where(AnalysisRun.id == r2).values(status='partial'))
    assert decide(client, path, r2, managerDecision='Cannot decide a partial run').status_code == 409
    r3 = start(client, path)
    second = decide(client, path, r3, managerDecision='Choose a reversible pilot')
    assert second.status_code == 201, second.text
    assert second.json()['runNumber'] == 3 and second.json()['alternativeTitle'] is None
    current, prior = client.get(path + '/decisions').json()
    assert current['id'] == second.json()['id'] and current['isCurrent']
    assert prior['id'] == first.json()['id'] and not prior['isCurrent']
    assert prior['supersededById'] == current['id'] and prior['supersededAt']
    assert client.get(path + '/review').json()['needsReview'] is False
    events = client.get(path + '/events').json()
    assert [event['createdAt'] for event in events] == sorted((event['createdAt'] for event in events), reverse=True)
    assert sum(event['action'] == 'decision_recorded' for event in events) == 2
    assert any(event['kind'] == 'run' and event['detail']['status'] == 'completed' for event in events)


def test_artifact_review_resolves_with_current_dependencies(run_workspace, engine):
    client, base, qid, file = run_workspace
    path = f'{base}/questions/{qid}'
    other = add_question(client, base)
    source = file('market.csv')
    for question in (path, other):
        attach(client, question, source)
    target_run = start(client, path)
    upstream_run = start(client, other)
    target_decision = decide(client, path, target_run, managerDecision='Target').json()['id']
    # The existing decision endpoint uses the same question transaction for linked runs.
    legacy = client.post(f'{base}/analysis-runs/{upstream_run}/decisions', json={'managerDecision': 'Upstream'})
    assert legacy.status_code == 201 and 'questionId' not in legacy.json()
    upstream_decision = legacy.json()['id']
    assert client.get(other + '/decisions').json()[0]['id'] == upstream_decision

    def draft(decision, dependencies=(), artifact=None):
        route = base + '/artifacts' if artifact is None else f"{base}/artifacts/{artifact}/versions"
        response = client.post(route, json={
            'decisionId': decision, 'artifactType': 'brand_strategy',
            'content': {'positioning': 'Synthetic'}, 'upstreamVersionIds': list(dependencies),
        })
        assert response.status_code == 201, response.text
        return response.json()

    def approve(version):
        response = client.post(f"{base}/artifact-versions/{version['id']}/approve")
        assert response.status_code == 200, response.text

    upstream = draft(upstream_decision)
    approve(upstream)
    downstream = draft(target_decision, [upstream['id']])
    approve(downstream)
    assert not client.get(path + '/review').json()['upstreamChanged']

    replacement = draft(upstream_decision, artifact=upstream['artifactId'])
    assert client.get(path + '/review').json()['upstreamChanged']  # downstream marked needs_review
    approve(replacement)
    # Exercise dependency detection independently of the stored review flag.
    with engine.begin() as connection:
        connection.execute(sa.update(ArtifactVersion).where(ArtifactVersion.id == downstream['id']).values(state='approved'))
    assert client.get(path + '/review').json()['upstreamChanged']  # dependency points to an older version

    resolved = draft(target_decision, [replacement['id']], downstream['artifactId'])
    approve(resolved)
    assert not client.get(path + '/review').json()['needsReview']
    own = client.get(path + '/artifacts').json()
    assert {item['id'] for item in own} == {downstream['id'], resolved['id']}
    assert all(item['decisionId'] == target_decision for item in own)
    assert any(event['kind'] == 'artifact' and event['action'] == 'approved'
               for event in client.get(path + '/events').json())
