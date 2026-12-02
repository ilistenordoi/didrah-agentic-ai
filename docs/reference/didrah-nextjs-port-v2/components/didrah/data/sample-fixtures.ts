/**
 * DESIGN PREVIEW SAMPLE DATA. Fictional brand ("نیلا"), files and figures. Used only by sample-adapter.ts under /didrah-preview.
 * Never import this from production code, and never use it as a fallback for API failures.
 */
import type {
  ArtifactVersion, ChatTurn, Criterion, DecisionRecord, Domain, EvidenceFile, Finding,
  EvidenceGap, EvidenceLink, NeedsYouItem, NumberValue, QuestionSummary, Run, SourceRef, StrategicOption,
} from "@/lib/didrah/types";

export const SAMPLE_ORG = "نیلا";

export const domains: Domain[] = [
  { id: "business_strategy", name: "استراتژی کسب‌وکار", availability: "preview", contractNote: "هنوز اجرا نمی‌شود · ورودی معادل: تشخیص تأییدشده" },
  { id: "brand_strategy", name: "استراتژی برند", availability: "live", contractNote: "" },
  { id: "integrated_communications", name: "ارتباطات یکپارچه", availability: "preview", contractNote: "هنوز اجرا نمی‌شود · قرارداد داده آماده" },
  { id: "product_development", name: "توسعه محصول", availability: "preview", contractNote: "هنوز اجرا نمی‌شود" },
  { id: "visual_identity", name: "هویت بصری", availability: "preview", contractNote: "هنوز اجرا نمی‌شود · قرارداد داده آماده" },
];

export const sources: Record<string, SourceRef> = {
  sales: { id: "s1", fileName: "sales_1404.xlsx", location: "Online › D2:D81" },
  salesQty: { id: "s2", fileName: "sales_1404.xlsx", location: "Online › E2:E413" },
  salesAll: { id: "s3", fileName: "sales_1404.xlsx", location: "All › D2:D25" },
  comp: { id: "s4", fileName: "competitor_scan.pdf", location: "ص ۴ تا ۹" },
  union: { id: "s5", fileName: "market_share_union_1403.pdf", location: "ص ۱۲" },
  internal: { id: "s6", fileName: "internal_research_1403.docx", location: "بخش ۳" },
};

const months = ["فر", "ار", "خر", "تی", "مر", "شه", "مه", "آب", "آذ", "دی", "به", "اس"];
const online = [960, 1040, 990, 1020, 970, 1020, 880, 840, 800, null, 790, 790];

export const numbers: Record<string, NumberValue> = {
  online: {
    id: "online",
    readLabel: "۱۸٪ کمتر",
    checkValue: "−18.0%",
    provenance: {
      metric: "مبلغ فروش آنلاین",
      operation: "میانگین ماهانه نیمه دوم در برابر نیمه اول",
      formula: "(820 − 1,000) ÷ 1,000",
      unit: "میلیون تومان",
      source: sources.sales!,
      filters: "کانال = آنلاین",
      period: "1404/01 – 1404/12",
      coverage: { covered: 11, total: 12, note: "دی داده ندارد و صفر حساب نشده" },
      series: months.map((m, i) => ({ label: m, value: online[i] ?? null, group: i < 6 ? "a" : "b" })),
      reconciled: true,
    },
  },
  rows: {
    id: "rows",
    readLabel: "۴۱۲ ردیف سفارش",
    checkValue: "412 rows",
    provenance: {
      metric: "تعداد ردیف‌های سفارش آنلاین",
      operation: "شمارش ردیف‌ها",
      formula: "COUNT(rows)",
      unit: "ردیف (نه تعداد کالا)",
      source: sources.salesQty!,
      filters: "کانال = آنلاین",
      period: "1404/01 – 1404/12",
      reconciled: true,
    },
  },
  packages: {
    id: "packages",
    readLabel: "۱٬۲۳۶ بسته",
    checkValue: "1,236 packages",
    provenance: {
      metric: "تعداد بسته فروخته‌شده آنلاین",
      operation: "مجموع ستون «تعداد» پس از تأیید واحد",
      formula: "SUM(qty)",
      unit: "بسته (تأیید مدیر)",
      source: sources.salesQty!,
      filters: "کانال = آنلاین",
      period: "1404/01 – 1404/12",
      reconciled: true,
    },
  },
  total: {
    id: "total",
    readLabel: "۶٫۲٪ رشد",
    checkValue: "+6.2%",
    provenance: {
      metric: "مبلغ کل فروش",
      operation: "مجموع ۱۴۰۴ در برابر مجموع ۱۴۰۳، ماه‌های مشترک",
      formula: "(14,870 − 14,002) ÷ 14,002",
      unit: "میلیون تومان",
      source: sources.salesAll!,
      period: "1403/01 – 1404/12",
      coverage: { covered: 11, total: 12, note: "مقایسه فقط روی ۱۱ ماه مشترک" },
      reconciled: true,
    },
  },
};

