"""Rank existing project evidence without attaching it or invoking a provider."""
from collections import defaultdict

from sqlalchemy import and_, func, select

from app.models.dataset import Dataset
from app.models.document import DocumentExtraction, SourceSegment
from app.models.project_file import ProjectFile
from app.repositories.questions import list_sources
from app.schemas.question import QuestionSourceSuggestion
from app.services.domains import CATEGORY_KEYWORDS, DOMAINS, SOURCE_QUERY_EQUIVALENTS
from app.services.evidence_search import search_project, source_tokens

_MIN_SCORE = 0.30
_STOPWORDS = {"از", "به", "در", "و", "این", "را", "با", "برای", "که", "است", "چه", "the", "of", "a", "to", "for", "and"}
_PERSIAN_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
_EQUIVALENTS = {term: group for group in SOURCE_QUERY_EQUIVALENTS for term in group}


def _context_strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for item in value.values():
            yield from _context_strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from _context_strings(item)


def _identify_category(details, domain):
    texts = [" " + " ".join(source_tokens(detail)) + " " for detail in details]
    scores = {
        category: sum(len(keyword.split()) for keyword in CATEGORY_KEYWORDS.get(category, ())
                      if any(f" {keyword} " in text for text in texts))
        for category in domain.category_labels_fa
    }
    best = max(scores.values(), default=0)
    winners = [category for category, score in scores.items() if score == best]
    return winners[0] if best and len(winners) == 1 else None


def suggest_sources(session, question):
    if question.status == "archived":
        return []
    project_id = question.project_id
    attached = list_sources(session, project_id, question.id)
    attached_ids = {file.id for _, file, _, _ in attached}
    attached_categories = {link.evidence_category for link, *_ in attached}
    domain = DOMAINS[question.domain_id]
    missing = set(domain.required_evidence) - attached_categories
    files = {file.id: file for file in session.scalars(
        select(ProjectFile).where(ProjectFile.project_id == project_id, ProjectFile.id.not_in(attached_ids))
    )}
    if not files:
        return []

    dataset_details = defaultdict(list)
    for dataset in session.scalars(select(Dataset).join(ProjectFile, and_(
        ProjectFile.id == Dataset.file_id, ProjectFile.project_id == Dataset.project_id,
    )).where(Dataset.project_id == project_id, Dataset.file_id.in_(files),
             Dataset.outcome == "processed", ProjectFile.status == "processed")):
        dataset_details[dataset.file_id].append(" ".join([
            dataset.sheet_name or "", *(column.get("name") or "" for column in dataset.columns),
        ]))

    ranked_headings = (
        select(SourceSegment.file_id, func.substr(SourceSegment.text, 1, 320).label("heading"),
               func.row_number().over(
                   partition_by=SourceSegment.file_id,
                   order_by=(SourceSegment.method != "standard", SourceSegment.ordinal, SourceSegment.id),
               ).label("position"))
        .join(DocumentExtraction, and_(DocumentExtraction.id == SourceSegment.extraction_id,
                                       DocumentExtraction.project_id == SourceSegment.project_id,
                                       DocumentExtraction.file_id == SourceSegment.file_id))
        .where(SourceSegment.project_id == project_id, SourceSegment.file_id.in_(files),
               SourceSegment.text != "", DocumentExtraction.status == "extracted")
        .subquery()
    )
    headings = dict(session.execute(select(ranked_headings.c.file_id, ranked_headings.c.heading)
                                    .where(ranked_headings.c.position == 1)).all())
    eligible = set(dataset_details) | set(headings)
    if not eligible:
        return []

    query = " ".join([question.title, *_context_strings(question.framing)])[:4000]
    terms = [term for term in source_tokens(query) if term not in _STOPWORDS]

    def concepts(words):
        return {_EQUIVALENTS.get(word, (word,))[0] for word in words}

    expanded = " ".join(dict.fromkeys(word for term in terms for word in _EQUIVALENTS.get(term, (term,))))
    query_concepts = concepts(terms)
    # Fetch all lexical matches so one multi-page document cannot hide another file.
    by_file = defaultdict(list)
    if headings and expanded:
        hits = search_project(session, project_id, expanded, limit=None, allowed_file_ids=set(headings), lexical_only=True)
        for passage in hits["documents"]:
            by_file[passage["file_id"]].append(passage)

    suggestions = []
    for file_id in eligible:
        file = files[file_id]
        name_words = source_tokens(file.original_filename.rsplit(".", 1)[0])
        passages = by_file[file_id]
        sheets = dataset_details.get(file_id, [])
        filename_match = bool(concepts(name_words) & query_concepts)
        if sheets:
            details = sheets
            counts = [len(concepts(source_tokens(sheet)) & query_concepts) for sheet in sheets]
        else:
            details = [headings.get(file_id, "").split("\n", 1)[0],
                       *(item["text"][:320].split("\n", 1)[0] for item in passages[:8])]
            counts = [len(concepts(source_tokens(item["text"])) & query_concepts) for item in passages]
        matches = sum(count > 0 for count in counts)
        score = round(min(1.0, 0.36 * max(counts, default=0) + 0.07 * min(matches, 4)
                          + 0.12 * filename_match), 2)
        category = _identify_category([" ".join(name_words), *details], domain)
        if sheets and matches:
            reason = "نام برگه یا ستون‌های این فایل با واژه‌های پرسش هم‌خوان است."
        elif matches:
            count = str(matches).translate(_PERSIAN_DIGITS)
            reason = f"{count} بخش از این سند با واژه‌های پرسش هم‌خوان است."
        elif filename_match:
            reason = "نام فایل با واژه‌های پرسش هم‌خوان است."
        else:
            reason = "هم‌خوانی واژگانی روشنی با پرسش پیدا نشد."
        if category:
            reason = f"{reason.rstrip('.')}؛ دسته پیشنهادی «{domain.category_labels_fa[category]}»."
        suggestions.append(QuestionSourceSuggestion(
            file_id=file_id, file_name=file.original_filename, score=score,
            suggested_category=category, reason_fa=reason, fills_missing=category in missing,
        ))

    suggestions.sort(key=lambda item: (-item.fills_missing, -item.score, item.file_name.casefold(), str(item.file_id)))
    strong = [item for item in suggestions if item.score >= _MIN_SCORE]
    if strong:
        return strong
    return [item.model_copy(update={"reason_fa": f"ارتباط ضعیف؛ {item.reason_fa}"}) for item in suggestions[:3]]
