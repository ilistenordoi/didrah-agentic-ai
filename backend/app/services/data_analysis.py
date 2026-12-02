"""Bounded deterministic calculations over project-scoped uploaded tabular files."""
import csv
from types import SimpleNamespace
import math
from decimal import Decimal
from app.services.metric_compatibility import convert
import time
from datetime import date, datetime
from pathlib import Path
from typing import Any

import pandas as pd
from sqlalchemy import inspect as inspect_model
from app.services.semantic_readiness import enforce_readiness, ReadinessBlocked
from openpyxl import load_workbook

from app.core.config import Settings
from app.models.dataset import Dataset
from app.models.project_file import ProjectFile
from app.schemas.data_analysis import AnalysisRequest
from app.services.dataset_processing import ProcessingError, _classify, _limited_rows, original_path


class AnalysisError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _load_frame(path: Path, file: ProjectFile, dataset: Dataset, settings: Settings) -> pd.DataFrame:
    started = time.monotonic()
    try:
        if path.stat().st_size > settings.max_upload_size_bytes:
            raise ProcessingError("processing_limit", "Source file exceeds the configured size limit")
        if file.file_type == "csv":
            with path.open("r", encoding="utf-8-sig", newline="") as source:
                rows = _limited_rows(csv.reader(source, strict=True), settings, started)
        elif file.file_type == "xlsx":
            workbook = load_workbook(path, read_only=True, data_only=True, keep_links=False)
            try:
                if len(workbook.worksheets) > 30:
                    raise ProcessingError("processing_limit", "Worksheet limit exceeded")
                if dataset.sheet_index < 0 or dataset.sheet_index >= len(workbook.worksheets):
                    raise AnalysisError("invalid_sheet", "Worksheet is no longer available")
                rows = _limited_rows(workbook.worksheets[dataset.sheet_index].iter_rows(values_only=True),
                                     settings, started)
            finally:
                workbook.close()
        else:
            raise AnalysisError("unsupported_type", "Only CSV and XLSX datasets can be analyzed")
    except AnalysisError:
        raise
    except ProcessingError as exc:
        raise AnalysisError(exc.code, str(exc)) from exc
    except Exception as exc:
        raise AnalysisError("unreadable_data", "The uploaded dataset could not be read") from exc

    if not rows:
        return pd.DataFrame()
    width = max(map(len, rows))
    header = rows[0] + [None] * (width - len(rows[0]))
    expected = {int(column["sourceColumnIndex"]): column["name"] for column in dataset.columns}
    for index, raw in enumerate(header, 1):
        actual = "" if raw is None else str(raw).strip()
        actual = actual or f"Column {index}"
        if expected.get(index) != actual:
            raise AnalysisError("metadata_mismatch", "Dataset columns do not match the uploaded file; process it again")
    data = [(row + [None] * width)[:width] for row in rows[1:]]
    if len(data) != dataset.row_count or width != dataset.column_count:
        raise AnalysisError("metadata_mismatch", "Dataset metadata does not match the uploaded file; process it again")
    # Positional columns preserve duplicate source headers without silently renaming them.
    frame = pd.DataFrame(data, columns=range(width), dtype=object)
    frame.attrs["source_header"] = header
    return frame


def _column_index(dataset: Dataset, name: str) -> int:
    matches = [int(column["sourceColumnIndex"]) - 1 for column in dataset.columns if column.get("name") == name]
    if not matches:
        raise AnalysisError("unknown_column", f"Column '{name}' is not available in this dataset")
    if len(matches) != 1:
        raise AnalysisError("ambiguous_column", f"Column '{name}' occurs more than once; select a uniquely named column")
    return matches[0]


def _is_missing(value: Any) -> bool:
    return value is None or value == "" or (isinstance(value, float) and math.isnan(value))


def _validate_observed_type(series: pd.Series, expected: str, column_name: str) -> None:
    observed = {_classify(value) for value in series if not _is_missing(value)}
    if len(observed) > 1 or (observed and observed != {expected}):
        raise AnalysisError("invalid_column_type", f"Column '{column_name}' no longer matches its processed type")