export const baseFindings: Finding[] = [
  { id: "f1", kind: "calculation", status: "normal", text: [{ t: "میانگین ماهانه فروش آنلاین در نیمه دوم ۱۴۰۴ نسبت به نیمه اول " }, { t: "", numberId: "online" }, { t: " بوده است." }], sources: [sources.sales!], limitation: "دی ۱۴۰۴ در فایل فروش وجود ندارد." },
  { id: "f2", kind: "calculation", status: "provisional", provisionalReason: "تا تأیید واحد ستون «تعداد»، این یافته موقت است.", text: [{ t: "در ۱۴۰۴، " }, { t: "", numberId: "rows" }, { t: " آنلاین ثبت شده است. تعداد کالای فروخته‌شده هنوز معلوم نیست." }], sources: [sources.salesQty!] },
  { id: "f3", kind: "fact", status: "normal", text: [{ t: "هر سه رقیب اصلی در بسته‌بندی و تبلیغات روی «طبیعی و سالم» تأکید می‌کنند." }], sources: [sources.comp!] },
  { id: "f4", kind: "unclassified", status: "normal", text: [{ t: "فروش کل برند در ۱۴۰۴ حدود ۱۵٪ رشد کرده و برند در مسیر درستی است." }], sources: [], conflict: "مقدار محاسبه‌شده برای همین دوره +6.2% است (۱۱ ماه مشترک)." },
  { id: "f5", kind: "interpretation", status: "normal", text: [{ t: "افت فروش آنلاین با تغییر بسته‌بندی در مهر هم‌زمان است. رابطه علّی بررسی نشده است." }], sources: [], basedOn: 2 },
  { id: "f6", kind: "hypothesis", status: "normal", text: [{ t: "خریداران آنلاین به منشأ منطقه‌ای چای حساس‌ترند." }], sources: [], validationNeed: "نظرسنجی از خریداران آنلاین" },
  { id: "f7", kind: "assumption", status: "normal", text: [{ t: "قیمت فروش در ۱۴۰۵ ثابت فرض شده است." }], sources: [] },
];

