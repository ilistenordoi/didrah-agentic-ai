'use client';

import { FormEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ClarificationConfirmation, readConfirmation } from './clarification-confirmation';
import { formatDate } from '@/lib/projects';
import { DidrahApiError, isBackendModeEnabled, projectApiBaseUrl } from '@/lib/project-api';
import {
  createStrategyApi,
  type CalculationEvidence,
  type ManagerDecision,
  type PersistentRun,
  type StrategyConsultation as ConsultationResult,
} from '@/lib/strategy-api';
import { clearPendingQuestion, getPendingQuestion, subscribePendingQuestion } from '@/lib/question-handoff';
import type { WorkspaceStageId } from '@/lib/workspace-navigation';

const strategyApi = createStrategyApi(projectApiBaseUrl);
type DecisionListState =
  | { status: 'loading' }
  | { status: 'ready'; decisions: ManagerDecision[] }
  | { status: 'error'; message: string };

function errorText(error: unknown, fallback: string): string {
  return error instanceof DidrahApiError ? error.message : fallback;
}

function qualityStatus(status: string | null): string {
  if (status === 'needs_review') return 'نیازمند بازبینی انسانی';
  if (status === 'unverified') return 'تأییدنشده';
  return status ?? 'وضعیت کیفیت مشخص نیست';
}

function warningText(code: string): string {
  const warnings: Record<string, string> = {
    suspect_characters: 'وجود نویسه‌های مشکوک؛ متن را با فایل اصلی تطبیق دهید.',
    low_text_quality: 'کیفیت متن استخراج‌شده نیازمند بررسی است.',
  };
  return warnings[code] ?? `هشدار منبع: ${code}`;
}

function omittedFieldLabel(field: string): string {
  const labels: Record<string, string> = {
    strategic_assessment: 'ارزیابی راهبردی',
    evidence_assessment: 'ارزیابی کفایت شواهد', contradictions: 'تعارض‌ها',
    evidence_source_ids: 'انتخاب منابع', inferences: 'برداشت‌ها و استنباط‌ها',
    alternatives: 'گزینه‌های راهبردی', assumptions: 'فرض‌ها',
    missing_information: 'اطلاعات موردنیاز', limitations: 'محدودیت‌ها',
    calculation_ids: 'ارجاع به محاسبه',
  };
  return labels[field] ?? field;
}

function calculationStatusLabel(status: ConsultationResult['calculationStatus']): string {
  if (status === 'executed') return 'محاسبه قطعی انجام شد';
  if (status === 'needs_clarification') return 'برای محاسبه ابهام وجود داشت';
  if (status === 'calculation_failed') return 'محاسبه با خطا روبه‌رو شد';
  return 'محاسبه مناسبی از این پرسش شناسایی نشد';
}

function sourceLocation(source: ConsultationResult['evidence'][number]): string {
  if (source.pageNumber !== null) return `صفحه ${source.pageNumber}`;
  if (source.startLine !== null) {
    return source.endLine !== null && source.endLine !== source.startLine
      ? `خط ${source.startLine} تا ${source.endLine}`
      : `خط ${source.startLine}`;
  }
  if (source.sheetIndex !== null) {
    return source.sheetName ? `برگه ${source.sheetIndex + 1}: ${source.sheetName}` : 'داده CSV';
  }
  return 'موقعیت در فایل مشخص نشده';
}

function objectLabel(value: Record<string, unknown>): string {
  if (typeof value.code === 'string') {
    const labels: Record<string, string> = {
      empty_dataset: 'برگه خالی', unnamed_header: 'ستون بدون عنوان',
      repeated_header: 'عنوان ستون تکراری', mixed_types: 'نوع داده ترکیبی',
    };
    return labels[value.code] ?? value.code;
  }
  return Object.entries(value).map(([key, item]) => `${key}: ${String(item)}`).join(' · ');
}

