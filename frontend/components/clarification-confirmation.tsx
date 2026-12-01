'use client';

import { useState } from 'react';
import { createApiRequest } from '@/lib/api-http';
import { projectApiBaseUrl } from '@/lib/project-api';
import { projectFileApi } from '@/lib/project-file-api';
import type { ContinuationConfirmation } from '@/lib/strategy-api';

type Table = {
  sheet_index: number; sheet_name: string | null; first_row: number; last_row: number;
  header_candidates: number[]; columns: number[];
  columns_profile: { column: number; name: string }[];
  findings: { category: string; column?: number; rows?: number[] }[];
};
type Report = { sourceVersionId: string; tables: Table[] };

const units = { count: 'تعداد', rial: 'ریال', toman: 'تومان', percent: 'درصد', ratio: 'نسبت',
  kg: 'کیلوگرم', g: 'گرم', liter: 'لیتر', ml: 'میلی‌لیتر' };

export function ClarificationConfirmation({ projectId, disabled }: { projectId: string; disabled: boolean }) {
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [fileId, setFileId] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [tableIndex, setTableIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const table = report?.tables[tableIndex];

  async function loadFiles() {
    setLoading(true);
    setError('');
    try {
      const items = await projectFileApi.list(projectId);
      setFiles(items.filter(file => file.fileType === 'csv' || file.fileType === 'xlsx')
        .map(file => ({ id: file.id, name: file.originalFilename })));
    } catch {
      setError('فهرست فایل‌ها در دسترس نیست.');
    } finally { setLoading(false); }
  }

  async function inspect() {
    setLoading(true);
    setError('');
    setReport(null);
    try {
      const request = createApiRequest(projectApiBaseUrl);
      const value = await request<Report>('projects/' + encodeURIComponent(projectId) + '/files/' +
        encodeURIComponent(fileId) + '/readiness', { method: 'POST' });
      if (typeof value?.sourceVersionId !== 'string' || !Array.isArray(value.tables)) throw new Error();
      setTableIndex(0);
      setReport(value);
      if (!value.tables.length) setError('جدولی در فایل شناسایی نشد.');
    } catch {
      setError('گزارش ساختار فایل در دسترس نیست.');
    } finally { setLoading(false); }
  }

  return <details>
    <summary>در صورت نیاز، تعریف و واحد یک ستون را تأیید کنید</summary>
    <button type="button" className="secondary-button" disabled={disabled || loading} onClick={loadFiles}>
      دریافت فایل‌های پروژه
    </button>
    {!!files.length && <label>فایل <select value={fileId} disabled={disabled || loading}
      onChange={event => { setFileId(event.target.value); setReport(null); }}>
      <option value="">انتخاب فایل</option>
      {files.map(file => <option value={file.id} key={file.id}>{file.name}</option>)}
    </select></label>}
    {fileId && <button type="button" className="secondary-button" onClick={inspect} disabled={disabled || loading}>
      مشاهده جدول‌ها
    </button>}
    {error && <p role="alert">{error}</p>}
    {table && report && <>
      <label>جدول <select value={tableIndex} onChange={event => setTableIndex(Number(event.target.value))}>
        {report.tables.map((item, index) => <option key={index} value={index}>
          {item.sheet_name ?? 'CSV'} · ردیف {item.first_row} تا {item.last_row}
        </option>)}
      </select></label>
      {!!table.findings.length && <ul>{table.findings.map((item, index) => <li key={index}>
        {{ header_confirmation: 'نیاز به تأیید سربرگ', missing_values: 'مقادیر خالی',
          ambiguous_units: 'ابهام در واحد', undefined_metric: 'تعریف شاخص مشخص نیست',
          duplicate_rows: 'ردیف‌های تکراری' }[item.category] ?? 'یافته در ساختار داده'}
        {item.column ? ' · ستون ' + item.column : ''}{item.rows?.length ? ' · ردیف ' + item.rows.join('، ') : ''}
      </li>)}</ul>}
      <label><input type="checkbox" name="confirmSource" value="yes" /> هنگام ادامه، تعریف زیر ثبت شود</label>
      <input type="hidden" name="confirmationFile" value={fileId} />
      <input type="hidden" name="sourceVersion" value={report.sourceVersionId} />
      <input type="hidden" name="sheetIndex" value={table.sheet_index} />
      <input type="hidden" name="firstRow" value={table.first_row} />
      <div key={tableIndex}>
        <label>ردیف سربرگ <select name="headerRow"><option value="">انتخاب</option>
          {table.header_candidates.map(row => <option key={row}>{row}</option>)}
        </select></label>
        <label>ستون شاخص <select name="metricColumn"><option value="">انتخاب</option>
          {table.columns.map(column => <option key={column} value={column}>
            {table.columns_profile.find(item => item.column === column)?.name ?? 'ستون ' + column}
          </option>)}
        </select></label>
        <label>تعریف شاخص <input name="metricDefinition" maxLength={500}/></label>
        <label>موضوع داده <input name="tableEntity" maxLength={200}/></label>
        <label>معنای هر ردیف <input name="tableGranularity" maxLength={200}/></label>
        <label>واحد <select name="metricUnit"><option value="">انتخاب</option>
          {Object.entries(units).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <label>مقیاس <select name="metricScale">
          <option value="1">واحد</option><option value="1000">هزار</option>
          <option value="1000000">میلیون</option><option value="1000000000">میلیارد</option>
        </select></label>
        <label>شیوه تجمیع <select name="metricAggregation">
          <option value="unknown">نامشخص</option><option value="additive">قابل جمع</option>
          <option value="mean">میانگین ساده</option><option value="non_additive">غیرقابل جمع</option>
        </select></label>
      </div>
    </>}
  </details>;
}

export function readConfirmation(form: HTMLFormElement, rationale: string): ContinuationConfirmation | undefined {
  const data = new FormData(form);
  if (data.get('confirmSource') !== 'yes') return undefined;
  const value = (key: string) => String(data.get(key) ?? '').trim();
  if (['headerRow', 'metricColumn', 'metricDefinition', 'tableEntity', 'tableGranularity', 'metricUnit']
    .some(key => !value(key))) throw new Error('برای ثبت تأیید، سربرگ، ستون، موضوع، معنای ردیف، تعریف و واحد را کامل کنید.');
  return {
    fileId: value('confirmationFile'), sourceVersionId: value('sourceVersion'),
    definition: {
      sheetIndex: Number(value('sheetIndex')), firstRow: Number(value('firstRow')),
      headerRow: Number(value('headerRow')), entity: value('tableEntity'), granularity: value('tableGranularity'),
      rationale: rationale.slice(0, 1000), mergeColumns: true, columns: [{
        column: Number(value('metricColumn')), role: 'measure', definition: value('metricDefinition'),
        unit: value('metricUnit'), scale: Number(value('metricScale')), aggregation: value('metricAggregation'),
      }],
    },
  };
}