export const baseNeeds: NeedsYouItem[] = [
  {
    id: "n1", type: "unit", context: "sales_1404.xlsx › Online › E",
    prompt: "ستون «تعداد» تعداد بسته را نشان می‌دهد یا تعداد ردیف سفارش؟",
    choices: [{ id: "packages", label: "تعداد بسته", primary: true }, { id: "rows", label: "تعداد ردیف سفارش" }, { id: "defer", label: "نمی‌دانم، باز بماند" }],
    impact: "تا پاسخ ندهید، ۱ یافته موقت می‌ماند.", browserSupported: true,
  },
  {
    id: "n2", type: "conflict", context: "سهم بازار ۱۴۰۳",
    prompt: "گزارش انجمن صنفی ۱۲٪ و پژوهش داخلی ۹٪ گزارش کرده‌اند. کدام مبنا باشد؟",
    choices: [{ id: "union", label: "گزارش انجمن (۱۲٪)" }, { id: "internal", label: "پژوهش داخلی (۹٪)" }, { id: "both", label: "هر دو، با برچسب اختلاف" }],
    impact: "روی ارزیابی گزینه «ج» اثر دارد.", browserSupported: true,
  },
  {
    id: "n3", type: "definition", context: "customers_crm.csv › active",
    prompt: "«مشتری فعال» در دو فایل دو تعریف متفاوت دارد.",
    choices: [], impact: "روی هیچ یافته فعلی اثر مستقیم ندارد.", browserSupported: false,
  },
];

export const criteria: Criterion[] = [
  { id: "evidence", label: "پشتوانه", source: "system" },
  { id: "diff", label: "تمایز از رقبا", source: "manager" },
  { id: "feasible", label: "امکان‌پذیری", source: "manager" },
  { id: "risk", label: "ریسک اصلی", source: "system" },
  { id: "validate", label: "باید اعتبارسنجی شود", source: "system" },
];

export const baseOptions: StrategicOption[] = [
  { id: "a", letter: "الف", title: "اصالت منطقه", summary: "چای از باغ‌های مشخص شمال، با روایت منشأ", cells: { evidence: { text: "۳ یافته · ۱ بدون پشتوانه" }, diff: { rating: 4 }, feasible: { rating: 3 }, risk: { text: "تأمین پایدار از باغ‌های مشخص" }, validate: { text: "حساسیت به منشأ", tagKind: "hypothesis" } } },
  { id: "b", letter: "ب", title: "آرامش روزمره", summary: "آیین چای عصر، جایگاه احساسی", cells: { evidence: { text: "۲ یافته · ۱ فرض" }, diff: { rating: 3 }, feasible: { rating: 4 }, risk: { text: "تمایز ضعیف در قفسه فروشگاه" }, validate: { text: "مصرف عصرگاهی", tagKind: "assumption" } } },
  { id: "c", letter: "ج", title: "سلامت روشن", summary: "دمنوش‌های کارکردی", cells: { evidence: { text: "۱ یافته · ۱ مخالف" }, diff: { text: "هر ۳ رقیب همین ادعا را دارند", tagKind: "fact" }, feasible: {}, risk: { text: "ادعای سلامت نیازمند مجوز" }, validate: { text: "—" } }, evidenceWarning: "داده کافی برای اثبات تمایز نیست" },
];

/** Which findings each option rests on. Sample of a target backend capability. */
export const evidenceLinks: EvidenceLink[] = [
  { optionId: "a", findingId: "f1", relation: "supports" },
  { optionId: "a", findingId: "f3", relation: "supports" },
  { optionId: "a", findingId: "f6", relation: "supports" },
  { optionId: "b", findingId: "f1", relation: "supports" },
  { optionId: "b", findingId: "f7", relation: "supports" },
  { optionId: "c", findingId: "f3", relation: "against" },
  { optionId: "c", findingId: "f4", relation: "supports" },
];

export const evidenceGaps: EvidenceGap[] = [
  { id: "g1", label: "نظرسنجی از خریداران آنلاین", findingId: "f6" },
];

export const runEventsComplete: Run["events"] = [
  { id: "e1", label: "۴ فایل خوانده و ۳ جدول شناسایی شد", state: "done" },
  { id: "e2", label: "واحدها بررسی شد · ۱ ابهام", state: "done" },
  { id: "e3", label: "تطبیق ردیف‌ها و محاسبه روندها", state: "done" },
  { id: "e4", label: "مقایسه رقبا از گزارش‌ها", state: "done" },
  { id: "e5", label: "ساخت ۳ گزینه جایگاه", state: "done" },
];

