from types import MappingProxyType
from app.schemas.domains import StrategicDomain

_LABELS_FA = {
    'organizational_context': 'زمینه سازمانی', 'performance': 'عملکرد', 'market': 'بازار',
    'resources': 'منابع', 'organizational_brief': 'شرح سازمان', 'audience': 'مخاطبان',
    'brand_context': 'زمینه برند', 'competitors': 'رقبا', 'pricing': 'قیمت‌گذاری',
    'brand_health': 'سلامت برند', 'budget': 'بودجه', 'validated_brand_context': 'زمینه تأییدشده برند',
    'audience_behavior': 'رفتار مخاطبان', 'touchpoints': 'نقاط تماس',
    'customer_needs': 'نیازهای مشتری', 'portfolio': 'سبد محصولات',
    'market_opportunities': 'فرصت‌های بازار', 'constraints': 'محدودیت‌ها',
    'approved_business_strategy': 'استراتژی تأییدشده کسب‌وکار',
    'approved_brand_strategy': 'استراتژی تأییدشده برند',
    'personality': 'شخصیت برند', 'visual_assets': 'دارایی‌های بصری', 'usage_contexts': 'زمینه‌های کاربرد',
}

CATEGORY_KEYWORDS = MappingProxyType({
    'organizational_brief': ('سازمان', 'شرح سازمان', 'ساختار سازمانی', 'معرفی شرکت', 'organization', 'organisation', 'company profile', 'organizational brief'),
    'organizational_context': ('سازمان', 'زمینه سازمانی', 'organization', 'organisation', 'company profile'),
    'audience': ('مخاطب', 'مخاطبان', 'پرسونا', 'بخش مشتریان', 'audience', 'persona', 'customer segment', 'demographics'),
    'brand_context': ('جایگاه برند', 'هویت برند', 'معماری برند', 'positioning', 'brand identity', 'brand architecture', 'brand strategy'),
    'competitors': ('رقبا', 'رقیب', 'رقابت', 'competitor', 'competitors', 'competition', 'competitive landscape'),
    'pricing': ('قیمت', 'قیمت گذاری', 'تعرفه', 'price', 'pricing', 'discount'),
    'performance': ('فروش', 'درآمد', 'عملکرد', 'نرخ تبدیل', 'sales', 'revenue', 'performance', 'conversion'),
    'brand_health': ('سلامت برند', 'آگاهی از برند', 'وفاداری', 'اعتماد به برند', 'brand health', 'awareness', 'loyalty', 'retention', 'nps'),
    'budget': ('بودجه', 'هزینه', 'budget', 'cost', 'spending', 'expenditure'),
})

# Equivalents expand a lexical query within the same concept in either language.
SOURCE_QUERY_EQUIVALENTS = (
    ('فروش', 'sales'), ('درآمد', 'revenue'), ('عملکرد', 'performance'),
    ('رقبا', 'رقیب', 'رقابت', 'competitor', 'competitors', 'competition'),
    ('مخاطب', 'مخاطبان', 'audience'), ('قیمت', 'price', 'pricing'),
    ('وفاداری', 'loyalty'), ('بودجه', 'budget'),
)

DOMAINS = MappingProxyType({item.id: item.model_copy(update={'category_labels_fa': {
    category: _LABELS_FA[category] for category in (*item.required_evidence, *item.optional_evidence)
}}) for item in (
    StrategicDomain(id='business_strategy', project_path='business', name_fa='استراتژی کسب‌وکار', name_en='Business Strategy', status='contract_only', required_evidence=('organizational_context', 'performance', 'market', 'resources'), reasoning_instructions='Diagnose business problems and compare growth priorities within resource constraints.', downstream_artifacts=('business_strategy',)),
    StrategicDomain(id='brand_strategy', project_path='brand', name_fa='استراتژی برند', name_en='Brand Strategy', status='reference_mvp', required_evidence=('organizational_brief', 'audience', 'brand_context'), optional_evidence=('competitors', 'pricing', 'performance', 'brand_health', 'budget'), capabilities=('lexical_search', 'deterministic_calculation', 'staged_consultation'), reasoning_instructions='Separate facts, assumptions and interpretations; compare positioning alternatives with proof needs and limitations.', downstream_artifacts=('brand_strategy', 'communications_brief', 'design_brief')),
    StrategicDomain(id='integrated_communications', project_path='communications', name_fa='استراتژی ارتباطات یکپارچه', name_en='Integrated Communications Strategy', status='contract_only', required_evidence=('validated_brand_context', 'audience_behavior', 'touchpoints'), reasoning_instructions='Develop message architecture, channel roles and measurement principles.', upstream_artifacts=('brand_strategy_or_validated_equivalent',), downstream_artifacts=('communications_strategy',)),
    StrategicDomain(id='product_development', project_path='product', name_fa='استراتژی توسعه محصول', name_en='Product Development Strategy', status='contract_only', required_evidence=('customer_needs', 'portfolio', 'market_opportunities', 'constraints'), reasoning_instructions='Compare opportunities and concepts; exclude formulation, BOM and manufacturing specifications.', optional_evidence=('approved_business_strategy', 'approved_brand_strategy'), downstream_artifacts=('product_development_strategy',)),
    StrategicDomain(id='visual_identity', project_path='visual-identity', name_fa='راهبرد هویت بصری', name_en='Visual Identity Strategy', status='contract_only', required_evidence=('validated_brand_context', 'personality', 'visual_assets', 'usage_contexts'), reasoning_instructions='Specify visual principles and a professional design brief; do not generate final logos or production design.', upstream_artifacts=('brand_strategy_or_validated_equivalent',), downstream_artifacts=('visual_identity_strategy', 'design_brief')),
)})

def domain_for_path(path: str) -> StrategicDomain:
    return next(domain for domain in DOMAINS.values() if domain.project_path == path)
