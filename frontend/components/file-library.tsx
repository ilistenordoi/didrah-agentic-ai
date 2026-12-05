'use client';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { formatDate } from '@/lib/projects';
import { isBackendModeEnabled } from '@/lib/project-api';
import { projectFileApi, type ProjectFile, type DatasetSummary } from '@/lib/project-file-api';
import { DidrahApiError } from '@/lib/api-http';
import { DocumentExtractionPanel } from '@/components/document-extraction';
import { EvidenceSearch } from '@/components/evidence-search';
import { toggleFileExpansion } from '@/lib/file-expansion';

type FileListState =
  | { status: 'loading' }
  | { status: 'ready'; files: ProjectFile[] }
  | { status: 'error'; message: string };

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${new Intl.NumberFormat('fa-IR').format(Math.max(1, Math.round(bytes / 1024)))} کیلوبایت`;
  return `${new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} مگابایت`;
}

function issueLabel(code: string): string {
  return ({ empty_dataset: 'برگه خالی', unnamed_header: 'ستون بدون عنوان', repeated_header: 'عنوان ستون تکراری', uneven_row: 'تعداد ستون‌های ردیف ناسازگار', mixed_types: 'نوع داده ترکیبی' } as Record<string, string>)[code] ?? 'مسئله ساختاری';
}

function fileStatusLabel(status: ProjectFile['status']): string {
  if (status === 'uploaded') return 'بارگذاری‌شده · پردازش‌نشده';
  if (status === 'processing') return 'در حال پردازش';
  if (status === 'processed') return 'پردازش‌شده';
  return 'پردازش ناموفق';
}

export function FileLibrary({ projectId }: { projectId: string }) {
  const [listState, setListState] = useState<FileListState>(
    () => isBackendModeEnabled ? { status: 'loading' } : { status: 'ready', files: [] },
  );
  const [reloadVersion, setReloadVersion] = useState(0);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadError, setUploadError] = useState('');
  const [uploadProgress, setUploadProgress] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const uploadLock = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [summaries, setSummaries] = useState<Record<string, DatasetSummary[]>>({});
  const [expandedFileIds, setExpandedFileIds] = useState<string[]>([]);
  const [processingFile, setProcessingFile] = useState<string | null>(null);
  const [processingError, setProcessingError] = useState('');

  const [readiness, setReadiness] = useState<Record<string, { status: 'loading' | 'error' | 'ready'; text: string }>>({});

  async function inspectReadiness(fileId: string) {
    const update = (status: 'loading' | 'error' | 'ready', text: string) =>
      setReadiness(previous => ({ ...previous, [fileId]: { status, text } }));
    update('loading', 'در حال بررسی آمادگی داده…');
    try {
      const report = await projectFileApi.readiness(projectId, fileId);
      const tables = report.tableCount.toLocaleString('fa-IR');
      update('ready', report.status === 'clarification_required'
        ? `${tables} جدول یافت شد؛ ابهام منبع باید پیش از محاسبه برطرف شود.`
        : `${tables} جدول یافت شد؛ آمادگی ساختاری مشروط است و تعریف شاخص‌ها باید جداگانه بررسی شود.`);
    } catch (error) {
      update('error', error instanceof DidrahApiError ? error.message : 'بررسی آمادگی انجام نشد. دوباره تلاش کنید.');
    }
  }

  async function inspectFile(file: ProjectFile, process: boolean) {
    if (processingFile) return;
    setProcessingFile(file.id);
    setProcessingError('');
    try {
      const datasets = process
        ? await projectFileApi.process(projectId, file.id)
        : await projectFileApi.datasets(projectId, file.id);
      setSummaries(current => ({ ...current, [file.id]: datasets }));
      if (process) setListState({ status: 'ready', files: await projectFileApi.list(projectId) });
    } catch (error) {
      setProcessingError(error instanceof DidrahApiError ? error.message : 'بررسی ساختار داده انجام نشد. دوباره تلاش کنید.');
      if (process) {
        try { setListState({ status: 'ready', files: await projectFileApi.list(projectId) }); } catch { /* retain current list */ }
      }
    } finally {
      setProcessingFile(null);
    }
  }

  useEffect(() => {
    if (!isBackendModeEnabled) return;
    let active = true;
    projectFileApi.list(projectId).then(files => {
      if (active) setListState({ status: 'ready', files });
    }).catch((error: unknown) => {
      if (active) setListState({
        status: 'error',
        message: error instanceof DidrahApiError
          ? error.message
          : 'دریافت فهرست فایل‌ها انجام نشد. دوباره تلاش کنید.',
      });
    });
    return () => { active = false; };
  }, [projectId, reloadVersion]);

  async function submitUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploadLock.current) return;
    if (!selectedFiles.length) {
      setUploadError('ابتدا یک یا چند فایل انتخاب کنید.');
      return;
    }

    uploadLock.current = true;
    setIsUploading(true);
    setUploadError('');
    let uploadedCount = 0;
    const failures: string[] = [];
    for (const [index, file] of selectedFiles.entries()) {
      setUploadProgress(`در حال بارگذاری ${new Intl.NumberFormat('fa-IR').format(index + 1)} از ${new Intl.NumberFormat('fa-IR').format(selectedFiles.length)}: ${file.name}`);
      try {
        await projectFileApi.upload(projectId, file);
        uploadedCount += 1;
      } catch (error) {
        failures.push(error instanceof DidrahApiError ? `${file.name}: ${error.message}` : `${file.name}: بارگذاری انجام نشد.`);
      }
    }

    if (uploadedCount > 0) {
      try {
        const files = await projectFileApi.list(projectId);
        setListState({ status: 'ready', files });
        setSelectedFiles([]);
        if (fileInput.current) fileInput.current.value = '';
        setUploadError(failures.join(' '));
      } catch (error) {
        setListState({
          status: 'error',
          message: error instanceof DidrahApiError ? error.message : 'فهرست فایل‌ها تازه نشد. برای بارگذاری دوباره تلاش کنید.',
        });
        setUploadError(failures.join(' '));
      }
    } else {
      setUploadError(failures.join(' ') || 'بارگذاری فایل انجام نشد.');
    }
    setUploadProgress('');
    uploadLock.current = false;
    setIsUploading(false);
  }

  if (!isBackendModeEnabled) {
    return <section className="panel file-library"><div className="section-heading"><div><span className="section-kicker">اسناد پروژه</span><h2>کتابخانه فایل</h2></div></div><div className="data-state"><p>برای بارگذاری و نگهداری فایل‌ها، اتصال backend را در تنظیمات محلی frontend فعال کنید. فایل‌ها در localStorage ذخیره نمی‌شوند.</p></div></section>;
  }

  return <section className="panel file-library" aria-labelledby="file-library-title">
    <div className="section-heading"><div><span className="section-kicker">اسناد پروژه</span><h2 id="file-library-title">کتابخانه فایل</h2></div><span className="muted-count">فقط فایل‌های همین پروژه</span></div>
    <EvidenceSearch projectId={projectId} />
    <form className="file-upload-form" onSubmit={submitUpload}>
      <label htmlFor="project-files">انتخاب فایل برای این پروژه</label>
      <p className="field-hint" id="file-upload-hint">فرمت‌های مجاز: XLSX، CSV، PDF، DOCX، TXT و MD. سقف پیش‌فرض هر فایل ۱۰ مگابایت است.</p>
      <input ref={fileInput} id="project-files" type="file" accept=".xlsx,.csv,.pdf,.docx,.txt,.md" multiple disabled={isUploading} aria-describedby="file-upload-hint" onChange={event => { setSelectedFiles(Array.from(event.target.files ?? [])); setUploadError(''); }}/>
      <div className="file-upload-actions"><button className="primary-button" type="submit" disabled={isUploading} aria-busy={isUploading}>{isUploading ? 'در حال بارگذاری…' : 'بارگذاری فایل'}</button>{uploadProgress && <span className="upload-progress" role="status">{uploadProgress}</span>}</div>
      {uploadError && <p className="form-error" role="alert">{uploadError}</p>}
    </form>
    <div className="file-list-region" aria-live="polite">
      {listState.status === 'loading' && <div className="data-state" role="status">در حال دریافت فایل‌های پروژه…</div>}
      {listState.status === 'error' && <div className="data-state error-state" role="alert"><strong>فهرست فایل‌ها بارگذاری نشد</strong><p>{listState.message}</p><button className="secondary-button" type="button" onClick={() => { setListState({ status: 'loading' }); setReloadVersion(value => value + 1); }}>تلاش دوباره</button></div>}
      {listState.status === 'ready' && !listState.files.length && <div className="empty-state file-empty-state"><span className="empty-icon" aria-hidden="true">▧</span><strong>هنوز فایلی برای این پروژه بارگذاری نشده است</strong><p>فایل‌های افزوده‌شده فقط به همین پروژه پیوند داده می‌شوند.</p></div>}
      {processingError && <p className="form-error" role="alert">{processingError}</p>}
      {listState.status === 'ready' && listState.files.length > 0 && <div className="file-list">{listState.files.map(file => <details
        className="file-entry"
        key={file.id}
        open={expandedFileIds.includes(file.id)}
        onToggle={event => setExpandedFileIds(current => {
          const isOpen = event.currentTarget.open;
          return current.includes(file.id) === isOpen ? current : toggleFileExpansion(current, file.id);
        })}
      >
        <summary className="file-row">
          <span className="file-symbol" aria-hidden="true">{file.fileType.toUpperCase()}</span>
          <span className="file-main"><strong dir="auto" title={file.originalFilename}>{file.originalFilename}</strong><small>{file.fileType.toUpperCase()} <i>·</i> {formatFileSize(file.sizeBytes)}</small></span>
          <span className={`badge file-status file-status-${file.status}`}>{processingFile === file.id ? 'در حال بررسی…' : fileStatusLabel(file.status)}</span>
          <span className="file-expand-label">{expandedFileIds.includes(file.id) ? 'بستن جزئیات' : 'جزئیات فایل'}</span>
        </summary>
        <div className="file-details">
          <p className="file-full-name" dir="auto"><strong>نام کامل فایل:</strong> {file.originalFilename}</p>
          <p className="file-detail-meta">تاریخ بارگذاری: {formatDate(file.uploadedAt)} <span aria-hidden="true">·</span> حجم: {formatFileSize(file.sizeBytes)} <span aria-hidden="true">·</span> نوع: {file.fileType.toUpperCase()}</p>
          {['csv','xlsx'].includes(file.fileType) && <div className="file-actions">
            <button className="secondary-button" type="button" disabled={!!processingFile} onClick={() => inspectFile(file, true)}>{file.status === 'processed' ? 'بررسی مجدد ساختار داده' : 'بررسی ساختار داده'}</button>
            {file.status === 'processed' && <button className="secondary-button" type="button" disabled={!!processingFile} onClick={() => inspectFile(file, false)}>نمایش خلاصه ساختار</button>}
          </div>}
          {['csv','xlsx'].includes(file.fileType) && isBackendModeEnabled && <div className="file-actions">
            <button type="button" className="secondary-button" disabled={readiness[file.id]?.status === 'loading'}
              onClick={() => inspectReadiness(file.id)}>{readiness[file.id]?.status === 'error' ? 'تلاش دوباره برای بررسی آمادگی' : 'بررسی آمادگی برای تحلیل'}</button>
            {readiness[file.id] && <p className="field-hint" role={readiness[file.id].status === 'error' ? 'alert' : 'status'}>{readiness[file.id].text}</p>}
          </div>}
          {['pdf', 'docx', 'txt', 'md'].includes(file.fileType) && <DocumentExtractionPanel projectId={projectId} fileId={file.id} fileType={file.fileType} />}
          {summaries[file.id] && <div className="dataset-summaries">{summaries[file.id].map(dataset => <details key={dataset.id}>
            <summary>{dataset.sheetName ?? 'داده CSV'} · {dataset.rowCount} ردیف · {dataset.columnCount} ستون</summary>
            <p>{dataset.nullCount} مقدار خالی · {dataset.duplicateRowCount} ردیف تکراری</p>
            <ul>{dataset.columns.map(column => <li key={column.sourceColumnIndex}>{column.sourceColumnIndex}. {column.name} — {column.dataType} · {column.nullCount} خالی</li>)}</ul>
            {[...dataset.observations, ...dataset.concerns].map((item, index) => <p className="dataset-warning" key={index}>{issueLabel(item.code)}{'column' in item ? ` · ستون ${item.column}` : ''}{'row' in item ? ` · ردیف ${item.row}` : ''}</p>)}
          </details>)}</div>}
        </div>
      </details>)}</div>}
    </div>
  </section>;
}
