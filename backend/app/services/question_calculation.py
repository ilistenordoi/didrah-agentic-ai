"""Small deterministic question planner for validated tabular calculations."""
from dataclasses import dataclass
import calendar
import re
import unicodedata
from typing import Any, Literal
from uuid import UUID
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models.dataset import Dataset
from app.models.project_file import ProjectFile
from app.repositories.datasets import list_datasets
from app.repositories.project_files import list_project_files
from app.schemas.data_analysis import AnalysisRequest
from app.schemas.question_calculation import (
    CalculationCandidate,
    CalculationPlan,
    QuestionCalculationRead,
    QuestionCalculationRequest,
)
from app.services.data_analysis import AnalysisError, analyze_dataset, inspect_distinct_column_values


_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_COMMON = {
    "sales": ("sales", "sale", "revenue", "turnover", "فروش", "درآمد"),
    "cost": ("cost", "costs", "expense", "expenses", "هزینه", "هزینه‌ها"),
    "profit": ("profit", "margin", "سود"),
    "quantity": ("quantity", "units", "orders", "purchases", "تعداد", "مقدار", "واحد", "سفارش", "خرید"),
    "period": ("period", "year", "month", "date", "سال", "ماه", "دوره", "تاریخ"),
    "geography": ("region", "territory", "area", "province", "city", "country", "منطقه", "استان", "شهر", "قلمرو"),
    "channel": ("channel", "medium", "کانال", "رسانه"),
    "category": ("category", "type", "دسته", "دسته‌بندی", "نوع"),
    "product": ("product", "item", "محصول", "کالا"),
    "customer": ("customer", "client", "مشتری"),
    "segment": ("segment", "گروه", "بخش"),
}

_SUM = ("sum", "total", "جمع", "مجموع", "کل")
_MEAN = ("mean", "average", "avg", "میانگین", "متوسط")
_COUNT = ("count", "how many", "number of rows", "تعداد", "شمار")
_ROW_COUNT = ("row", "rows", "record", "records", "entry", "entries", "ردیف", "سطر", "رکورد")
_MIN = ("min", "minimum", "lowest", "smallest", "کمترین", "حداقل")
_MAX = ("max", "maximum", "highest", "largest", "بیشترین", "حداکثر")
_BREAKDOWN = ("breakdown", "group by", "by", "per", "تفکیک", "به تفکیک", "بر اساس", "دسته بندی")
_COMPARE = ("compare", "compared", "comparison", "versus", "vs", "between", "relative", "growth", "change", "percentage", "percent", "نسبت", "بین", "مقایسه", "رشد", "تغییر", "درصد")
_STOP_WORDS = {"the", "and", "for", "from", "with", "what", "was", "were", "show", "tell", "in", "of", "to", "by",
               "در", "از", "به", "برای", "با", "را", "و", "که", "چه", "چطور", "سال", "ماه"}


@dataclass(frozen=True)
class DatasetContext:
    file: ProjectFile
    dataset: Dataset


def project_dataset_contexts(session: Session, project_id: UUID, *, allowed_file_ids: set[UUID] | None = None) -> list[DatasetContext]:
    """Return only processed tabular datasets whose file and dataset share this project."""
    contexts: list[DatasetContext] = []
    for file in list_project_files(session, project_id, **(
        {} if allowed_file_ids is None else {'allowed_file_ids': allowed_file_ids}
    )):
        if file.project_id != project_id or file.file_type not in {"csv", "xlsx"} or file.status != "processed":
            continue
        for dataset in list_datasets(session, project_id, file.id):
            if dataset.project_id == project_id and dataset.file_id == file.id and dataset.outcome == "processed":
                contexts.append(DatasetContext(file=file, dataset=dataset))
    return contexts


def prefer_discovered_contexts(session, project_id, settings, legacy, file_id=None, *, allowed_file_ids=None):
    if not isinstance(session, Session):
        return legacy
    from app.services.planning_catalog import catalog_tables

    tables = [DatasetContext(file, table) for file, table in
              catalog_tables(session, project_id, settings, file_id, allowed_file_ids=allowed_file_ids)]
    covered = {(context.file.id, context.dataset.sheet_index) for context in tables}
    return [*tables, *(context for context in legacy
                       if (context.file.id, context.dataset.sheet_index) not in covered)]


@dataclass
class _Choice:
    context: DatasetContext
    value_column: dict[str, Any] | None
    group_column: dict[str, Any] | None
    comparison_column: dict[str, Any] | None
    period_column: dict[str, Any] | None
    filters: list[dict[str, Any]]
    score: int
    reasons: list[str]
    issue: str | None = None


@dataclass(frozen=True)
class CalculationClauseSelection:
    outcome: Literal["selected", "ambiguous", "none"]
    clause: str | None
    candidate_count: int


