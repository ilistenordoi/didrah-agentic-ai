'use client';

import { useEffect, useRef, useState } from 'react';
import { DidrahApiError } from '@/lib/api-http';
import { projectFileApi, type DocumentExtraction, type ProjectFileType } from '@/lib/project-file-api';

type Method = 'standard' | 'ocr';

function errorLabel(code: string | null): string {
  return ({ no_text: 'متنی پیدا نشد.', encrypted_pdf: 'PDF رمزگذاری شده است.',
    unreadable_document: 'خواندن سند ممکن نشد.', processing_limit: 'سند از محدودیت پردازش فراتر رفت.',
    source_unavailable: 'فایل اصلی پیدا نشد.', ocr_unavailable: 'Tesseract روی سرور نصب نیست.',
    ocr_languages_missing: 'داده‌های زبان فارسی و انگلیسی Tesseract موجود نیست.',
    ocr_timeout: 'زمان OCR به پایان رسید.', ocr_failed: 'OCR این صفحه انجام نشد.'
  } as Record<string, string>)[code ?? ''] ?? 'استخراج انجام نشد. دوباره تلاش کنید.';
}

function MethodPanel({ projectId, fileId, method, fileType }: { projectId: string; fileId: string; method: Method; fileType: ProjectFileType }) {
  const [result, setResult] = useState<DocumentExtraction | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const action = result?.status === 'extracted'
    ? method === 'ocr' ? 'اجرای مجدد OCR' : fileType === 'pdf' ? 'استخراج مجدد متن PDF' : 'استخراج مجدد متن'
    : method === 'ocr' ? 'استخراج با OCR' : fileType === 'pdf' ? 'استخراج متن PDF' : 'استخراج متن';

  useEffect(() => {
    let active = true;
    projectFileApi.extraction(projectId, fileId, method).then(value => {
      if (active) { setResult(value); setLoading(false); }
    }).catch((cause: unknown) => {
      if (active) { setError(cause instanceof DidrahApiError ? cause.message : 'وضعیت استخراج دریافت نشد.'); setLoading(false); }
    });
    return () => { active = false; };
  }, [projectId, fileId, method]);

  async function extract() {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    setError('');
    try { setResult(await projectFileApi.extract(projectId, fileId, method)); }
    catch (cause) {
      setError(cause instanceof DidrahApiError ? cause.message : 'استخراج انجام نشد.');
      try {
        const latest = await projectFileApi.extraction(projectId, fileId, method);
        setResult(latest);
        if (latest.errorCode) setError(errorLabel(latest.errorCode));
      } catch { /* Keep the original request error. */ }
    } finally { setWorking(false); lock.current = false; }
  }

  return <div className="document-method">
    <strong>{method === 'ocr' ? 'OCR فارسی و انگلیسی' : fileType === 'pdf' ? 'متن PDF' : 'متن سند'}</strong>
    <p>{loading ? 'در حال دریافت وضعیت…' : result?.status === 'extracted' ? `متن استخراج شد · ${result.segmentCount} بخش` :
      result?.status === 'empty' ? 'متن پیدا نشد' : result?.status === 'failed' ? 'استخراج ناموفق' : 'هنوز استخراج نشده'}</p>
    {result?.status === 'extracted' && <p className="dataset-warning">کیفیت: {result.qualityStatus === 'needs_review' ? 'نیازمند بازبینی' : 'تأییدنشده'}</p>}
    {result?.qualityWarnings.includes('suspect_characters') && <p className="dataset-warning">نشانه‌های خرابی نویسه در متن دیده شد.</p>}
    {result?.qualityWarnings.includes('ocr_requires_review') && <p className="dataset-warning">OCR ممکن است واژه‌ها یا ترتیب جدول را اشتباه بخواند.</p>}
    {result?.errorCode && !error && <p className="form-error">{errorLabel(result.errorCode)}</p>}
    <button className="secondary-button" type="button" disabled={working || loading} aria-busy={working} onClick={extract}>{working ? 'در حال استخراج…' : action}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
    {result?.status === 'extracted' && <details><summary>پیش‌نمایش با ارجاع منبع</summary>
      {result.segmentCount > 10 && <p>۱۰ بخش نخست نمایش داده می‌شود.</p>}
      <ol>{result.segments.slice(0, 10).map(segment => <li key={segment.id}>
        <strong>{segment.pageNumber ? `صفحه ${segment.pageNumber}` : `خط ${segment.startLine} تا ${segment.endLine}`}</strong>
        <p dir="auto">{segment.text.slice(0, 320)}{segment.text.length > 320 ? '…' : ''}</p>
      </li>)}</ol>
    </details>}
  </div>;
}

export function DocumentExtractionPanel({ projectId, fileId, fileType }: { projectId: string; fileId: string; fileType: ProjectFileType }) {
  return <div className="document-extraction">
    <p className="extraction-caveat">متن استخراج‌شده هنوز بازبینی یا با هوش مصنوعی تحلیل نشده و به‌عنوان شاهد تأییدشده محسوب نمی‌شود.</p>
    <div className="document-methods">
      <MethodPanel projectId={projectId} fileId={fileId} method="standard" fileType={fileType} />
      {fileType === 'pdf' && <MethodPanel projectId={projectId} fileId={fileId} method="ocr" fileType={fileType} />}
    </div>
  </div>;
}