def _numeric_values(series: pd.Series) -> pd.Series:
    values = list(series)
    if any(_is_missing(value) for value in values):
        raise AnalysisError("missing_values", "Selected calculation column contains missing values")
    converted = pd.to_numeric(series, errors="coerce")
    if converted.isna().any() or not all(math.isfinite(float(value)) for value in converted):
        raise AnalysisError("invalid_numeric_data", "Selected calculation column contains non-numeric values")
    return converted


def _numeric_filter_series(series: pd.Series) -> pd.Series:
    converted = pd.to_numeric(series, errors="coerce")
    invalid = converted.isna() & ~series.map(_is_missing)
    if invalid.any():
        raise AnalysisError("invalid_numeric_data", "Filter column contains non-numeric values")
    return converted


def _filter_value(value: Any, data_type: str) -> Any:
    if data_type == "number":
        try:
            converted = float(value)
        except (TypeError, ValueError) as exc:
            raise AnalysisError("invalid_filter_value", "Filter value is incompatible with the column type") from exc
        if not math.isfinite(converted):
            raise AnalysisError("invalid_filter_value", "Filter value must be a finite number")
        return converted
    if data_type == "boolean":
        if not isinstance(value, bool):
            raise AnalysisError("invalid_filter_value", "Filter value is incompatible with the column type")
        return value
    if data_type == "date":
        if isinstance(value, str):
            try:
                return date.fromisoformat(value)
            except ValueError as exc:
                raise AnalysisError("invalid_filter_value", "Date filters must use YYYY-MM-DD") from exc
        return value
    if not isinstance(value, str):
        raise AnalysisError("invalid_filter_value", "Text filters require a string value")
    return value


def _apply_filters(frame: pd.DataFrame, dataset: Dataset, filters: list) -> pd.DataFrame:
    result = frame
    for item in filters:
        index = _column_index(dataset, item.column)
        metadata = next(column for column in dataset.columns if column.get("sourceColumnIndex") == index + 1)
        data_type = metadata.get("dataType", "unknown")
        if data_type in {"mixed", "unknown"}:
            raise AnalysisError("invalid_column_type", f"Filter column '{item.column}' has an inconsistent type")
        _validate_observed_type(frame.iloc[:, index], data_type, item.column)
        series = result.iloc[:, index]
        if item.operator == "contains":
            if data_type != "text":
                raise AnalysisError("invalid_filter_operator", "contains is available only for text columns")
            if not isinstance(item.value, str):
                raise AnalysisError("invalid_filter_value", "Text filters require a string value")
            mask = series.map(lambda value: False if _is_missing(value) else item.value in str(value))
        else:
            target = _filter_value(item.value, data_type)
            if item.operator in {"gt", "gte", "lt", "lte"} and data_type not in {"number", "date"}:
                raise AnalysisError("invalid_filter_operator", "Ordered comparisons require a numeric or date column")
            if data_type == "number":
                series = _numeric_filter_series(series)
            elif data_type == "date":
                try:
                    series = series.map(_date_value)
                except (TypeError, ValueError) as exc:
                    raise AnalysisError("invalid_date_data", "Filter column contains invalid dates") from exc
            if item.operator == "eq": mask = series == target
            elif item.operator == "ne": mask = series != target
            elif item.operator == "gt": mask = series > target
            elif item.operator == "gte": mask = series >= target
            elif item.operator == "lt": mask = series < target
            else: mask = series <= target
            mask = mask & ~result.iloc[:, index].map(_is_missing)
        result = result.loc[mask]
    return result


def _number(value: Any) -> int | float:
    number = float(value)
    return int(number) if number.is_integer() else number


def _date_value(value: Any) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value))