export function makeRun(state: Run["state"]): Run {
  const events: Run["events"] =
    state === "running"
      ? [{ id: "e1", label: "۴ فایل خوانده و ۳ جدول شناسایی شد", state: "done" }, { id: "e2", label: "واحدها بررسی شد", state: "done" }, { id: "e3", label: "محاسبه روند فروش", state: "active" }]
      : state === "failed"
        ? [...runEventsComplete.slice(0, 3), { id: "e4", label: "مقایسه رقبا: اتصال قطع شد", state: "failed" }]
        : state === "blocked"
          ? [...runEventsComplete.slice(0, 2), { id: "e3", label: "منتظر تأیید واحد ستون «تعداد»", state: "waiting" }]
          : runEventsComplete;
  return {
    id: `run-${state}`,
    number: state === "running" ? 4 : 3,
    startedAt: "۱۱ آذر ۱۴۰۵، ۱۴:۲۰",
    state,
    events,
    limitations: ["دی ۱۴۰۴ داده ندارد", "تعریف «مشتری فعال» یکسان نیست"],
    subQuestions: state === "partial" ? { answered: 4, total: 6 } : undefined,
  };
}

export const question = {
  id: "q1",
  title: "نیلا در بازار چای کیسه‌ای چه جایگاهی بگیرد تا فروش آنلاینش دوباره رشد کند؟",
  shortTitle: "جایگاه برند نیلا",
  domainId: "brand_strategy" as const,
  upstream: "تشخیص کسب‌وکار (معادل تأییدشده)",
  context: [
    { label: "سازمان", value: "نیلا، تولیدکننده چای کیسه‌ای و دمنوش · فروش در فروشگاه‌ها و آنلاین" },
    { label: "افق تصمیم", value: "۱۲ ماه آینده" },
    { label: "محدودیت‌ها", value: "بودجه بازاریابی ثابت؛ تغییر خط تولید در این دوره ممکن نیست" },
    { label: "ورودی بالادستی", value: "تشخیص کسب‌وکار ۱۴۰۵ (معادل تأییدشده، چون حوزه کسب‌وکار هنوز اجرا نمی‌شود)" },
  ],
};

export const otherQuestions: QuestionSummary[] = [
  { id: "q2", title: "آیا خط دمنوش‌های کارکردی را گسترش دهیم؟", domainId: "product_development", stateLabel: "ذخیره شده · حوزه هنوز اجرا نمی‌شود", needsYou: 0, updatedAt: "۲ آذر" },
  { id: "q3", title: "پیام اصلی کمپین نوروز ۱۴۰۶ چه باشد؟", domainId: "integrated_communications", stateLabel: "ذخیره شده · حوزه هنوز اجرا نمی‌شود", needsYou: 0, updatedAt: "۲۸ آبان" },
];

export const pastDecisions: DecisionRecord[] = [
  { id: "d0", questionTitle: "معماری برند نیلا: برند واحد یا خانواده برندها؟", domainId: "brand_strategy", choice: { kind: "option", optionId: "x", label: "برند واحد با زیرخط‌های محصول" }, rationale: "منابع بازاریابی محدود است و شناخت برند مادر قوی‌تر از زیربرندهاست.", decidedBy: "مریم رضایی", decidedAt: "۱۴ مهر ۱۴۰۵", runNumber: 2, evidenceCount: 6, approval: "approved", approvedAt: "۱۵ مهر ۱۴۰۵", version: 1 },
];

export const baseArtifacts: ArtifactVersion[] = [
  { id: "art-brand", title: "سند استراتژی برند", version: 3, status: "approved", updatedAt: "۱۵ مهر ۱۴۰۵" },
  { id: "art-comms", title: "دستورکار ارتباطات", version: 2, status: "approved", updatedAt: "۲۰ مهر ۱۴۰۵", derivedFrom: "سند استراتژی برند نسخه ۳", domainId: "integrated_communications" },
  { id: "art-design", title: "دستورکار طراحی", version: 1, status: "approved", updatedAt: "۲۲ مهر ۱۴۰۵", derivedFrom: "سند استراتژی برند نسخه ۳", domainId: "visual_identity" },
];

