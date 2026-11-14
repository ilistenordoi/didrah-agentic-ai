"""Transparent project-local keyword retrieval for source discovery."""
import re
import unicodedata
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.dataset import Dataset
from app.models.document import DocumentExtraction, SourceSegment
from app.models.project_file import ProjectFile


def tokens(value: str) -> list[str]:
    value = unicodedata.normalize("NFKC", value).lower().replace("ي", "ی").replace("ك", "ک")
    return list(dict.fromkeys(re.findall(r"[\w\u0600-\u06ff]+", value)))


def match_score(query: list[str], text: str) -> int:
    candidate = set(tokens(text))
    return sum(term in candidate for term in query)


def search_project(session: Session, project_id: UUID, query: str, limit: int = 10) -> dict:
    terms = tokens(query)
    documents = []
    stmt = (select(SourceSegment, DocumentExtraction, ProjectFile)
            .join(DocumentExtraction, SourceSegment.extraction_id == DocumentExtraction.id)
            .join(ProjectFile, ProjectFile.id == SourceSegment.file_id)
            .where(SourceSegment.project_id == project_id, DocumentExtraction.project_id == project_id,
                   ProjectFile.project_id == project_id, DocumentExtraction.status == "extracted")
            .order_by(SourceSegment.file_id, SourceSegment.method, SourceSegment.ordinal))
    for segment, extraction, file in session.execute(stmt):
        score = match_score(terms, f"{file.original_filename} {segment.text}")
        if score:
            documents.append(dict(kind="document", file_id=file.id, file_name=file.original_filename,
                method=extraction.method, quality_status=extraction.quality_status,
                quality_warnings=extraction.quality_warnings, page_number=segment.page_number,
                start_line=segment.start_line, end_line=segment.end_line, segment_id=segment.id,
                text=segment.text, matched_terms=[t for t in terms if t in set(tokens(f"{file.original_filename} {segment.text}"))],
                retrieval_eligible=False, eligibility_reason="Source text is unverified; human review is required"))
    documents.sort(key=lambda x: (-len(x["matched_terms"]), str(x["file_id"]), x["method"], str(x["segment_id"])))

    datasets = []
    stmt = (select(Dataset, ProjectFile).join(ProjectFile, ProjectFile.id == Dataset.file_id)
            .where(Dataset.project_id == project_id, ProjectFile.project_id == project_id)
            .order_by(Dataset.file_id, Dataset.sheet_index))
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
    return dict(query=query, matching="case-insensitive token overlap; Persian Yeh/Kaf variants folded",
                limitations=["Keyword matching does not understand intent or synonyms.",
                              "Results are candidates only; no strategic conclusion or evidence verification is performed."],
                documents=documents[:limit], structured_data=datasets[:limit])
