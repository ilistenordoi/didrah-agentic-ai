"""Transparent project-local keyword retrieval for source discovery."""
import logging
import re
import unicodedata
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.services.hybrid_retrieval import hybrid_order, local_scores
from app.models.dataset import Dataset
from app.models.document import DocumentExtraction, SourceSegment
from app.models.project_file import ProjectFile


def tokens(value: str) -> list[str]:
    value = unicodedata.normalize("NFKC", value).lower().replace("ي", "ی").replace("ك", "ک")
    return list(dict.fromkeys(re.findall(r"[\w\u0600-\u06ff]+", value)))


def source_tokens(value: str) -> list[str]:
    """Split punctuation and column identifiers for question-source suggestions."""
    return tokens(re.sub(r"[\W_]+", " ", value))


def match_score(query: list[str], text: str) -> int:
    candidate = set(tokens(text))
    return sum(term in candidate for term in query)


def search_project(session: Session, project_id: UUID, query: str, limit: int | None = 10, *, allowed_file_ids: set[UUID] | None = None, lexical_only: bool = False) -> dict:
    tokenize = source_tokens if lexical_only else tokens
    terms = tokenize(query)
    documents = []
    semantic_candidates = []
    model_dir = None if lexical_only else get_settings().local_embedding_model_dir
    retrieval_mode = 'lexical'
    notes = ["Keyword matching does not understand intent or synonyms.",
             "Results are candidates only; no strategic conclusion or evidence verification is performed."]
    stmt = (select(SourceSegment, DocumentExtraction, ProjectFile)
            .join(DocumentExtraction, SourceSegment.extraction_id == DocumentExtraction.id)
            .join(ProjectFile, ProjectFile.id == SourceSegment.file_id)
            .where(SourceSegment.project_id == project_id, DocumentExtraction.project_id == project_id,
                   ProjectFile.project_id == project_id, DocumentExtraction.status == "extracted")
            .order_by(SourceSegment.file_id, SourceSegment.method, SourceSegment.ordinal))
    if allowed_file_ids is not None:
        stmt = stmt.where(ProjectFile.id.in_(allowed_file_ids))
    for segment, extraction, file in session.execute(stmt):
        words = set(tokenize(f"{file.original_filename} {segment.text}"))
        matched = [term for term in terms if term in words]
        semantic_candidate = model_dir and extraction.method != 'ocr' and len(semantic_candidates) < 64
        if matched or semantic_candidate:
            document = dict(kind="document", file_id=file.id, file_name=file.original_filename,
                method=extraction.method, quality_status=extraction.quality_status,
                quality_warnings=extraction.quality_warnings, page_number=segment.page_number,
                start_line=segment.start_line, end_line=segment.end_line, segment_id=segment.id,
                text=segment.text, matched_terms=matched,
                retrieval_eligible=False, eligibility_reason="Source text is unverified; human review is required")
            if matched:
                documents.append(document)
            if semantic_candidate:
                semantic_candidates.append(document)
    documents.sort(key=lambda x: (-len(x["matched_terms"]), str(x["file_id"]), x["method"], str(x["segment_id"])))

    if model_dir and semantic_candidates:
        # Keep strong lexical matches in the bounded pool before filling with other passages.
        pool = {item['segment_id']: item for item in documents if item['method'] != 'ocr'}
        pool = dict(list(pool.items())[:64])
        for item in semantic_candidates:
            if len(pool) == 64:
                break
            pool.setdefault(item['segment_id'], item)
        items = list(pool.values())
        try:
            scores = local_scores(model_dir, query, [item['text'] for item in items])
            ranked = hybrid_order(items, scores)
            remaining = [item for item in documents if item['segment_id'] not in pool]
            documents = [*ranked, *remaining]
            retrieval_mode = 'hybrid'
            notes[0] = 'Local semantic and lexical ranks are fused for a bounded set of unverified passages.'
        except Exception as exc:
            logging.getLogger(__name__).warning('Local embedding fallback category=%s', type(exc).__name__)
            notes.append('Local semantic retrieval was unavailable; keyword ranking was used.')

    datasets = []
    stmt = (select(Dataset, ProjectFile).join(ProjectFile, ProjectFile.id == Dataset.file_id)
            .where(Dataset.project_id == project_id, ProjectFile.project_id == project_id)
            .order_by(Dataset.file_id, Dataset.sheet_index))
    if allowed_file_ids is not None:
        stmt = stmt.where(ProjectFile.id.in_(allowed_file_ids))
    for dataset, file in session.execute(stmt):
        searchable = f"{file.original_filename} {dataset.sheet_name or ''} " + " ".join(
            f"{column.get('name','')} {column.get('dataType','')}" for column in dataset.columns)
        searchable += " " + " ".join(str(item.get("code", "")) for item in [*dataset.observations, *dataset.concerns])
        score = match_score(terms, searchable)
        if score:
            datasets.append(dict(kind="dataset", dataset_id=dataset.id, file_id=file.id,
                file_name=file.original_filename, sheet_index=dataset.sheet_index, sheet_name=dataset.sheet_name,
                row_count=dataset.row_count, column_count=dataset.column_count, columns=dataset.columns,
                observations=dataset.observations, concerns=dataset.concerns,
                matched_terms=[t for t in terms if t in set(tokens(searchable))],
                retrieval_eligible=False, eligibility_reason="Metadata is a candidate source; inspect original data before analysis"))
    datasets.sort(key=lambda x: (-len(x["matched_terms"]), str(x["file_id"]), x["sheet_index"]))
    return dict(query=query, matching=retrieval_mode, limitations=notes,
                documents=documents[:limit], structured_data=datasets[:limit])