def _normalize(value: str) -> str:
    return unicodedata.normalize("NFKC", value).translate(_DIGITS).replace("ي", "ی").replace("ك", "ک").lower()


def _tokens(value: str) -> set[str]:
    return {token for token in re.findall(r"[^\W_]+", _normalize(value), flags=re.UNICODE) if token}


def _has_phrase(tokens: set[str], phrase: str) -> bool:
    phrase_tokens = _tokens(phrase)
    return bool(phrase_tokens) and phrase_tokens.issubset(tokens)


def _has_any(tokens: set[str], phrases: tuple[str, ...]) -> bool:
    return any(_has_phrase(tokens, phrase) for phrase in phrases)


def _concepts(tokens: set[str]) -> set[str]:
    return {concept for concept, aliases in _COMMON.items() if _has_any(tokens, aliases)}


def _column_score(question_tokens: set[str], column: dict[str, Any]) -> int:
    name_tokens = _tokens(str(column.get("name", "")))
    score = 4 * len(question_tokens & name_tokens)
    question_concepts = _concepts(question_tokens)
    column_concepts = _concepts(name_tokens)
    score += 8 * len(question_concepts & column_concepts)
    return score


def _best_column(
    question_tokens: set[str],
    columns: list[dict[str, Any]],
    *,
    hint: str | None = None,
    required_type: str | None = None,
    exclude_period: bool = False,
) -> tuple[dict[str, Any] | None, list[dict[str, Any]], bool]:
    available = [column for column in columns if required_type is None or column.get("dataType") == required_type]
    if exclude_period:
        available = [column for column in available if "period" not in _concepts(_tokens(str(column.get("name", ""))))]
    if hint:
        exact = [column for column in available if column.get("name") == hint]
        if len(exact) == 1:
            return exact[0], exact, False
        return None, [], True
    if not available:
        return None, [], False
    ranked = sorted((( _column_score(question_tokens, column), column) for column in available), key=lambda pair: (-pair[0], int(pair[1].get("sourceColumnIndex", 0))))
    best_score = ranked[0][0]
    if best_score == 0:
        if len(ranked) == 1:
            return ranked[0][1], [ranked[0][1]], False
        return None, [column for _, column in ranked], len(ranked) > 1
    best = [column for score, column in ranked if score == best_score]
    return (best[0] if len(best) == 1 else None), best, len(best) > 1


_PERSIAN_MONTHS = {
    "فروردین": 1, "اردیبهشت": 2, "خرداد": 3, "تیر": 4, "مرداد": 5, "شهریور": 6,
    "مهر": 7, "آبان": 8, "آذر": 9, "دی": 10, "بهمن": 11, "اسفند": 12,
}
_GREGORIAN_MONTHS = {
    "january": 1, "jan": 1, "february": 2, "feb": 2, "march": 3, "mar": 3,
    "april": 4, "apr": 4, "may": 5, "june": 6, "jun": 6, "july": 7, "jul": 7,
    "august": 8, "aug": 8, "september": 9, "sep": 9, "october": 10, "oct": 10,
    "november": 11, "nov": 11, "december": 12, "dec": 12,
}


@dataclass(frozen=True)
class _PeriodMention:
    value: str | None
    start: int
    end: int
    issue: str | None = None
    calendar: str | None = None


def _period_mentions(question: str) -> list[_PeriodMention]:
    text = _normalize(question)
    mentions: list[_PeriodMention] = []
    month_names = {**_PERSIAN_MONTHS, **_GREGORIAN_MONTHS}
    alternatives = "|".join(re.escape(name) for name in sorted(month_names, key=len, reverse=True))
    month_patterns = (
        rf"(?P<month>{alternatives})\s+(?:ماه\s+)?(?P<year>\d{{4}})",
        rf"(?P<year>\d{{4}})\s+(?P<month>{alternatives})",
    )
    occupied: list[tuple[int, int]] = []
    for pattern in month_patterns:
        for match in re.finditer(pattern, text, re.IGNORECASE):
            name, year_text = match.group("month").lower(), match.group("year")
            month = month_names[name]
            if name in _PERSIAN_MONTHS and not year_text.startswith(("13", "14")):
                mentions.append(_PeriodMention(None, match.start(), match.end(),
                                               "نام ماه شمسی با سالی خارج از بازه شناخته‌شده آمده است؛ تقویم را مشخص کنید.", "jalali"))
            else:
                calendar_kind = "jalali" if name in _PERSIAN_MONTHS else "gregorian"
                mentions.append(_PeriodMention(f"{year_text}-{month:02d}", match.start(), match.end(), calendar=calendar_kind))
            occupied.append((match.start(), match.end()))

    numeric_pattern = r"(?<!\d)((?:13|14|19|20)\d{2}(?:[-/.]\d{1,2}(?:[-/.]\d{1,2})?)?)(?!\d)"
    for match in re.finditer(numeric_pattern, text):
        if any(match.start() < end and match.end() > start for start, end in occupied):
            continue
        raw = match.group(1)
        parts = re.split(r"[-/.]", raw)
        if len(parts) > 1:
            month = int(parts[1])
            if not 1 <= month <= 12:
                mentions.append(_PeriodMention(None, match.start(), match.end(), "شماره ماه باید بین ۱ و ۱۲ باشد."))
                continue
            if len(parts) == 3:
                day = int(parts[2])
                if not 1 <= day <= 31:
                    mentions.append(_PeriodMention(None, match.start(), match.end(), "روز واردشده معتبر نیست."))
                    continue
                value = f"{parts[0]}-{month:02d}-{day:02d}"
            else:
                value = f"{parts[0]}-{month:02d}"
        else:
            value = raw
        mentions.append(_PeriodMention(value, match.start(), match.end(), calendar="gregorian" if len(parts) == 3 else None))
    return sorted(mentions, key=lambda mention: mention.start)