function EvidenceCard({ source }: { source: ConsultationResult['evidence'][number] }) {
  const isDataset = source.kind === 'dataset_schema';
  return <article className="consult-evidence-card">
    <div className="consult-evidence-heading">
      <div>
        <strong>{source.fileName}</strong>
        <span>{isDataset ? 'فراداده ساخت‌یافته' : source.method === 'ocr' ? 'استخراج OCR' : 'متن استخراج‌شده'} · {sourceLocation(source)}</span>
      </div>
      <span className="consult-quality">{qualityStatus(source.qualityStatus)}</span>
    </div>
    <p className="consult-source-id">شناسه منبع: <code dir="ltr">{source.sourceId}</code></p>
    {!isDataset && source.excerpt && <blockquote dir="auto">{source.excerpt}</blockquote>}
    {isDataset && <div className="consult-dataset-meta">
      <span>{source.rowCount === null ? 'تعداد ردیف نامشخص' : `${source.rowCount} ردیف`}</span>
      <span>{source.columnCount === null ? 'تعداد ستون نامشخص' : `${source.columnCount} ستون`}</span>
      {source.columns?.map((column, index) => <span key={index}>
        {typeof column.name === 'string' ? column.name : `ستون ${index + 1}`}
        {typeof column.dataType === 'string' ? ` (${column.dataType})` : ''}
      </span>)}
    </div>}
    {source.qualityWarnings.length > 0 && <ul className="consult-warning-list">
      {source.qualityWarnings.map((warning, index) => <li key={`${warning}-${index}`}>{warningText(warning)}</li>)}
    </ul>}
    {(source.observations?.length ?? 0) > 0 && <ul className="consult-warning-list">
      {source.observations?.map((item, index) => <li key={index}>مشاهده ساختاری: {objectLabel(item)}</li>)}
    </ul>}
    {(source.concerns?.length ?? 0) > 0 && <ul className="consult-warning-list">
      {source.concerns?.map((item, index) => <li key={index}>نیازمند توجه: {objectLabel(item)}</li>)}
    </ul>}
    {source.matchedTerms.length > 0 && <small className="consult-matched-terms">واژه‌های تطبیق‌یافته: {source.matchedTerms.join('، ')}</small>}
  </article>;
}

