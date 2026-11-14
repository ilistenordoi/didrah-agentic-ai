"""Bounded, deterministic structural inspection. Source values are data, never instructions."""
import csv
import re
import time
import zipfile
from xml.etree.ElementTree import ParseError
from datetime import date, datetime
from pathlib import Path
from typing import Any
import pandas as pd
from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException
from app.core.config import Settings

class ProcessingError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def original_path(storage_key: str, file_type: str, settings: Settings) -> Path:
    root = settings.file_storage_dir.expanduser().resolve()
    if Path(storage_key).name != storage_key or not storage_key.endswith(f'.{file_type}'):
        raise ProcessingError('source_unavailable', 'Stored source file is unavailable')
    path = (root / storage_key).resolve()
    if path.parent != root or not path.is_file():
        raise ProcessingError('source_unavailable', 'Stored source file is unavailable')
    return path


def _limited_rows(rows, settings: Settings, started: float):
    result = []
    width = 0
    for row in rows:
        if time.monotonic() - started > 15:
            raise ProcessingError('processing_limit', 'Processing time limit exceeded')
        if len(result) >= settings.max_dataset_rows + 1:
            raise ProcessingError('processing_limit', 'Row limit exceeded')
        width = max(width, len(row))
        if width > settings.max_dataset_columns or (len(result) + 1) * max(width, 1) > settings.max_dataset_cells:
            raise ProcessingError('processing_limit', 'Column or cell limit exceeded')
        if any(isinstance(value, str) and len(value) > 10_000 for value in row):
            raise ProcessingError('processing_limit', 'Cell text limit exceeded')
        result.append(list(row))
    return result


def _classify(value: Any) -> str:
    if isinstance(value, bool): return 'boolean'
    if isinstance(value, (int, float)) and not isinstance(value, bool): return 'number'
    if isinstance(value, (date, datetime)): return 'date'
    if isinstance(value, str):
        if re.fullmatch(r'[+-]?(?:\d+\.?\d*|\.\d+)', value.strip()): return 'number'
        if re.fullmatch(r'\d{4}-\d{2}-\d{2}', value.strip()):
            try:
                date.fromisoformat(value.strip())
                return 'date'
            except ValueError:
                return 'text'
    return 'text'


def summarize(rows: list[list[Any]], sheet_index: int, sheet_name: str | None) -> dict:
    if not rows or all(value is None or value == '' for row in rows for value in row):
        return dict(sheet_index=sheet_index, sheet_name=sheet_name, row_count=0, column_count=0,
                    null_count=0, duplicate_row_count=0, columns=[],
                    observations=[{'code': 'empty_dataset', 'message': 'No populated cells found'}], concerns=[])
    headers = rows[0]
    width = max(map(len, rows))
    headers = headers + [None] * (width - len(headers))
    observations, concerns = [], []
    names = []
    seen = set()
    for index, raw in enumerate(headers, 1):
        name = '' if raw is None else str(raw).strip()
        if not name:
            observations.append({'code': 'unnamed_header', 'column': index, 'row': 1})
            name = f'Column {index}'
        elif name in seen:
            observations.append({'code': 'repeated_header', 'column': index, 'row': 1, 'name': name})
        seen.add(name)
        names.append(name)
    data = []
    for source_row, row in enumerate(rows[1:], 2):
        if len(row) != width:
            observations.append({'code': 'uneven_row', 'row': source_row, 'actualColumns': len(row)})
        data.append((row + [None] * width)[:width])
    frame = pd.DataFrame(data, columns=range(width))
    duplicate_count = int(frame.duplicated().sum()) if data else 0
    columns = []
    total_nulls = 0
    for index in range(width):
        values = [row[index] for row in data]
        nulls = sum(value is None or value == '' for value in values)
        total_nulls += nulls
        types = sorted({_classify(value) for value in values if value is not None and value != ''})
        inferred = types[0] if len(types) == 1 else ('mixed' if types else 'unknown')
        if len(types) > 1:
            concerns.append({'code': 'mixed_types', 'column': index + 1, 'types': types})
        columns.append({'name': names[index], 'sourceColumnIndex': index + 1,
                        'dataType': inferred, 'nullCount': nulls})
    return dict(sheet_index=sheet_index, sheet_name=sheet_name, row_count=len(data),
                column_count=width, null_count=total_nulls, duplicate_row_count=duplicate_count,
                columns=columns, observations=observations, concerns=concerns)


def inspect_file(path: Path, file_type: str, settings: Settings) -> list[dict]:
    started = time.monotonic()
    try:
        if file_type == 'csv':
            with path.open('r', encoding='utf-8-sig', newline='') as source:
                rows = _limited_rows(csv.reader(source, strict=True), settings, started)
            return [summarize(rows, 0, None)]
        if file_type == 'xlsx':
            workbook = load_workbook(path, read_only=True, data_only=True, keep_links=False)
            try:
                if len(workbook.worksheets) > 30:
                    raise ProcessingError('processing_limit', 'Worksheet limit exceeded')
                return [summarize(_limited_rows(sheet.iter_rows(values_only=True), settings, started),
                                  index, sheet.title) for index, sheet in enumerate(workbook.worksheets)]
            finally:
                workbook.close()
        raise ProcessingError('unsupported_type', 'Only CSV and XLSX files can be processed')
    except (UnicodeError, csv.Error, ValueError, OSError, KeyError, zipfile.BadZipFile,
            InvalidFileException, ParseError) as exc:
        raise ProcessingError('unreadable_data', 'The source data could not be read') from exc