def _period_values(question: str) -> list[str]:
    return [mention.value for mention in _period_mentions(question) if mention.value is not None]


def _directional_comparison(question: str) -> tuple[str, str, str, str | None] | None:
    text = _normalize(question)
    expressions = (
        (r"(.+?)\s+نسبت\s+به\s+(.+)", "comparison_first"),
        (r"از\s+(.+?)\s+به\s+(.+)", "baseline_first"),
        (r"from\s+(.+?)\s+to\s+(.+)", "baseline_first"),
        (r"(.+?)\s+compared\s+(?:with|to)\s+(.+)", "comparison_first"),
        (r"compare\s+(.+?)\s+with\s+(.+)", "comparison_first"),
    )
    for pattern, direction in expressions:
        match = re.search(pattern, text, re.IGNORECASE)
        if not match:
            continue
        left, right = match.groups()
        left_periods, right_periods = _period_mentions(left), _period_mentions(right)
        if len(left_periods) == 1 and len(right_periods) == 1:
            first, second = left_periods[0], right_periods[0]
            if first.value is None or second.value is None:
                return None
            baseline_mention, comparison_mention = ((second, first) if direction == "comparison_first" else (first, second))
            return baseline_mention.value, comparison_mention.value, "period", comparison_mention.calendar or baseline_mention.calendar
        # For category comparisons, use the explicit single token adjacent to the direction phrase.
        left_tokens = re.findall(r"[\w-]+", left, flags=re.UNICODE)
        right_tokens = re.findall(r"[\w-]+", right, flags=re.UNICODE)
        if left_tokens and right_tokens:
            first, second = left_tokens[-1], right_tokens[0]
            if direction == "comparison_first":
                return second, first, "group", None
            return first, second, "group", None
    return None


def _group_values(question: str) -> list[str]:
    quoted = re.search(r"\bbetween\s+[\"“«]([^\"”»]+)[\"”»]\s+and\s+[\"“«]([^\"”»]+)[\"”»]", question, re.IGNORECASE)
    if not quoted:
        quoted = re.search(r"بین\s+[\"“«]?([^\"”»\s]+)[\"”»]?\s+و\s+[\"“«]?([^\"”»\s]+)[\"”»]?", question)
    if not quoted:
        quoted = re.search(r"\bbetween\s+([\w-]+)\s+and\s+([\w-]+)", question, re.IGNORECASE)
    if not quoted:
        return []
    return [value.strip().strip(".,;:!?؟،؛()[]{}") for value in quoted.groups()]


def _period_filters(period: str, column: dict[str, Any]) -> list[dict[str, Any]] | None:
    data_type = column.get("dataType")
    if data_type == "date":
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", period):
            return [{"column": column["name"], "operator": "eq", "value": period}]
        match = re.fullmatch(r"(\d{4})(?:-(\d{1,2}))?", period)
        if not match:
            return None
        year, month = int(match.group(1)), match.group(2)
        if month:
            month_number = int(month)
            if not 1 <= month_number <= 12:
                return None
            last_day = calendar.monthrange(year, month_number)[1]
            start, end = f"{year:04d}-{month_number:02d}-01", f"{year:04d}-{month_number:02d}-{last_day:02d}"
        else:
            start, end = f"{year:04d}-01-01", f"{year:04d}-12-31"
        return [{"column": column["name"], "operator": "gte", "value": start},
                {"column": column["name"], "operator": "lte", "value": end}]
    if data_type == "number" and not re.fullmatch(r"\d{4}", period):
        return None
    if data_type not in {"number", "text"}:
        return None
    return [{"column": column["name"], "operator": "eq", "value": period}]