export const evidenceFiles: EvidenceFile[] = [
  { id: "ev1", fileName: "sales_1404.xlsx", kind: "xlsx", readiness: "issues", detail: "۳ جدول · ۱ ابهام واحد · ۱ ماه بدون داده", tables: 3, rows: 437 },
  { id: "ev2", fileName: "competitor_scan.pdf", kind: "pdf", readiness: "ready", detail: "۱۸ صفحه · ارجاع‌پذیر" },
  { id: "ev3", fileName: "market_share_union_1403.pdf", kind: "pdf", readiness: "issues", detail: "در تعارض با پژوهش داخلی درباره سهم بازار" },
  { id: "ev4", fileName: "internal_research_1403.docx", kind: "docx", readiness: "issues", detail: "در تعارض با گزارش انجمن درباره سهم بازار" },
  { id: "ev5", fileName: "customers_crm.csv", kind: "csv", readiness: "issues", detail: "تعریف «مشتری فعال» با فایل فروش یکسان نیست" },
];

export const salesPreview = {
  file: "sales_1404.xlsx",
  sheet: "Online",
  headers: ["month", "channel", "amount_mt", "qty"],
  totalRows: 81,
  flaggedColumns: { qty: "واحد نامشخص" } as Record<string, string>,
  rows: [
    ["1404/01", "online", "960", "112"],
    ["1404/02", "online", "1,040", "121"],
    ["1404/09", "online", "800", "96"],
    ["1404/10", "—", "—", "—"],
    ["1404/11", "online", "790", "94"],
  ],
};

export const chatSample: ChatTurn[] = [
  { id: "c1", role: "manager", text: "آیا افت فروش آنلاین در همه محصولات بوده یا فقط چای کیسه‌ای؟" },
  { id: "c2", role: "didrah", text: "در فایل فروش، ستون محصول برای کانال آنلاین خالی است؛ بنابراین این تفکیک با داده‌های فعلی ممکن نیست. اگر فایل فروش به تفکیک محصول را اضافه کنید، پرسش با همین یافته پیوند می‌ماند و ادامه پیدا می‌کند." },
];

/** What changed since the manager's last visit. In production: the run event stream and audit log, never generated text. */
export const activity: Array<{ id: string; at: string; text: string; tone?: "attention" | "verified" }> = [
  { id: "a1", at: "۱۴:۲۰", text: "اجرای ۳ کامل شد: ۷ یافته و ۳ گزینه جایگاه", tone: "verified" },
  { id: "a2", at: "۱۴:۲۲", text: "تعارض سهم بازار پیدا شد: ۱۲٪ در گزارش انجمن، ۹٪ در پژوهش داخلی", tone: "attention" },
  { id: "a3", at: "دیروز", text: "competitor_scan.pdf به منابع داده پروژه اضافه شد" },
];

/** Dated history for the decision horizon. Day of the solar year (1–365) positions each event. */
export const history: Array<{ id: string; day: number; date: string; kind: "decision" | "approved" | "derived"; title: string; meta: string }> = [
  { id: "h1", day: 200, date: "۱۴ مهر", kind: "decision", title: "معماری برند: برند واحد", meta: "تصمیم مریم رضایی" },
  { id: "h2", day: 201, date: "۱۵ مهر", kind: "approved", title: "سند استراتژی برند نسخه ۳", meta: "تأیید شد" },
  { id: "h3", day: 208, date: "۲۲ مهر", kind: "derived", title: "دستورکار ارتباطات و طراحی", meta: "از نسخه ۳ ساخته شدند" },
];
export const TODAY_DAY = 257; // ۱۱ آذر