export function StrategyConsultation({
  projectId,
  activeStage,
  onQuestionInteraction,
  questionDraft,
  onQuestionDraftChange,
}: {
  projectId: string;
  activeStage: WorkspaceStageId;
  onQuestionInteraction: () => void;
  questionDraft: string | null;
  onQuestionDraftChange: (question: string) => void;
}) {
  const pendingQuestion = useSyncExternalStore(
    listener => subscribePendingQuestion(projectId, listener),
    () => getPendingQuestion(projectId),
    () => '',
  );
  const question = questionDraft ?? pendingQuestion;
  const [consultation, setConsultation] = useState<ConsultationResult | null>(null);
  const [clarificationAnswer, setClarificationAnswer] = useState('');
  const [adaptive, setAdaptive] = useState(false);
  const [run, setRun] = useState<PersistentRun | null>(null);
  const [calculationEvidence, setCalculationEvidence] = useState<CalculationEvidence | null>(null);
  const [consultationError, setConsultationError] = useState('');
  const [isConsulting, setIsConsulting] = useState(false);
  const consultLock = useRef(false);
  const [decisionList, setDecisionList] = useState<DecisionListState>(
    () => isBackendModeEnabled ? { status: 'loading' } : { status: 'ready', decisions: [] },
  );
  const [decisionReload, setDecisionReload] = useState(0);
  const [choice, setChoice] = useState<number | 'custom' | ''>('');
  const [customDecision, setCustomDecision] = useState('');
  const [rationale, setRationale] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [decisionSavedNotice, setDecisionSavedNotice] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const saveLock = useRef(false);

  useEffect(() => {
    if (!isBackendModeEnabled) return;
    let active = true;
    Promise.all([strategyApi.listDecisions(projectId), strategyApi.listRunDecisions(projectId)])
      .then(groups => groups.flat().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)))
      .then(decisions => {
      if (active) setDecisionList({ status: 'ready', decisions });
    }).catch((error: unknown) => {
      if (active) setDecisionList({ status: 'error', message: errorText(error, 'دریافت تصمیم‌های ثبت‌شده انجام نشد.') });
    });
    return () => { active = false; };
  }, [projectId, decisionReload]);

  async function reopenAnalysis() {
    if (consultLock.current) return;
    consultLock.current = true;
    setIsConsulting(true);
    setConsultationError('');
    try {
      const saved = await strategyApi.reopenRun(projectId);
      if (!saved) {
        setConsultationError('هنوز تحلیلی ثبت نشده است.');
        return;
      }
      setRun(saved);
      setChoice('');
      setConsultation(saved.response);
      setCalculationEvidence(saved.response?.calculationEvidence ?? null);
      onQuestionDraftChange(saved.question);
      if (!saved.response && !saved.investigation?.clarification) setConsultationError('نتیجه کامل برای این تحلیل ثبت نشده است (' + saved.status + ').');
    } catch (error) {
      setConsultationError(errorText(error, 'بازکردن تحلیل ذخیره شده انجام نشد.'));
    } finally {
      consultLock.current = false;
      setIsConsulting(false);
    }
  }

  async function submitConsultation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onQuestionInteraction();
    if (consultLock.current || isConsulting) return;
    if (!question.trim()) {
      setConsultationError('پرسش راهبردی را وارد کنید.');
      return;
    }
    if (!isBackendModeEnabled) {
      setConsultationError('اتصال backend برای مشاوره راهبردی تنظیم نشده است.');
      return;
    }
    consultLock.current = true;
    setIsConsulting(true);
    setConsultation(null);
    setChoice('');
    setConsultationError('');
    setDecisionError('');
    setDecisionSavedNotice('');
    try {
      setCalculationEvidence(null);
      setRun(null);
      const saved = await strategyApi.startRun(projectId, question.trim(), adaptive);
      setRun(saved);
      const response = saved.response;
      if (!response) {
        if (saved.investigation?.clarification) return;
        setConsultationError('نتیجه کامل برای این تحلیل ثبت نشده است (' + saved.status + ').');
        return;
      }
      setConsultation(response);
      setCalculationEvidence(response.calculationEvidence);
      onQuestionDraftChange(question.trim());
      clearPendingQuestion(projectId);
    } catch (error) {
      setConsultationError(errorText(error, 'مشاوره راهبردی انجام نشد. اتصال backend را بررسی و دوباره تلاش کنید.'));
    } finally {
      consultLock.current = false;
      setIsConsulting(false);
    }
  }

  async function continueInvestigation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (consultLock.current || !run?.clarificationId || !clarificationAnswer.trim()) return;
    consultLock.current = true;
    setIsConsulting(true);
    setConsultationError('');
    try {
      const answer = clarificationAnswer.trim();
      const confirmation = readConfirmation(event.currentTarget, answer);
      const updated = await strategyApi.continueRun(projectId, run.id, run.clarificationId, answer, confirmation);
      setRun(updated);
      setConsultation(updated.response);
      setCalculationEvidence(updated.response?.calculationEvidence ?? null);
      setChoice('');
      setClarificationAnswer('');
      if (!updated.response && !updated.investigation?.clarification) {
        setConsultationError('ادامه بررسی ثبت شد، اما نتیجه کامل در دسترس نیست.');
      }
    } catch (error) {
      setConsultationError(error instanceof Error ? error.message : 'ادامه بررسی انجام نشد. دوباره تلاش کنید.');
    } finally {
      consultLock.current = false;
      setIsConsulting(false);
    }
  }

  async function saveDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveLock.current || isSaving || !consultation || run?.status !== 'awaiting_decision') return;
    if (choice === '') {
      setDecisionError('یک گزینه را انتخاب کنید یا تصمیم خود را بنویسید.');
      return;
    }
    if (choice === 'custom' && !customDecision.trim()) {
      setDecisionError('متن تصمیم مدیر نمی‌تواند خالی باشد.');
      return;
    }
    saveLock.current = true;
    setIsSaving(true);
    setDecisionError('');
    setDecisionSavedNotice('');
    try {
      await strategyApi.saveRunDecision(projectId, run.id, choice, customDecision.trim(), rationale.trim());
      setRun({ ...run, status: 'completed' });
      setDecisionReload(value => value + 1);
      setDecisionSavedNotice('تصمیم شما با موفقیت در backend ثبت شد.');
      setChoice('');
      setCustomDecision('');
      setRationale('');
    } catch (error) {
      setDecisionError(errorText(error, 'تصمیم ذخیره نشد. اتصال backend را بررسی و دوباره تلاش کنید.'));
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  }

  return <>
  <section className="panel strategy-consultation" role="tabpanel" tabIndex={0} id={`workspace-panel-consultation-${projectId}`} aria-labelledby={`workspace-tab-consultation-${projectId}`} hidden={activeStage !== 'consultation'}>
    <div className="section-heading">
      <div><span className="section-kicker">پشتیبانی تصمیم · مسیر MVP</span><h2 id="strategy-consult-title">مشاوره راهبردی برند</h2></div>
      <span className="badge mvp-badge">مشاوره AI</span>
    </div>
    <p className="consult-advisory">خروجی مشاوره برای بررسی و تصمیم‌سازی است؛ تصمیم نهایی را شما به‌عنوان مدیر می‌گیرید.</p>
    {!isBackendModeEnabled && <div className="data-state error-state" role="status">برای استفاده از مشاوره و ثبت تصمیم، اتصال backend را در تنظیمات محلی frontend فعال کنید.</div>}
    <button className="secondary-button" type="button" onClick={reopenAnalysis}
      disabled={!isBackendModeEnabled || isConsulting || isSaving}>بازکردن آخرین تحلیل</button>
    <form className="consult-question-form" onSubmit={submitConsultation}>
      <label htmlFor={`strategy-question-${projectId}`}>پرسش راهبردی برند</label>
      <p className="field-hint" id={`strategy-question-hint-${projectId}`}>تحلیل در پروژه ذخیره می‌شود. برای بازیابی پس از تازه‌سازی، آخرین تحلیل را باز کنید.</p>
      <textarea
        id={`strategy-question-${projectId}`}
        value={question}
        onChange={event => { onQuestionInteraction(); onQuestionDraftChange(event.target.value); clearPendingQuestion(projectId); }}
        placeholder="مثلاً: برای بهبود اعتماد مشتریان به برند، چه گزینه‌هایی را باید بررسی کنیم؟"
        maxLength={2000}
        rows={4}
        disabled={!isBackendModeEnabled || isConsulting}
        aria-describedby={`strategy-question-hint-${projectId}`}
        aria-invalid={consultationError.includes('پرسش')}
      />
      <label>
        <input type="checkbox" checked={adaptive} disabled={isConsulting || isSaving}
          onChange={event => setAdaptive(event.target.checked)}/>
        بررسی تکمیلی منابع و محاسبات (ممکن است زمان بیشتری نیاز داشته باشد)
      </label>
      <div className="consult-form-actions">
        <button className="primary-button" type="submit" disabled={!isBackendModeEnabled || isConsulting || isSaving} aria-busy={isConsulting}>
          {isConsulting ? 'در حال بررسی منابع و داده‌ها…' : 'شروع بررسی راهبردی'}
        </button>
        {isConsulting && <span role="status">در حال یافتن منابع مرتبط و بررسی امکان محاسبه هستیم…</span>}
      </div>
      {consultationError && <p className="form-error" role="alert">{consultationError}</p>}
    </form>

    {run?.investigation?.clarification && <div className="consult-caveat" role="status">
      <strong>برای ادامه به توضیح شما نیاز است</strong>
      <p dir="auto">{run.investigation.clarification}</p>
      {run.clarificationId ? <form onSubmit={continueInvestigation}>
        <label>پاسخ شما
          <textarea value={clarificationAnswer} maxLength={1200} required disabled={isConsulting}
            onChange={event => setClarificationAnswer(event.target.value)} />
        </label>
        <p>پاسخ شما به بررسی قبلی پیوند می‌خورد.</p>
        <ClarificationConfirmation projectId={projectId} disabled={isConsulting}/>
        <button className="secondary-button" type="submit" disabled={isConsulting || !clarificationAnswer.trim()}>
          ادامه بررسی
        </button>
      </form> : <p>این درخواست در نسخه قبلی ثبت شده است. توضیح را به پرسش اضافه کنید و بررسی تازه‌ای آغاز کنید.</p>}
    </div>}
    {run?.originRunId && <p className="consult-caveat">این بررسی ادامه یک تحلیل قبلی است. نتیجه قبلی در پروژه حفظ شده است.</p>}
    {!!run?.investigation?.steps.length && <details className="consult-caveat">
      <summary>گام‌های بررسی منابع و محاسبات</summary>
      <ul>{run.investigation.steps.map((step, index) => <li key={index}>
        {{'tables.discover': 'بررسی جدول‌ها', 'dataset.calculate': 'محاسبه روی جدول',
          'question.calculate': 'برنامه‌ریزی محاسبه', 'evidence.search': 'جست‌وجوی شواهد'}[step.tool ?? ''] ?? 'بررسی اقدام'}
        {' · '}{step.code === 'readiness_blocked' ? 'نیازمند رفع ابهام منبع' :
          step.status === 'succeeded' ? 'انجام شد' : 'انجام نشد'}
      </li>)}</ul>
    </details>}
    {run?.investigation?.calculations.map(item => <details className="consult-caveat" key={item.id}>
      <summary>نتیجه محاسبه و منبع</summary>
      <p dir="auto">{String(item.provenance.fileName ?? '')}
        {item.provenance.sheetName ? ' · ' + String(item.provenance.sheetName) : ''}</p>
      <dl>{Object.entries(item.values).map(([field, value]) => <div key={field}>
        <dt>{{sum: 'مجموع', count: 'تعداد', mean: 'میانگین', weightedAverage: 'میانگین وزنی', ratio: 'نسبت'}[field] ?? field}</dt>
        <dd><bdi>{new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 4 }).format(value)}</bdi></dd>
      </div>)}</dl>
      {Array.isArray(item.provenance.matchedSourceRows) && <p>ردیف‌های منبع: <bdi>
        {item.provenance.matchedSourceRows.join('، ')}{item.provenance.matchedSourceRowsTruncated ? '…' : ''}
      </bdi></p>}
    </details>)}
    {calculationEvidence && <CalculationEvidencePanel evidence={calculationEvidence}/>}

    {consultation && <div className="consultation-result" aria-live="polite">
      <div className="consult-result-title"><span className="section-kicker">پاسخ مشاور · ثبت‌شده در پروژه</span><h3>ارزیابی مسئله</h3></div>
      {consultation.completenessStatus === 'partial' && <div className="consult-caveat" role="status">
        <strong>پاسخ مشاوره ناقص است</strong>
        <p>متن‌های ارائه‌شده حفظ شده‌اند؛ بخش‌های فهرست‌شده را مدل ارائه نکرده است. این پاسخ را مبنای ثبت گزینه راهبردی قرار ندهید.</p>
        <ul>{consultation.omittedFields.map(field => <li key={field}>{omittedFieldLabel(field)}</li>)}</ul>
      </div>}
      {consultation.strategicAssessment
        ? <p className="consult-assessment" dir="auto">{consultation.strategicAssessment}</p>
        : <p className="consult-empty-evidence">ارزیابی راهبردی در این مرحله کامل نشد و پاسخی برای نمایش وجود ندارد.</p>}
      {consultation.evidenceAssessment
        ? <ConsultList title="کفایت و محدودیت شواهد" items={[consultation.evidenceAssessment]}/>
        : <ConsultList title="کفایت و محدودیت شواهد" items={[]} omitted={consultation.omittedFields.includes('evidence_assessment')}/>}
      <section className="consult-result-section"><h3>تعارض‌های گزارش‌شده</h3>
        {consultation.omittedFields.includes('contradictions')
          ? <p className="consult-empty-evidence">مدل درباره تعارض‌ها پاسخی ارائه نکرده است.</p>
          : consultation.contradictions.length === 0
          ? <p className="consult-empty-evidence">تعارض مستندی گزارش نشد؛ این به معنی نبود تعارض نیست، چون مقایسه فقط بر اساس منابع بازیابی‌شده انجام می‌شود.</p>
          : <ul className="consult-text-list">{consultation.contradictions.map((item, index) => <li dir="auto" key={index}>{item.description}{item.sourceIds.length > 0 && ` · منابع: ${item.sourceIds.join('، ')}`}{item.calculationIds.length > 0 && ` · محاسبات: ${item.calculationIds.join('، ')}`}</li>)}</ul>}
      </section>
      {consultation.calculationStatus !== 'executed' && <div className="consult-caveat"><strong>{calculationStatusLabel(consultation.calculationStatus)}</strong><p>مشاوره بدون نتیجه عددی از فایل‌ها ادامه یافت؛ علت این محدودیت را بررسی کنید.</p>{consultation.calculationNotes.length > 0 && <details><summary>جزئیات انتخاب محاسبه</summary><ul>{consultation.calculationNotes.map((note, index) => <li dir="auto" key={index}>{note}</li>)}</ul></details>}</div>}
      <p className="consult-caveat">این ارزیابی خروجی مدل زبانی است و بازبینی انسانی یا تأیید واقعیت محسوب نمی‌شود.</p>

      <section className="consult-result-section"><h3>شواهد بازیابی‌شده ({consultation.evidence.length})</h3>
        {consultation.evidence.length === 0
          ? <p className="consult-empty-evidence">{consultation.omittedFields.includes('evidence_source_ids')
            ? 'مدل انتخاب منابع را در پاسخ خود مشخص نکرد؛ ارجاعی به شواهد پروژه نمایش داده نمی‌شود.'
            : 'برای این پرسش منبعی از همین پروژه انتخاب نشد؛ نتیجه را محدود و بدون پشتوانه منبع پروژه در نظر بگیرید.'}</p>
          : <div className="consult-evidence-list">{consultation.evidence.map(source => <EvidenceCard key={source.sourceId} source={source}/>)}</div>}
        {consultation.evidence.length > 0 && <p className="consult-caveat">وجود ارجاع به‌تنهایی درستی یک برداشت را ثابت نمی‌کند. وضعیت و هشدار هر منبع را بررسی کنید.</p>}
      </section>
      <ConsultList title="برداشت‌ها و استنباط‌ها" items={consultation.inferences} omitted={consultation.omittedFields.includes('inferences')}/>
      <section className="consult-result-section"><h3>گزینه‌های راهبردی</h3>{consultation.omittedFields.includes('alternatives') && <p className="consult-empty-evidence">مدل گزینه راهبردی ارائه نکرده است.</p>}<div className="consult-alternatives">
        {consultation.alternatives.map((alternative, index) => <article key={`${alternative.title}-${index}`} className="consult-alternative">
          <h4>{alternative.title}</h4><p dir="auto">{alternative.description}</p><p><strong>منطق مطرح‌شده:</strong> {alternative.rationale}</p>
          {alternative.citedSourceIds.length > 0 && <p className="consult-cited-ids">شناسه منابع اشاره‌شده: {alternative.citedSourceIds.map(id => <code dir="ltr" key={id}>{id}</code>)}</p>}
          {alternative.citedCalculationIds.length > 0 && <p className="consult-cited-ids">شناسه محاسبات اشاره‌شده: {alternative.citedCalculationIds.map(id => <code dir="ltr" key={id}>{id}</code>)}</p>}
          {alternative.risks.length > 0 && <div><strong>ریسک‌ها</strong><ul>{alternative.risks.map((risk, riskIndex) => <li dir="auto" key={riskIndex}>{risk}</li>)}</ul></div>}
        </article>)}
      </div></section>
      <ConsultList title="فرض‌ها" items={consultation.assumptions} omitted={consultation.omittedFields.includes('assumptions')}/>
      <ConsultList title="اطلاعات موردنیاز" items={consultation.missingInformation} omitted={consultation.omittedFields.includes('missing_information')}/>
      <ConsultList title="محدودیت‌ها" items={consultation.limitations} omitted={consultation.omittedFields.includes('limitations')}/>

    </div>}

  </section>
  <section className="panel manager-decision-area" role="tabpanel" tabIndex={0} id={`workspace-panel-decision-${projectId}`} aria-labelledby={`workspace-tab-decision-${projectId}`} hidden={activeStage !== 'decision'}>
    <div className="workspace-stage-heading decision-stage-heading"><span className="workspace-stage-number">۰۴</span><div><h2 id={`manager-decision-area-title-${projectId}`}>تصمیم مدیر و تاریخچه</h2><p>پیشنهادها مشورتی هستند؛ ثبت و تأیید تصمیم فقط با اقدام مدیر انجام می‌شود.</p></div></div>
    {consultation?.completenessStatus === 'partial' && <p className="consult-caveat">ثبت تصمیم از روی این پاسخ ناقص فعال نیست؛ پس از دریافت مشاوره کامل دوباره بررسی کنید.</p>}
    {consultation?.completenessStatus === 'complete' && run?.status === 'awaiting_decision' && <form className="manager-decision-form" onSubmit={saveDecision}>
      <div className="consult-result-title"><span className="section-kicker">تصمیم انسانی</span><h3>ثبت تصمیم نهایی</h3></div>
      <p className="field-hint">ثبت تصمیم فقط پس از انتخاب شما انجام می‌شود. این کار مشاوره را تأیید یا به منبع تأییدشده تبدیل نمی‌کند.</p>
      <fieldset>
        <legend>گزینش مدیر</legend>
        {consultation.alternatives.map((alternative, index) => <label className="decision-choice" key={`${alternative.title}-${index}`}>
          <input type="radio" name={`decision-choice-${projectId}`} checked={choice === index} onChange={() => setChoice(index)} disabled={isSaving}/>
          <span>انتخاب گزینه: <strong>{alternative.title}</strong></span>
        </label>)}
        <label className="decision-choice"><input type="radio" name={`decision-choice-${projectId}`} checked={choice === 'custom'} onChange={() => setChoice('custom')} disabled={isSaving}/><span>ثبت تصمیم نوشته‌شده توسط مدیر</span></label>
        {choice === 'custom' && <textarea aria-label="تصمیم نوشته‌شده توسط مدیر" value={customDecision} onChange={event => setCustomDecision(event.target.value)} maxLength={5000} rows={3} placeholder="تصمیم نهایی خود را بنویسید…" disabled={isSaving}/>}
      </fieldset>
      <label htmlFor={`manager-rationale-${projectId}`}>دلیل تصمیم (اختیاری)</label>
      <textarea id={`manager-rationale-${projectId}`} value={rationale} onChange={event => setRationale(event.target.value)} maxLength={5000} rows={3} placeholder="دلیل یا ملاحظات خود را ثبت کنید…" disabled={isSaving}/>
      <button className="primary-button" type="submit" disabled={isSaving} aria-busy={isSaving}>{isSaving ? 'در حال ذخیره…' : 'ثبت تصمیم مدیر'}</button>
      {decisionError && <p className="form-error" role="alert">{decisionError}</p>}
      {decisionSavedNotice && <p className="consult-saved-notice" role="status">{decisionSavedNotice}</p>}
    </form>}
    {run?.status === 'completed' && <p className="consult-saved-notice" role="status">{decisionSavedNotice || 'تصمیم این تحلیل قبلاً ثبت شده است.'}</p>}
    <section className="saved-decisions" aria-labelledby={`saved-decisions-title-${projectId}`}>
      <div className="consult-result-title"><span className="section-kicker">ثبت‌شده در backend</span><h3 id={`saved-decisions-title-${projectId}`}>تصمیم‌های مدیر</h3></div>
      {decisionList.status === 'loading' && <p role="status" className="data-state">در حال دریافت تصمیم‌های ثبت‌شده…</p>}
      {decisionList.status === 'error' && <div className="data-state error-state" role="alert"><p>{decisionList.message}</p><button className="secondary-button" type="button" onClick={() => { setDecisionList({ status: 'loading' }); setDecisionReload(value => value + 1); }}>تلاش دوباره</button></div>}
      {!isBackendModeEnabled && <p className="consult-empty-evidence">نمایش و ثبت تاریخچه تصمیم‌ها به اتصال backend نیاز دارد.</p>}
      {isBackendModeEnabled && decisionList.status === 'ready' && decisionList.decisions.length === 0 && <p className="consult-empty-evidence">هنوز تصمیمی برای این پروژه ثبت نشده است.</p>}
      {isBackendModeEnabled && decisionList.status === 'ready' && decisionList.decisions.length > 0 && <ul className="saved-decision-list">
        {decisionList.decisions.map(decision => <li key={decision.id}>
          <div className="saved-decision-heading"><strong>{decision.selectedAlternative ?? 'تصمیم مدیر'}</strong><time dateTime={decision.createdAt}>{formatDate(decision.createdAt)}</time></div>
          {decision.managerDecision && <p dir="auto">{decision.managerDecision}</p>}
          {decision.managerRationale && <p><strong>دلیل:</strong> {decision.managerRationale}</p>}
          {decision.consultationQuestion && <small>پرسش مرتبط: {decision.consultationQuestion}</small>}
        </li>)}
      </ul>}
    </section>
  </section>
  </>;
}