def _source_period_key(value: str) -> str | None:
    normalized = _normalize(value).strip()
    match = re.fullmatch(r"((?:13|14|19|20)\d{2})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?", normalized)
    if not match:
        return None
    year, month, day = match.groups()
    if month is None:
        return year
    month_number = int(month)
    if not 1 <= month_number <= 12:
        return None
    if day is None:
        return f"{year}-{month_number:02d}"
    day_number = int(day)
    if not 1 <= day_number <= 31:
        return None
    return f"{year}-{month_number:02d}-{day_number:02d}"


def _map_observed_periods(requested: list[str], observed: list[str]) -> tuple[list[str] | None, str | None]:
    mapped: list[str] = []
    for period in requested:
        key = _source_period_key(period)
        matches = [value for value in observed if key is not None and _source_period_key(value) == key]
        if len(matches) != 1:
            return None, "ابهام یا نبود مقدار دوره در ستون انتخاب‌شده: " + period
        mapped.append(matches[0])
    if len(mapped) == 2 and mapped[0] == mapped[1]:
        return None, "دو دوره به یک مقدار منبع نگاشت شدند؛ مقایسه قابل اجرا نیست."
    return mapped, None


def _map_observed_groups(requested: list[str], observed: list[str]) -> tuple[list[str] | None, str | None]:
    mapped = []
    for group in requested:
        matches = [value for value in observed if _normalize(value).strip() == _normalize(group).strip()]
        if len(matches) != 1:
            return None, "ابهام یا نبود مقدار گروه در ستون انتخاب‌شده: " + group
        mapped.append(matches[0])
    if len(mapped) == 2 and mapped[0] == mapped[1]:
        return None, "دو مقدار گروه به یک مقدار منبع نگاشت شدند؛ مقایسه قابل اجرا نیست."
    return mapped, None


def _operation(question_tokens: set[str], periods: list[str], groups: list[str], directed: bool = False) -> tuple[str | None, str | None]:
    has_mean = _has_any(question_tokens, _MEAN)
    has_sum = _has_any(question_tokens, _SUM)
    has_count = _has_any(question_tokens, _COUNT)
    explicit_rows = _has_any(question_tokens, _ROW_COUNT)
    distinct = _has_any(question_tokens, ('unique', 'distinct', 'منحصر', 'یکتا', 'یکتای'))
    if has_count and has_sum and not explicit_rows and not distinct:
        # Count vocabulary can name a quantity measure inside an explicit sum.
        # The column planner and readiness gate still have to establish what is additive.
        has_count = False
    has_min = _has_any(question_tokens, _MIN)
    has_max = _has_any(question_tokens, _MAX)
    has_breakdown = _has_any(question_tokens, _BREAKDOWN)
    has_compare = directed or _has_any(question_tokens, _COMPARE)
    recognized = sum((has_mean, has_sum, has_count, has_min, has_max))
    if has_breakdown and (has_min or has_max or has_count):
        return None, "گروه‌بندی فقط برای جمع یا میانگین پشتیبانی می‌شود؛ این ترکیب را نمی‌توان امن اجرا کرد."
    if has_count and distinct:
        return None, "شمارش یکتای مقادیر در برنامه‌ریز فعلی پشتیبانی نمی‌شود."
    if has_count and not _has_any(question_tokens, _ROW_COUNT):
        return None, "مشخص کنید که مجموع یک ستون مقدار، تعداد ردیف‌ها، یا شمارش یکتای شناسه‌های رخداد را می‌خواهید. نام ستون را هم مشخص کنید."
    if has_min and has_max or has_mean and has_sum or recognized > 1 and not (has_breakdown and (has_mean or has_sum)):
        return None, "درخواست چند نوع محاسبه دارد؛ نوع محاسبه را مشخص کنید."
    if has_compare:
        if directed or len(periods) == 2 and not groups or len(groups) == 2 and not periods:
            return "percentage_change", None
        return None, "برای مقایسه، دقیقاً دو دوره یا دو مقدار گروه صریح و یکسان‌نوع لازم است."
    if len(periods) >= 2:
        return None, "دو دوره در پرسش آمده است؛ برای محاسبه تغییر، صریحاً مقایسه یا تغییر درصدی را درخواست کنید."
    if has_breakdown:
        return ("group_by_mean" if has_mean else "group_by_sum"), None
    if has_mean: return "mean", None
    if has_min: return "min", None
    if has_max: return "max", None
    if has_count: return "row_count", None
    if has_sum: return "sum", None
    if len(periods) == 1 and _concepts(question_tokens) & {"sales", "cost", "profit", "quantity"}:
        return "sum", None
    return None, None