def _aggregate(values: pd.Series, operation: str) -> int | float:
    if values.empty:
        raise AnalysisError("empty_group", "No rows matched the requested calculation")
    if operation == "sum": raw = values.sum()
    elif operation == "mean": raw = values.mean()
    elif operation == "min": raw = values.min()
    else: raw = values.max()
    if not math.isfinite(float(raw)):
        raise AnalysisError("numeric_range", "Calculation result is outside the supported numeric range")
    return _number(raw)


def _json_value(value: Any) -> Any:
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if hasattr(value, "item"):
        return value.item()
    return value


def inspect_distinct_column_values(file: ProjectFile, dataset: Dataset, settings: Settings,
                                   column_name: str, maximum: int = 500) -> tuple[list[str], bool]:
    """Inspect bounded, distinct source values for planner validation only."""
    try:
        path = original_path(file.storage_key, file.file_type, settings)
    except ProcessingError as exc:
        raise AnalysisError(exc.code, str(exc)) from exc
    if getattr(dataset, 'table_id', None):
        state = inspect_model(file, raiseerr=False)
        if state is None or state.session is None:
            raise AnalysisError('readiness_blocked', 'A scoped source session is required.')
        try:
            resolved = enforce_readiness(state.session, file, dataset, path, settings,
                                         AnalysisRequest(operation='row_count', sheet_index=dataset.sheet_index,
                                                         table_id=dataset.table_id))
        except ReadinessBlocked as exc:
            raise AnalysisError('readiness_blocked', str(exc)) from exc
        dataset = SimpleNamespace(**resolved.profile)
        frame = pd.DataFrame(resolved.rows, columns=range(dataset.column_count), dtype=object)
    else:
        frame = _load_frame(path, file, dataset, settings)
    index = _column_index(dataset, column_name)
    metadata = next(column for column in dataset.columns if int(column["sourceColumnIndex"]) == index + 1)
    _validate_observed_type(frame.iloc[:, index], metadata.get("dataType", "unknown"), column_name)
    distinct: list[str] = []
    seen: set[str] = set()
    for value in frame.iloc[:, index]:
        if _is_missing(value):
            continue
        normalized = _json_value(value)
        if isinstance(normalized, float) and normalized.is_integer():
            normalized = int(normalized)
        text = str(normalized)
        if text in seen:
            continue
        seen.add(text)
        if len(distinct) == maximum:
            return distinct, True
        distinct.append(text)
    return distinct, False