function ConsultList({ title, items, omitted = false }: { title: string; items: string[]; omitted?: boolean }) {
  return <section className="consult-result-section"><h3>{title}</h3>
    {items.length === 0 ? <p className="consult-empty-evidence">{omitted ? 'مدل این بخش را ارائه نکرده است.' : 'موردی گزارش نشده است.'}</p> : <ul className="consult-text-list">{items.map((item, index) => <li dir="auto" key={index}>{item}</li>)}</ul>}
  </section>;
}

function CalculationEvidencePanel({ evidence }: { evidence: CalculationEvidence }) {
  const resultLabel: Record<string, string> = {
    rowCount: 'تعداد ردیف', sum: 'مجموع', mean: 'میانگین', min: 'کمینه', max: 'بیشینه',
    percentageChange: 'درصد تغییر', baselineAggregate: 'مقدار پایه', comparisonAggregate: 'مقدار مقایسه',
  };
  const format = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString('fa-IR', { maximumFractionDigits: 4 }) : String(value ?? '—');
  const grouped = Array.isArray(evidence.result.groups) ? evidence.result.groups : [];
  return <section className="verified-calculation" aria-live="polite">
    <span className="section-kicker">محاسبه قطعی از ردیف‌های فایل · جدا از متن مشاوره</span>
    <h3>نتیجه محاسبه</h3>
    <dl>{Object.entries(evidence.result).filter(([, value]) => typeof value === 'number' && Number.isFinite(value)).map(([key, value]) => <div key={key}><dt>{resultLabel[key] ?? key}</dt><dd dir="ltr">{format(value)}{key === 'percentageChange' ? '٪' : ''}</dd></div>)}</dl>
    {grouped.length > 0 && <ul className="calculation-groups">{grouped.map((item, index) => {
      const row = typeof item === 'object' && item !== null ? item as Record<string, unknown> : {};
      const measure = Object.keys(row).find(key => key !== 'value');
      return <li key={index}><span dir="auto">{String(row.value ?? '—')}</span><strong dir="ltr">{measure ? format(row[measure]) : '—'}</strong></li>;
    })}</ul>}
    {['baseline', 'comparison'].map(key => {
      const period = evidence.result[key];
      if (typeof period !== 'object' || period === null || Array.isArray(period)) return null;
      const item = period as Record<string, unknown>;
      return <p className="calculation-period" key={key}>{key === 'baseline' ? 'پایه' : 'مقایسه'}: <strong>{String(item.value ?? '—')}</strong> · مقدار تجمیعی <bdi dir="ltr">{format(item.aggregate)}</bdi> · {format(item.rowCount)} ردیف</p>;
    })}
    <p className="calculation-integrity-note">این عدد از داده‌های بارگذاری‌شده و بر اساس محاسبه مشخص‌شده به‌دست آمده است؛ درستی واقعی داده‌های ورودی را تأیید نمی‌کند. واحد فقط در صورت وجود در فراداده قابل بیان است.</p>
    <details><summary>منبع و روش محاسبه</summary>
      <p>{String(evidence.provenance.fileName ?? '')} · شناسه فایل: <code dir="ltr">{String(evidence.provenance.fileId ?? '')}</code></p>
      {typeof evidence.provenance.sheetName === 'string' && <p>برگه: {evidence.provenance.sheetName}</p>}
      <pre dir="auto">{JSON.stringify({ plan: evidence.plan, provenance: evidence.provenance }, null, 2)}</pre>
    </details>
  </section>;
}