def _has_explicit_numeric_intent(clause: str) -> bool:
    tokens = _tokens(clause)
    periods = [mention.value for mention in _period_mentions(clause) if mention.value is not None]
    groups = _group_values(clause)
    direction = _directional_comparison(clause)
    operation, _ = _operation(tokens, periods, groups, directed=direction is not None)
    if operation in {"sum", "mean", "min", "max", "row_count", "group_by_sum", "group_by_mean"}:
        return True

    # Keep unsupported-but-explicit calculations with the planner so it can
    # return a clarification. Do not classify ordinary strategic comparisons
    # as calculations unless they mention a measurable domain or explicit data.
    explicit_aggregate = _has_any(tokens, _SUM + _MEAN + _COUNT + _MIN + _MAX)
    if explicit_aggregate:
        return True
    metric = bool(_concepts(tokens) & {"sales", "cost", "profit", "quantity"})
    explicit_percentage = _has_any(tokens, ("percentage", "percent", "درصد", "درصدی")) and metric
    numeric_change = _has_any(tokens, ("growth", "change", "increase", "decrease", "رشد", "تغییر", "افزایش", "کاهش"))
    explicit_period_comparison = metric and (
        _has_any(tokens, _COMPARE)
        and len(periods) >= 2
    )
    explicit_group_change = metric and numeric_change and (
        len(groups) >= 2 or (direction is not None and direction[2] == "group")
    )
    explicit_period_sum = len(periods) == 1 and metric and not _has_any(tokens, _COMPARE)
    return explicit_percentage or explicit_period_comparison or explicit_group_change or explicit_period_sum


def select_calculation_clause(question: str) -> CalculationClauseSelection:
    """Select one clearly delimited numeric clause; never choose among several."""
    clauses = [part.strip() for part in re.split(
        r"(?<=[!?؟;؛])\s*|(?<=\.)\s+|\n+", question.strip()
    ) if part.strip()]
    candidates = [clause for clause in clauses if _has_explicit_numeric_intent(clause)]
    if len(candidates) > 1:
        return CalculationClauseSelection("ambiguous", None, len(candidates))
    if len(candidates) == 1:
        return CalculationClauseSelection("selected", candidates[0], 1)
    return CalculationClauseSelection("none", None, 0)


def _candidate(context: DatasetContext, reason: str) -> CalculationCandidate:
    dataset, file = context.dataset, context.file
    return CalculationCandidate(
        file_id=file.id, file_name=file.original_filename, sheet_index=dataset.sheet_index,
        table_id=getattr(dataset, "table_id", None),
        sheet_name=dataset.sheet_name, row_count=dataset.row_count,
        columns=[{"name": col.get("name", ""), "dataType": col.get("dataType", "unknown"),
                  "sourceColumnIndex": col.get("sourceColumnIndex")} for col in dataset.columns],
        reason=reason,
    )


def _clarification(question: str, reasons: list[str], choices: list[_Choice] = ()) -> QuestionCalculationRead:
    candidates = [_candidate(choice.context, choice.issue or "; ".join(choice.reasons) or "گزینه ممکن بر اساس فراداده") for choice in choices[:10]]
    return QuestionCalculationRead(status="needs_clarification", question=question, candidates=candidates, reasons=reasons)


