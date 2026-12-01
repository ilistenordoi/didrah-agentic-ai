"""Conservative table discovery without changing the existing ingestion contract."""
import csv
import io
import re
import time
import unicodedata
import zipfile
from dataclasses import dataclass

from openpyxl import load_workbook

from app.services.dataset_processing import ProcessingError, _limited_rows

_DIGITS = str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩يك', '01234567890123456789یک')


def normalize(value: str) -> str:
    return unicodedata.normalize('NFKC', value).translate(_DIGITS).strip().casefold()


@dataclass(frozen=True)
class Region:
    sheet_index: int
    sheet_name: str | None
    first_row: int
    last_row: int
    columns: tuple[int, ...]
    header_candidates: tuple[int, ...]


def populated(row):
    return {i for i, value in enumerate(row, 1) if value is not None and str(value).strip()}


def regions(rows, index, name):
    """Split vertically on blank records; keep ambiguous headers for review."""
    start = None
    for end, row in enumerate([*rows, []], 1):
        if populated(row):
            if start is None:
                start = end
            continue
        if start is None:
            continue
        block = rows[start - 1:end - 1]
        columns = sorted(set().union(*(populated(item) for item in block)))
        if len(block) >= 2:
            candidates = []
            for offset, candidate in enumerate(block[:5]):
                if offset + 1 == len(block):
                    break
                data_columns = sorted(set().union(*(populated(item) for item in block[offset + 1:])))
                candidate_columns = sorted(populated(candidate))
                values = [normalize(str(candidate[c - 1])) for c in candidate_columns]
                if (len(values) >= 1 and set(data_columns).issubset(candidate_columns) and len(set(values)) == len(values)
                        and all(re.search(r'[^\W\d_]', value) for value in values)):
                    candidates.append(start + offset)
            if len(candidates) == 1:
                columns = sorted(populated(rows[candidates[0] - 1]))
            yield Region(index, name, start, end - 1, tuple(columns), tuple(candidates))
        start = None


def read_tables(path, file_type, settings):
    if path.stat().st_size > settings.max_upload_size_bytes:
        raise ProcessingError('processing_limit', 'Source exceeds size limit')
    started = time.monotonic()
    if file_type == 'csv':
        raw = path.read_bytes()
        encoding = 'utf-16' if raw.startswith((b'\xff\xfe', b'\xfe\xff')) else 'utf-8-sig'
        value = raw.decode(encoding)
        try:
            delimiter = csv.Sniffer().sniff(value[:8192], delimiters=',;\t|').delimiter
        except csv.Error:
            # Try bounded candidate parsers. Require a unique repeated multi-column width.
            scores = {}
            for candidate in ',;\t|':
                sample = list(csv.reader(io.StringIO(value[:8192]), delimiter=candidate))
                scores[candidate] = sum(len(row) > 1 for row in sample)
            best = max(scores.values())
            winners = [candidate for candidate, score in scores.items() if score == best]
            if best and len(winners) != 1:
                raise ProcessingError('ambiguous_delimiter', 'Confirm the CSV delimiter')
            delimiter = winners[0] if best else ','
        rows = _limited_rows(csv.reader(io.StringIO(value), delimiter=delimiter, strict=True), settings, started)
        return [(0, None, rows)], {'encoding': encoding, 'delimiter': delimiter, 'rowCoordinates': 'CSV records'}
    if file_type != 'xlsx':
        raise ProcessingError('unsupported_type', 'Table discovery supports CSV and XLSX')
    with zipfile.ZipFile(path) as archive:
        if sum(item.file_size for item in archive.infolist()) > 64 * 1024 * 1024:
            raise ProcessingError('processing_limit', 'Expanded workbook exceeds size limit')
    book = load_workbook(path, read_only=True, data_only=True, keep_links=False)
    try:
        if len(book.worksheets) > 30:
            raise ProcessingError('processing_limit', 'Worksheet limit exceeded')
        tables, cells = [], 0
        for index, sheet in enumerate(book.worksheets):
            if (sheet.max_column or 0) > settings.max_dataset_columns:
                raise ProcessingError('processing_limit', 'Worksheet column limit exceeded')
            rows = _limited_rows(sheet.iter_rows(values_only=True), settings, started)
            cells += sum(len(row) for row in rows)
            if cells > settings.max_dataset_cells:
                raise ProcessingError('processing_limit', 'Workbook cell limit exceeded')
            tables.append((index, sheet.title, rows))
        return tables, {'rowCoordinates': 'worksheet rows'}
    finally:
        book.close()
