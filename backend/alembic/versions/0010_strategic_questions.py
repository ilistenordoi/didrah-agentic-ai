"""Add strategic questions and backfill recorded run chains."""

import logging
from uuid import UUID, uuid5

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import insert

revision = '0010_strategic_questions'
down_revision = '0009_readiness_reports'
branch_labels = None
depends_on = None

logger = logging.getLogger(__name__)
ACTIVE = {'pending', 'running', 'awaiting_clarification'}


def upgrade():
    op.execute("""CREATE TABLE strategic_questions (
    id UUID NOT NULL,
    project_id UUID NOT NULL,
    domain_id VARCHAR(50) NOT NULL,
    title TEXT NOT NULL,
    framing JSONB DEFAULT '{}'::jsonb NOT NULL,
    status VARCHAR(30) DEFAULT 'draft' NOT NULL,
    created_by VARCHAR(80) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    archived_at TIMESTAMP WITH TIME ZONE,
    archived_by VARCHAR(80),
    backfilled BOOLEAN DEFAULT false NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT uq_strategic_questions_id_project UNIQUE (id, project_id),
    CONSTRAINT ck_strategic_question_domain CHECK (domain_id IN ('business_strategy','brand_strategy','integrated_communications','product_development','visual_identity')),
    CONSTRAINT ck_strategic_question_title CHECK (char_length(title) BETWEEN 1 AND 300),
    CONSTRAINT ck_strategic_question_status CHECK (status IN ('draft','active','decided','archived')),
    FOREIGN KEY(project_id) REFERENCES projects (id)
)""")
    op.execute('CREATE INDEX ix_strategic_questions_project_status_updated ON strategic_questions (project_id, status, updated_at)')
    op.execute("""CREATE TABLE question_sources (
    id UUID NOT NULL,
    project_id UUID NOT NULL,
    question_id UUID NOT NULL,
    file_id UUID NOT NULL,
    evidence_category TEXT,
    attached_by VARCHAR(80) NOT NULL,
    attached_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    detached_at TIMESTAMP WITH TIME ZONE,
    PRIMARY KEY (id),
    FOREIGN KEY(question_id, project_id) REFERENCES strategic_questions (id, project_id),
    FOREIGN KEY(file_id, project_id) REFERENCES project_files (id, project_id)
)""")
    op.execute('CREATE UNIQUE INDEX uq_question_sources_active ON question_sources (question_id, file_id) WHERE detached_at IS NULL')
    op.execute("""CREATE TABLE analysis_run_sources (
    id UUID NOT NULL,
    project_id UUID NOT NULL,
    run_id UUID NOT NULL,
    file_id UUID NOT NULL,
    source_version_id UUID NOT NULL,
    sha256 VARCHAR(64) NOT NULL,
    evidence_category TEXT,
    captured_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(run_id, project_id) REFERENCES analysis_runs (id, project_id),
    FOREIGN KEY(file_id, project_id) REFERENCES project_files (id, project_id),
    CONSTRAINT uq_analysis_run_source_version UNIQUE (run_id, source_version_id),
    FOREIGN KEY(source_version_id) REFERENCES source_versions (id)
)""")
    op.execute("""CREATE TABLE question_events (
    id UUID NOT NULL,
    project_id UUID NOT NULL,
    question_id UUID NOT NULL,
    actor_id VARCHAR(80) NOT NULL,
    action TEXT NOT NULL,
    detail JSONB DEFAULT '{}'::jsonb NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(question_id, project_id) REFERENCES strategic_questions (id, project_id)
)""")
    op.execute("""CREATE TABLE question_clarifications (
    id UUID NOT NULL,
    project_id UUID NOT NULL,
    question_id UUID NOT NULL,
    run_id UUID NOT NULL,
    clarification_id UUID NOT NULL,
    question_text TEXT NOT NULL,
    answer TEXT NOT NULL,
    actor_id VARCHAR(80) NOT NULL,
    answered_at TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL,
    still_valid BOOLEAN DEFAULT true NOT NULL,
    PRIMARY KEY (id),
    FOREIGN KEY(question_id, project_id) REFERENCES strategic_questions (id, project_id),
    FOREIGN KEY(run_id, project_id) REFERENCES analysis_runs (id, project_id)
)""")
    op.execute("""
        CREATE FUNCTION check_question_source_category() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.evidence_category IS NULL THEN RETURN NEW; END IF;
            IF NOT EXISTS (
                SELECT FROM strategic_questions q
                WHERE q.id = NEW.question_id AND q.project_id = NEW.project_id
                AND CASE q.domain_id
                    WHEN 'business_strategy' THEN NEW.evidence_category IN ('organizational_context', 'performance', 'market', 'resources')
                    WHEN 'brand_strategy' THEN NEW.evidence_category IN ('organizational_brief', 'audience', 'brand_context', 'competitors', 'pricing', 'performance', 'brand_health', 'budget')
                    WHEN 'integrated_communications' THEN NEW.evidence_category IN ('validated_brand_context', 'audience_behavior', 'touchpoints')
                    WHEN 'product_development' THEN NEW.evidence_category IN ('customer_needs', 'portfolio', 'market_opportunities', 'constraints', 'approved_business_strategy', 'approved_brand_strategy')
                    WHEN 'visual_identity' THEN NEW.evidence_category IN ('validated_brand_context', 'personality', 'visual_assets', 'usage_contexts')
                    ELSE false END
            ) THEN
                RAISE EXCEPTION 'Unsupported evidence category for strategic domain' USING ERRCODE = '23514';
            END IF;
            RETURN NEW;
        END;
        $$
    """)
    op.execute("""
        CREATE TRIGGER ck_question_source_category
        BEFORE INSERT OR UPDATE OF evidence_category, question_id, project_id ON question_sources
        FOR EACH ROW EXECUTE FUNCTION check_question_source_category()
    """)
    op.execute("""
        ALTER TABLE analysis_runs
            ADD COLUMN question_id uuid,
            ADD COLUMN previous_run_id uuid CONSTRAINT fk_analysis_runs_previous REFERENCES analysis_runs(id),
            ADD COLUMN run_reason varchar(30) CONSTRAINT ck_analysis_runs_reason
                CHECK (run_reason IN ('initial','new_data','clarification','retry','upstream_change','manual_review')),
            ADD COLUMN snapshot_status varchar(30) CONSTRAINT ck_analysis_runs_snapshot_status
                CHECK (snapshot_status IN ('complete','incomplete','unavailable')),
            ADD CONSTRAINT fk_analysis_runs_question FOREIGN KEY (question_id, project_id)
                REFERENCES strategic_questions(id, project_id)
    """)
    op.execute("""
        ALTER TABLE analysis_decisions
            ADD COLUMN question_id uuid,
            ADD COLUMN superseded_by_id uuid CONSTRAINT fk_analysis_decisions_superseded_by REFERENCES analysis_decisions(id),
            ADD COLUMN superseded_at timestamptz,
            ADD CONSTRAINT fk_analysis_decisions_question FOREIGN KEY (question_id, project_id)
                REFERENCES strategic_questions(id, project_id)
    """)
    backfill(op.get_bind())
    op.execute("""
        CREATE UNIQUE INDEX uq_analysis_runs_active_question ON analysis_runs (question_id)
        WHERE question_id IS NOT NULL AND status IN ('pending','running','awaiting_clarification')
    """)