def plan_question(
    request: QuestionCalculationRequest,
    contexts: list[DatasetContext],
    settings: Settings,
) -> tuple[QuestionCalculationRead, DatasetContext | None, AnalysisRequest | None]:
    question_tokens = _tokens(request.question)
    mentions = _period_mentions(request.question)
    period_issues = [mention.issue for mention in mentions if mention.issue]
    if period_issues:
        return _clarification(request.question, list(dict.fromkeys(period_issues))), None, None
    periods = [mention.value for mention in mentions if mention.value is not None]
    direction = _directional_comparison(request.question)
    groups = _group_values(request.question)
    if direction and direction[2] == "group" and not groups:
        groups = [direction[0], direction[1]]
    operation, operation_issue = _operation(question_tokens, periods, groups, directed=direction is not None)
    if operation_issue:
        return _clarification(request.question, [operation_issue]), None, None
    if operation is None:
        return QuestionCalculationRead(status="unsupported", question=request.question,
                                      reasons=["این الگوی پرسش در برنامه‌ریز محدود فعلی پشتیبانی نمی‌شود."]), None, None
    if operation == "percentage_change" and direction is None:
        return _clarification(request.question, ["جهت مقایسه مشخص نیست؛ مقدار مبنا و مقدار مقایسه را با عبارتی مانند «X نسبت به Y» مشخص کنید."]), None, None

    candidates = [context for context in contexts if context.file.file_type in {"csv", "xlsx"}
                  and (getattr(context.dataset, "table_id", None) is not None
                       or (context.file.status == "processed" and context.dataset.outcome == "processed"))]
    if request.file_id:
        candidates = [context for context in candidates if context.file.id == request.file_id]
    if not candidates:
        return _clarification(request.question, ["فراداده پردازش‌شده‌ای برای فایل CSV/XLSX این پروژه پیدا نشد. فایل را پردازش کنید یا فایل دیگری انتخاب کنید."]), None, None

    choices: list[_Choice] = []
    ambiguity_reasons: list[str] = []
    for context in candidates:
        columns = context.dataset.columns
        reasons = ["فایل و برگه فقط از فراداده پردازش‌شده همین پروژه انتخاب شدند."]
        value_column = group_column = comparison_column = None
        period_column = None
        issue = None
        if operation != "row_count":
            if operation in {"sum", "group_by_sum"} and getattr(context.dataset, 'definitions', None):
                additive = {item['column'] for item in context.dataset.definitions
                            if item['role'] == 'measure' and item['aggregation'] == 'additive'}
                matching = [item for item in columns if item['sourceColumnIndex'] in additive
                            and (request.value_column == item['name'] or _column_score(question_tokens, item))]
            else:
                matching = []
            value_column, value_options, value_ambiguous = _best_column(
                question_tokens, matching or columns, hint=request.value_column, required_type="number", exclude_period=True)
            if value_column:
                if request.value_column:
                    reasons.append(f"ستون عددی «{value_column['name']}» با سرنخ صریح انتخاب شد.")
                elif _column_score(question_tokens, value_column):
                    reasons.append(f"ستون عددی «{value_column['name']}» با نام/واژگان پرسش تطبیق داشت.")
                else:
                    reasons.append(f"«{value_column['name']}» تنها ستون عددی قابل استفاده در این برگه است.")
            elif value_ambiguous:
                issue = "چند ستون عددی برای مقدار محاسبه محتمل‌اند: " + "، ".join(str(item.get("name")) for item in value_options[:5])
            else:
                issue = "ستون عددی یکتا و مناسب برای محاسبه پیدا نشد؛ نام ستون را مشخص کنید."
        if operation in {"group_by_sum", "group_by_mean"}:
            group_column, group_options, group_ambiguous = _best_column(
                question_tokens, columns, hint=request.group_by_column, required_type="text")
            if group_column:
                if request.group_by_column:
                    reasons.append(f"ستون دسته‌بندی «{group_column['name']}» با سرنخ صریح انتخاب شد.")
                elif _column_score(question_tokens, group_column):
                    reasons.append(f"ستون دسته‌بندی «{group_column['name']}» با نام/واژگان پرسش تطبیق داشت.")
                else:
                    reasons.append(f"«{group_column['name']}» تنها ستون متنی قابل استفاده برای گروه‌بندی در این برگه است.")
            elif group_ambiguous:
                issue = "چند ستون متنی می‌توانند دسته‌بندی باشند: " + "، ".join(str(item.get("name")) for item in group_options[:5])
            else:
                issue = "ستون متنی یکتا برای گروه‌بندی پیدا نشد؛ نام ستون دسته‌بندی را مشخص کنید."
        filters = []
        if len(periods) == 1 and operation != "percentage_change":
            period_columns = [column for column in columns if "period" in _concepts(_tokens(str(column.get("name", ""))))]
            period_column, period_options, period_ambiguous = _best_column(
                question_tokens, period_columns, hint=request.comparison_column, required_type=None)
            if period_column:
                if mentions[0].calendar == "jalali" and period_column.get("dataType") == "date":
                    period_filters = None
                    issue = "ماه شمسی روی ستون تاریخ میلادی بدون نگاشت تقویم قابل تبدیل نیست؛ از ستون مقادیر دوره یا سرنخ دقیق استفاده کنید."
                else:
                    period_filters = _period_filters(periods[0], period_column)
                if period_filters is None:
                    issue = issue or f"دوره «{periods[0]}» با نوع ستون «{period_column['dataType']}» قابل تطبیق امن نیست."
                else:
                    reasons.append(f"دوره صریح پرسش با فیلتر سازگار با نوع ستون «{period_column['name']}» اعمال می‌شود.")
                    filters.extend(period_filters)
            elif period_ambiguous or len(period_options) > 1:
                issue = "چند ستون دوره/تاریخ برای فیلتر وجود دارد؛ ستون را مشخص کنید."
            else:
                issue = "برای فیلتر دوره، ستون سال/ماه/تاریخ مشخصی در فراداده پیدا نشد."
        baseline = comparison = None
        aggregation = "sum" if operation == "group_by_sum" else "mean" if operation == "group_by_mean" else None
        if operation == "percentage_change":
            comparison_is_period = direction[2] == "period"
            if comparison_is_period:
                comparison_options = [column for column in columns if "period" in _concepts(_tokens(str(column.get("name", ""))))]
            else:
                if all(re.fullmatch(r"[+-]?(?:\d+\.?\d*|\.\d+)", value) for value in groups):
                    group_type = "number"
                elif all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", value) for value in groups):
                    group_type = "date"
                else:
                    group_type = "text"
                comparison_options = [column for column in columns if column.get("dataType") == group_type
                                      and (selected_name := column.get("name")) != (value_column or {}).get("name")]
            comparison_column, comp_options, comp_ambiguous = _best_column(
                question_tokens, comparison_options, hint=request.comparison_column, required_type=None)
            if comparison_column:
                compare_values = periods if comparison_is_period else groups
                if comparison_is_period and comparison_column.get("dataType") == "date" and direction[3] == "jalali":
                    issue = "دوره‌های شمسی روی ستون تاریخ میلادی بدون نگاشت تقویم قابل مقایسه نیستند؛ از ستون مقادیر دوره استفاده کنید."
                elif comparison_is_period and comparison_column.get("dataType") == "date" and any(not re.fullmatch(r"\d{4}-\d{2}-\d{2}", item) for item in compare_values):
                    issue = "تغییر درصدی ماه/سال در ستون تاریخ نیازمند تجمیع بازه‌ای است که در موتور فعلی پشتیبانی نمی‌شود."
                else:
                    field_label = "دوره" if comparison_is_period else "گروه"
                    reasons.append(f"دو مقدار صریح پرسش از ستون {field_label} «{comparison_column['name']}» مقایسه می‌شوند.")
            elif comp_ambiguous or len(comp_options) > 1:
                issue = "چند ستون برای مقایسه ممکن‌اند؛ نام ستون مقایسه را مشخص کنید."
            else:
                issue = "ستون یکتایی برای مقایسه پیدا نشد؛ نام ستون مقایسه را مشخص کنید."
            baseline, comparison = direction[0], direction[1]
            aggregation = "mean" if _has_any(question_tokens, _MEAN) else "sum"
        metadata_tokens = _tokens(f"{context.file.original_filename} {context.dataset.sheet_name or ''}") - _STOP_WORDS
        metadata_match = question_tokens & metadata_tokens
        score = sum(_column_score(question_tokens, column) for column in (value_column, group_column, comparison_column) if column)
        score += 4 * len(metadata_match)
        if metadata_match:
            reasons.append("نام فایل/برگه با واژه‌های «" + "، ".join(sorted(metadata_match)) + "» در پرسش تطبیق داشت.")
        choices.append(_Choice(context, value_column, group_column, comparison_column, period_column, filters, score, reasons, issue))

    viable = [choice for choice in choices if choice.issue is None]
    if len(viable) != 1:
        if viable:
            max_score = max(choice.score for choice in viable)
            best = [choice for choice in viable if choice.score == max_score]
            if len(best) == 1:
                viable = best
            else:
                ambiguity_reasons.append("چند فایل/برگه با فراداده مشابه وجود دارد؛ fileId یا سرنخ ستون بدهید.")
                return _clarification(request.question, ambiguity_reasons, best), None, None
        else:
            ambiguity_reasons.extend(choice.issue for choice in choices if choice.issue)
            return _clarification(request.question, list(dict.fromkeys(ambiguity_reasons)), choices), None, None

    selected = viable[0]
    filters = selected.filters
    if operation == "percentage_change" or selected.period_column:
        inspected_column = selected.comparison_column if operation == "percentage_change" else selected.period_column
        try:
            observed, truncated = inspect_distinct_column_values(
                selected.context.file, selected.context.dataset, settings, str(inspected_column["name"]))
        except AnalysisError as exc:
            return QuestionCalculationRead(status="calculation_failed", question=request.question,
                                           reasons=[str(exc)], error_code=exc.code), None, None

        if truncated:
            selected.issue = "تعداد مقادیر متمایز ستون از سقف بررسی بیشتر است؛ مقدارهای دوره را صریحاً محدود یا ستون دیگری انتخاب کنید."
            return _clarification(request.question, [selected.issue], [selected]), None, None

        if operation == "percentage_change":
            requested = [direction[0], direction[1]]
            mapped, mapping_issue = (_map_observed_periods(requested, observed) if direction[2] == "period"
                                     else _map_observed_groups(requested, observed))
            if mapping_issue:
                available = "، ".join(observed[:20]) or "مقدار متمایزی ثبت نشده است"
                selected.issue = f"{mapping_issue} مقادیر موجود در ستون «{inspected_column['name']}»: {available}"
                return _clarification(request.question, [selected.issue], [selected]), None, None
            baseline, comparison = mapped
        else:
            requested_period = periods[0]
            if inspected_column.get("dataType") == "date":
                filters = _period_filters(requested_period, inspected_column) or []
                if any(item["operator"] in {"gte", "lte"} for item in filters):
                    start_value, end_value = filters[0]["value"], filters[-1]["value"]
                    matching = []
                    for actual in observed:
                        try:
                            if start_value <= actual <= end_value:
                                matching.append(actual)
                        except TypeError:
                            continue
                    if not matching:
                        selected.issue = f"برای بازه «{requested_period}» در ستون تاریخ مقداری پیدا نشد. مقادیر نمونه: " + "، ".join(observed[:20])
                        return _clarification(request.question, [selected.issue], [selected]), None, None
                else:
                    mapped, mapping_issue = _map_observed_periods([requested_period], observed)
                    if mapping_issue:
                        selected.issue = mapping_issue + "; مقادیر موجود: " + "، ".join(observed[:20])
                        return _clarification(request.question, [selected.issue], [selected]), None, None
                    filters[0]["value"] = mapped[0]
            else:
                mapped, mapping_issue = _map_observed_periods([requested_period], observed)
                if mapping_issue:
                    selected.issue = mapping_issue + "; مقادیر موجود: " + "، ".join(observed[:20])
                    return _clarification(request.question, [selected.issue], [selected]), None, None
                for item in filters:
                    if item["operator"] == "eq":
                        item["value"] = mapped[0]

    if operation == "percentage_change":
        analysis = AnalysisRequest(operation=operation, value_column=str(selected.value_column["name"]),
                                  comparison_column=str(selected.comparison_column["name"]),
                                  baseline_value=baseline, comparison_value=comparison, aggregation=aggregation)
    elif operation in {"group_by_sum", "group_by_mean"}:
        analysis = AnalysisRequest(operation=operation, value_column=str(selected.value_column["name"]),
                                  group_by_column=str(selected.group_column["name"]), filters=filters)
    elif operation == "row_count":
        analysis = AnalysisRequest(operation=operation, filters=filters)
    else:
        analysis = AnalysisRequest(operation=operation, value_column=str(selected.value_column["name"]), filters=filters)

    file, dataset = selected.context.file, selected.context.dataset
    analysis = analysis.model_copy(update={'sheet_index': dataset.sheet_index,
                                           'table_id': getattr(dataset, 'table_id', None)})
    plan = CalculationPlan(file_id=file.id, file_name=file.original_filename, sheet_index=dataset.sheet_index,
                           sheet_name=dataset.sheet_name, operation=operation, table_id=analysis.table_id,
                           value_column=analysis.value_column, group_by_column=analysis.group_by_column,
                           comparison_column=analysis.comparison_column, filters=analysis.filters,
                           aggregation=aggregation, baseline_value=baseline, comparison_value=comparison,
                           reasons=selected.reasons + (["شمارش به معنی تعداد ردیف‌های منطبق است، نه شمارش مقادیر یکتای یک ستون."] if operation == "row_count" else []) +
                           ["طرح فقط از عملیات مجاز و قابل اعتبارسنجی ساخته شد؛ هیچ عبارت یا کدی اجرا نمی‌شود."])
    response = QuestionCalculationRead(status="needs_clarification", question=request.question,
                                       plan=plan, reasons=["برنامه آماده اجراست."])
    return response, selected.context, analysis


def plan_and_execute(request: QuestionCalculationRequest, contexts: list[DatasetContext], settings: Settings, *, allowed_file_ids=None) -> QuestionCalculationRead:
    response, context, analysis = plan_question(request, contexts, settings)
    if context is None or analysis is None or response.plan is None:
        return response
    try:
        result, provenance = analyze_dataset(context.file, context.dataset, settings, analysis, **(
            {} if allowed_file_ids is None else {'allowed_file_ids': allowed_file_ids}
        ))
    except AnalysisError as exc:
        return QuestionCalculationRead(**{
            **response.model_dump(), "status": "needs_clarification" if exc.code == "readiness_blocked" else "calculation_failed",
            "reasons": [str(exc)], "error_code": exc.code,
        })
    provenance.update({"comparison_column": analysis.comparison_column,
                       "baseline_value": analysis.baseline_value,
                       "comparison_value": analysis.comparison_value})
    return QuestionCalculationRead(**{
        **response.model_dump(), "status": "executed", "result": result, "provenance": provenance,
        "reasons": ["محاسبه قطعی روی فایل اصلی انجام شد؛ این عدد به‌تنهایی نتیجه یا توصیه راهبردی نیست."],
    })