def analyze_dataset(file: ProjectFile, dataset: Dataset, settings: Settings,
                    request: AnalysisRequest, *, allowed_file_ids=None) -> tuple[dict[str, Any], dict[str, Any]]:
    """Return calculation and provenance; source bytes remain untouched."""
    if file.project_id != dataset.project_id or file.id != dataset.file_id:
        raise AnalysisError("invalid_source_scope", "Dataset does not belong to this project file")
    if file.file_type not in {"csv", "xlsx"}:
        raise AnalysisError("unsupported_type", "Only CSV and XLSX datasets can be analyzed")
    try:
        path = original_path(file.storage_key, file.file_type, settings)
    except ProcessingError as exc:
        raise AnalysisError(exc.code, str(exc)) from exc
    # All API and tool paths load the file through their scoped ORM session.
    state = inspect_model(file, raiseerr=False)
    readiness = {}
    resolved = None
    if state is not None:
        if state.session is None:
            raise AnalysisError("readiness_blocked", "A scoped source session is required.")
        try:
            resolved = enforce_readiness(state.session, file, dataset, path, settings, request,
                                         allowed_file_ids=allowed_file_ids)
        except ReadinessBlocked as exc:
            raise AnalysisError("readiness_blocked", str(exc)) from exc
    if resolved is None:
        frame = _load_frame(path, file, dataset, settings)
    else:
        readiness = resolved.provenance
        dataset = SimpleNamespace(**resolved.profile)
        frame = pd.DataFrame(resolved.rows, columns=range(dataset.column_count), dtype=object)
        first = readiness['source_header_row'] + 1
        frame.index = range(first, first + len(frame))
    factor = None
    if request.target_unit:
        try:
            factor = convert(Decimal(1), readiness.get('source_unit'), readiness.get('source_unit_scale'),
                             request.target_unit, request.target_unit_scale)
        except ValueError as exc:
            raise AnalysisError('readiness_blocked', str(exc)) from exc
    source_rows = len(frame)
    filtered = _apply_filters(frame, dataset, request.filters)
    matched_rows = len(filtered)
    operation = request.operation
    result: dict[str, Any]
    used_rows = 0
    aggregation = request.aggregation

    if operation == "row_count":
        result = {"count": matched_rows}
        used_rows = matched_rows
    elif operation in {"sum", "mean", "min", "max", "filtered_aggregation"}:
        index = _column_index(dataset, request.value_column or "")
        column = next(column for column in dataset.columns if column["sourceColumnIndex"] == index + 1)
        if column.get("dataType") != "number":
            raise AnalysisError("invalid_column_type", "Calculation column must have a consistent numeric type")
        values = _numeric_values(filtered.iloc[:, index])
        method = aggregation if operation == "filtered_aggregation" else operation
        aggregate = _aggregate(values, method)
        result = {method: aggregate}
        if factor is not None:
            converted = Decimal(str(aggregate)) * factor
            result = {method: _number(converted), 'originalValue': aggregate}
            readiness.update(target_unit=request.target_unit, target_unit_scale=request.target_unit_scale)
        used_rows = len(values)
        aggregation = method
    elif operation in {"group_by_sum", "group_by_mean"}:
        group_index = _column_index(dataset, request.group_by_column or "")
        value_index = _column_index(dataset, request.value_column or "")
        group_metadata = dataset.columns[group_index]
        value_metadata = dataset.columns[value_index]
        if group_metadata.get("dataType") in {"mixed", "unknown"}:
            raise AnalysisError("invalid_column_type", "Group column has an inconsistent type")
        _validate_observed_type(frame.iloc[:, group_index], group_metadata.get("dataType", "unknown"), request.group_by_column or "")
        if value_metadata.get("dataType") != "number":
            raise AnalysisError("invalid_column_type", "Calculation column must have a consistent numeric type")
        groups = filtered.iloc[:, group_index]
        if any(_is_missing(value) for value in groups):
            raise AnalysisError("missing_values", "Selected group column contains missing values")
        values = _numeric_values(filtered.iloc[:, value_index])
        pairs = pd.DataFrame({"group": list(groups), "value": list(values)})
        method = "sum" if operation == "group_by_sum" else "mean"
        if pairs.empty:
            raise AnalysisError("empty_group", "No rows matched the requested calculation")
        grouped = pairs.groupby("group", sort=True, dropna=False)["value"].agg(method)
        result = {"groups": [{"value": _json_value(label), method: _number(value)} for label, value in grouped.items()]}
        used_rows = len(values)
        aggregation = method
    elif operation in {'weighted_average', 'aggregate_ratio'}:
        if resolved is None:
            raise AnalysisError('readiness_blocked', 'Confirmed source definitions are required.')
        value_index = _column_index(dataset, request.value_column)
        denominator_index = _column_index(dataset, request.denominator_column)
        if any(dataset.columns[index]['dataType'] != 'number' for index in (value_index, denominator_index)):
            raise AnalysisError('invalid_column_type', 'Both selected columns must be numeric.')
        values = _numeric_values(filtered.iloc[:, value_index])
        denominators = _numeric_values(filtered.iloc[:, denominator_index])
        if values.empty or (denominators < 0).any():
            raise AnalysisError('invalid_denominator', 'Select populated nonnegative weights or denominators.')
        denominator_total = _aggregate(denominators, 'sum')
        if denominator_total == 0:
            raise AnalysisError('invalid_denominator', 'The total weight or denominator is zero.')
        if operation == 'weighted_average':
            weighted_sum = _aggregate(values * denominators, 'sum')
            result = {'weightedAverage': _number(weighted_sum / denominator_total),
                      'weightedSum': weighted_sum, 'totalWeight': denominator_total}
        else:
            numerator = _aggregate(values, 'sum')
            try:
                scaled = convert(Decimal(str(denominator_total)), readiness['denominator_unit'],
                                 readiness['denominator_unit_scale'], readiness['source_unit'],
                                 readiness['source_unit_scale'])
            except ValueError as exc:
                raise AnalysisError('readiness_blocked', str(exc)) from exc
            result = {'ratio': _number(Decimal(str(numerator)) / scaled), 'numeratorTotal': numerator,
                      'denominatorTotal': denominator_total, 'denominatorInNumeratorUnit': _number(scaled)}
        used_rows = len(values)
    elif operation == "percentage_change":
        value_index = _column_index(dataset, request.value_column or "")
        comparison_index = _column_index(dataset, request.comparison_column or "")
        if dataset.columns[value_index].get("dataType") != "number":
            raise AnalysisError("invalid_column_type", "Calculation column must have a consistent numeric type")
        comparison = filtered.iloc[:, comparison_index]
        comparison_type = dataset.columns[comparison_index].get("dataType")
        if comparison_type in {"mixed", "unknown"}:
            raise AnalysisError("invalid_column_type", "Comparison column has an inconsistent type")
        _validate_observed_type(frame.iloc[:, comparison_index], comparison_type, request.comparison_column or "")
        if any(_is_missing(value) for value in comparison):
            raise AnalysisError("missing_values", "Selected comparison column contains missing values")
        baseline_value = _filter_value(request.baseline_value, comparison_type)
        comparison_value = _filter_value(request.comparison_value, comparison_type)
        if comparison_type == "date":
            try:
                comparison = comparison.map(_date_value)
            except (TypeError, ValueError) as exc:
                raise AnalysisError("invalid_date_data", "Comparison column contains invalid dates") from exc
        elif comparison_type == "number":
            comparison = _numeric_filter_series(comparison)
        baseline_match = comparison == baseline_value
        comparison_match = comparison == comparison_value
        baseline_values = _numeric_values(filtered.loc[baseline_match].iloc[:, value_index])
        comparison_values = _numeric_values(filtered.loc[comparison_match].iloc[:, value_index])
        baseline = _aggregate(baseline_values, aggregation or "sum")
        current = _aggregate(comparison_values, aggregation or "sum")
        if baseline == 0:
            raise AnalysisError("zero_baseline", "Percentage change is undefined for a zero baseline")
        change = (current - baseline) / baseline * 100
        if not math.isfinite(change):
            raise AnalysisError("numeric_range", "Percentage change is outside the supported numeric range")
        result = {"baseline": {"value": _json_value(baseline_value), "aggregate": baseline,
                               "rowCount": len(baseline_values)},
                  "comparison": {"value": _json_value(comparison_value), "aggregate": current,
                                 "rowCount": len(comparison_values)},
                  "percentageChange": _number(change)}
        used_rows = len(baseline_values) + len(comparison_values)
    else:  # Schema validation makes this unreachable; keep the service fail-closed.
        raise AnalysisError("unsupported_operation", "This analysis operation is not supported")

    provenance = {
        "project_id": file.project_id,
        "file_id": file.id,
        "file_name": file.original_filename,
        "sheet_index": dataset.sheet_index,
        "sheet_name": dataset.sheet_name,
        "operation": operation,
        "value_column": request.value_column,
        "group_by_column": request.group_by_column,
        "filters": [item.model_dump(mode="json", by_alias=True) for item in request.filters],
        "aggregation": aggregation,
        "source_row_count": source_rows,
        "matched_row_count": matched_rows,
        "used_row_count": used_rows,
    }
    if resolved is not None:
        filters_rows = filtered.index
        if operation == 'percentage_change':
            filters_rows = filtered.loc[baseline_match | comparison_match].index
        readiness['matched_source_rows'] = list(filters_rows[:100])
        readiness['matched_source_rows_truncated'] = len(filters_rows) > 100
    provenance.update(readiness)
    return result, provenance