def uuid_value(value):
    try:
        return UUID(str(value))
    except ValueError:
        return None


def backfill(bind):
    metadata = sa.MetaData()
    names = ('analysis_runs', 'analysis_decisions', 'strategic_questions',
             'analysis_run_sources', 'source_versions', 'tool_executions')
    runs, decisions, questions, snapshots, versions, tools = [
        sa.Table(name, metadata, autoload_with=bind) for name in names
    ]

    # Prevent legacy writers from changing the recorded graph or provenance during migration.
    bind.execute(sa.text('LOCK TABLE tool_executions, source_versions IN SHARE MODE'))
    records = {
        row.id: row for row in bind.execute(sa.select(runs).order_by(runs.c.created_at, runs.c.id))
    }
    parent = {}
    continued = set()
    neighbors = {key: set() for key in records}

    def link(child, origin, reason):
        if origin not in records or child == origin or records[child].project_id != records[origin].project_id:
            return
        neighbors[child].add(origin)
        neighbors[origin].add(child)
        previous = parent.get(child)
        if previous is not None and previous != (origin, reason):
            raise RuntimeError(f'Conflicting recorded predecessors for analysis run {child}')
        parent[child] = (origin, reason)
        if reason == 'clarification':
            continued.add(origin)

    for row in records.values():
        continuation = row.results.get('continuation')
        if isinstance(continuation, dict):
            link(row.id, uuid_value(continuation.get('originRunId')), 'clarification')
        replacement = uuid_value(row.results.get('restartRunId'))
        if replacement in records:
            link(replacement, row.id, 'retry')

    decided_runs = set(bind.scalars(sa.select(decisions.c.run_id)))
    version_rows = {}
    for row in bind.execute(sa.select(versions.c.id, versions.c.project_id, versions.c.file_id, versions.c.sha256)):
        version_rows[row.id] = (row.project_id, row.file_id, row.sha256)
    captures = {}
    for row in bind.execute(sa.select(tools.c.run_id, tools.c.project_id, tools.c.result, tools.c.created_at)
                            .order_by(tools.c.created_at, tools.c.id)):
        sources = row.result.get('sourceVersions')
        if not isinstance(sources, list) or row.run_id not in records or records[row.run_id].project_id != row.project_id:
            continue
        for source in sources:
            if not isinstance(source, dict):
                continue
            version_id = uuid_value(source.get('id'))
            file_id = uuid_value(source.get('fileId'))
            sha = source.get('sha256')
            if version_rows.get(version_id) == (row.project_id, file_id, sha):
                captures.setdefault(row.run_id, {}).setdefault(version_id, (file_id, sha, row.created_at))

    seen = set()
    for earliest in records.values():
        if earliest.id in seen:
            continue
        chain = set()
        stack = [earliest.id]
        while stack:
            run_id = stack.pop()
            if run_id in chain:
                continue
            chain.add(run_id)
            stack.extend(neighbors[run_id] - chain)
        seen.update(chain)
        question_id = earliest.id
        active = sorted(run_id for run_id in chain if records[run_id].status in ACTIVE
                        and not (records[run_id].status == 'awaiting_clarification' and run_id in continued))
        if len(active) > 1:
            logger.error('Question backfill conflict: legacy analysis runs %s would remain active', active)
            raise RuntimeError('Multiple active legacy runs in one recorded chain; migration rolled back')
        bind.execute(insert(questions).values(
            id=question_id, project_id=earliest.project_id, domain_id=earliest.domain_id,
            title=earliest.question[:300], framing={'original': earliest.question, 'source': 'backfill'},
            status='decided' if chain & decided_runs else 'active', created_by='migration', backfilled=True,
            created_at=earliest.created_at, updated_at=max(records[run_id].updated_at for run_id in chain),
        ).on_conflict_do_nothing(index_elements=['id']))
        for run_id in chain:
            row = records[run_id]
            previous, reason = parent.get(run_id, (None, 'initial'))
            sources = captures.get(run_id, {})
            if row.question_id is None:
                bind.execute(runs.update().where(runs.c.id == run_id).values(
                    question_id=question_id, previous_run_id=previous, run_reason=reason,
                    snapshot_status='incomplete' if sources else 'unavailable',
                    status='continued' if row.status == 'awaiting_clarification' and run_id in continued else row.status,
                ))
            for version_id, (file_id, sha, captured_at) in sources.items():
                bind.execute(insert(snapshots).values(
                    id=uuid5(run_id, str(version_id)), project_id=row.project_id, run_id=run_id, file_id=file_id,
                    source_version_id=version_id, sha256=sha, captured_at=captured_at,
                ).on_conflict_do_nothing(index_elements=['run_id', 'source_version_id']))

    bind.execute(decisions.update().where(
        decisions.c.run_id == runs.c.id, decisions.c.project_id == runs.c.project_id,
        decisions.c.question_id.is_(None),
    ).values(question_id=runs.c.question_id))


def downgrade():
    op.drop_index('uq_analysis_runs_active_question', table_name='analysis_runs')
    op.execute("UPDATE analysis_runs SET status = 'awaiting_clarification' WHERE status = 'continued'")
    op.execute("""
        ALTER TABLE analysis_decisions DROP COLUMN question_id,
            DROP COLUMN superseded_by_id, DROP COLUMN superseded_at
    """)
    op.execute("""
        ALTER TABLE analysis_runs DROP COLUMN question_id, DROP COLUMN previous_run_id,
            DROP COLUMN run_reason, DROP COLUMN snapshot_status
    """)
    for name in ('question_clarifications', 'question_events', 'analysis_run_sources', 'question_sources'):
        op.drop_table(name)
    op.execute('DROP FUNCTION check_question_source_category()')
    op.drop_table('strategic_questions')
