'use client';

import { FormEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { formatDate } from '@/lib/projects';
import { DidrahApiError, isBackendModeEnabled, projectApiBaseUrl } from '@/lib/project-api';
import {
  createStrategyApi,
  type ManagerDecision,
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
    strategyApi.listDecisions(projectId).then(decisions => {
      if (active) setDecisionList({ status: 'ready', decisions });
    }).catch((error: unknown) => {
      if (active) setDecisionList({ status: 'error', message: errorText(error, 'دریافت تصمیم‌های ثبت‌شده انجام نشد.') });
    });
    return () => { active = false; };
  }, [projectId, decisionReload]);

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
      setConsultation(await strategyApi.consult(projectId, question.trim()));
      onQuestionDraftChange(question.trim());
      clearPendingQuestion(projectId);
    } catch (error) {
      setConsultationError(errorText(error, 'مشاوره راهبردی انجام نشد. اتصال backend را بررسی و دوباره تلاش کنید.'));
    } finally {
      consultLock.current = false;
      setIsConsulting(false);
    }
  }

  async function saveDecision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveLock.current || isSaving || !consultation) return;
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
      const saved = await strategyApi.createDecision(projectId, {
        ...(choice === 'custom' ? { managerDecision: customDecision.trim() } : {
          selectedAlternative: consultation.alternatives[choice].title,
        }),
        ...(rationale.trim() ? { managerRationale: rationale.trim() } : {}),
        consultationQuestion: question.trim(),
      });
      setDecisionList(current => ({
        status: 'ready',
        decisions: [saved, ...(current.status === 'ready' ? current.decisions.filter(item => item.id !== saved.id) : [])],
      }));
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
    <form className="consult-question-form" onSubmit={submitConsultation}>
      <label htmlFor={`strategy-question-${projectId}`}>پرسش راهبردی برند</label>
      <p className="field-hint" id={`strategy-question-hint-${projectId}`}>پاسخ فقط برای همین نوبت در صفحه نگهداری می‌شود و پس از تازه‌سازی پاک خواهد شد.</p>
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
      <div className="consult-form-actions">
        <button className="primary-button" type="submit" disabled={!isBackendModeEnabled || isConsulting} aria-busy={isConsulting}>
          {isConsulting ? 'در حال بررسی…' : 'شروع مشاوره'}
        </button>
        {isConsulting && <span role="status">در حال دریافت پاسخ مشاور…</span>}
      </div>
      {consultationError && <p className="form-error" role="alert">{consultationError}</p>}
    </form>

    {consultation && <div className="consultation-result" aria-live="polite">
      <div className="consult-result-title"><span className="section-kicker">پاسخ مشاور · ذخیره‌نشده</span><h3>ارزیابی مسئله</h3></div>
      <p className="consult-assessment" dir="auto">{consultation.strategicAssessment}</p>
      <p className="consult-caveat">این ارزیابی خروجی مدل زبانی است و بازبینی انسانی یا تأیید واقعیت محسوب نمی‌شود.</p>

      <section className="consult-result-section"><h3>شواهد بازیابی‌شده ({consultation.evidence.length})</h3>
        {consultation.evidence.length === 0
          ? <p className="consult-empty-evidence">برای این پرسش منبعی از همین پروژه انتخاب نشد؛ نتیجه را محدود و بدون پشتوانه منبع پروژه در نظر بگیرید.</p>
          : <div className="consult-evidence-list">{consultation.evidence.map(source => <EvidenceCard key={source.sourceId} source={source}/>)}</div>}
        {consultation.evidence.length > 0 && <p className="consult-caveat">وجود ارجاع به‌تنهایی درستی یک برداشت را ثابت نمی‌کند. وضعیت و هشدار هر منبع را بررسی کنید.</p>}
      </section>
      <ConsultList title="برداشت‌ها و استنباط‌ها" items={consultation.inferences}/>
      <section className="consult-result-section"><h3>گزینه‌های راهبردی</h3><div className="consult-alternatives">
        {consultation.alternatives.map((alternative, index) => <article key={`${alternative.title}-${index}`} className="consult-alternative">
          <h4>{alternative.title}</h4><p dir="auto">{alternative.description}</p><p><strong>منطق مطرح‌شده:</strong> {alternative.rationale}</p>
          {alternative.citedSourceIds.length > 0 && <p className="consult-cited-ids">شناسه منابع اشاره‌شده: {alternative.citedSourceIds.map(id => <code dir="ltr" key={id}>{id}</code>)}</p>}
          {alternative.risks.length > 0 && <div><strong>ریسک‌ها</strong><ul>{alternative.risks.map((risk, riskIndex) => <li dir="auto" key={riskIndex}>{risk}</li>)}</ul></div>}
        </article>)}
      </div></section>
      <ConsultList title="فرض‌ها" items={consultation.assumptions}/>
      <ConsultList title="اطلاعات موردنیاز" items={consultation.missingInformation}/>
      <ConsultList title="محدودیت‌ها" items={consultation.limitations}/>

    </div>}

  </section>
  <section className="panel manager-decision-area" role="tabpanel" tabIndex={0} id={`workspace-panel-decision-${projectId}`} aria-labelledby={`workspace-tab-decision-${projectId}`} hidden={activeStage !== 'decision'}>
    <div className="workspace-stage-heading decision-stage-heading"><span className="workspace-stage-number">۰۴</span><div><h2 id={`manager-decision-area-title-${projectId}`}>تصمیم مدیر و تاریخچه</h2><p>پیشنهادها مشورتی هستند؛ ثبت و تأیید تصمیم فقط با اقدام مدیر انجام می‌شود.</p></div></div>
    {consultation && <form className="manager-decision-form" onSubmit={saveDecision}>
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

function ConsultList({ title, items }: { title: string; items: string[] }) {
  return <section className="consult-result-section"><h3>{title}</h3>
    {items.length === 0 ? <p className="consult-empty-evidence">موردی گزارش نشده است.</p> : <ul className="consult-text-list">{items.map((item, index) => <li dir="auto" key={index}>{item}</li>)}</ul>}
  </section>;
}
