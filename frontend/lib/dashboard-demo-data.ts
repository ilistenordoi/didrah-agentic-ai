export interface StrategicKpi {
  id: string;
  label: string;
  value: string;
  unit: string;
  period: string;
  comparison: string;
  change: string;
  source: string;
}

export interface TrendSeries {
  id: string;
  title: string;
  unit: string;
  period: string;
  labels: string[];
  values: number[];
  source: string;
}

export interface CategorySeries {
  id: string;
  title: string;
  unit: string;
  period: string;
  items: { label: string; value: number }[];
  source: string;
}

export interface DemoInsight {
  id: string;
  title: string;
  text: string;
  type: 'finding' | 'limitation';
  sourceLabel: string;
}

/** Fictional design fixture. Never use it in API requests or real project state. */
export const dashboardDemoData: {
  kpis: StrategicKpi[];
  trends: TrendSeries[];
  categories: CategorySeries[];
  insights: DemoInsight[];
} = {
  kpis: [
    { id: 'awareness', label: 'آگاهی از برند', value: '۶۸', unit: 'درصد', period: 'زمستان ۱۴۰۴', comparison: 'پاییز ۱۴۰۴', change: '+۴ واحد درصد', source: 'پیمایش نمونه' },
    { id: 'retention', label: 'حفظ مشتری', value: '۷۴', unit: 'درصد', period: 'زمستان ۱۴۰۴', comparison: 'پاییز ۱۴۰۴', change: '۲ واحد درصد کمتر', source: 'داده نمونه خرید' },
    { id: 'market-share', label: 'سهم بازار', value: '۱۲٫۶', unit: 'درصد', period: 'سه‌ماهه چهارم ۱۴۰۴', comparison: 'سه‌ماهه سوم ۱۴۰۴', change: '+۰٫۸ واحد درصد', source: 'برآورد نمونه بازار' },
    { id: 'satisfaction', label: 'رضایت مشتری', value: '۸۱', unit: 'از ۱۰۰', period: 'زمستان ۱۴۰۴', comparison: 'پاییز ۱۴۰۴', change: '+۳ امتیاز', source: 'نظرسنجی نمونه' },
  ],
  trends: [{
    id: 'awareness-trend', title: 'روند آگاهی از برند', unit: 'درصد', period: 'بهار تا زمستان ۱۴۰۴',
    labels: ['بهار ۱۴۰۴', 'تابستان ۱۴۰۴', 'پاییز ۱۴۰۴', 'زمستان ۱۴۰۴'], values: [54, 59, 64, 68], source: 'پیمایش کاملاً نمایشی',
  }],
  categories: [{
    id: 'brand-associations', title: 'تداعی‌های برند در نمونه', unit: 'درصد پاسخ‌ها', period: 'زمستان ۱۴۰۴',
    items: [{ label: 'کیفیت', value: 72 }, { label: 'اعتماد', value: 61 }, { label: 'تمایز', value: 48 }, { label: 'دسترس‌پذیری', value: 66 }], source: 'پیمایش کاملاً نمایشی',
  }],
  insights: [
    { id: 'sample-trend', title: 'افزایش آگاهی از برند', text: 'در سری زمانی نمونه، آگاهی از برند از بهار تا زمستان بیشتر شده است.', type: 'finding', sourceLabel: 'سری زمانی نمایشی' },
    { id: 'sample-limit', title: 'داده برای تصمیم واقعی کافی نیست', text: 'این داده‌ها ساختگی‌اند و مبنای تصمیم مدیریتی واقعی نیستند.', type: 'limitation', sourceLabel: 'یادداشت حالت نمایشی' },
  ],
};
