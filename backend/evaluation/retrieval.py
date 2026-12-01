"""Small labeled Persian/English retrieval fixture and optional local E5 comparison."""
import argparse
import json
from pathlib import Path

from app.services.evidence_search import tokens, match_score
from app.services.hybrid_retrieval import hybrid_order, local_scores

PASSAGES = {
    'trust': 'مشتریان نسبت به اعتبار برند تردید دارند.',
    'loyalty': 'نرخ خرید مجدد مشتریان کاهش یافته است.',
    'awareness': 'پیمایش آگاهی از برند و تداعی‌های ذهنی را اندازه‌گیری کرد.',
    'image': 'Customer perception of the brand has deteriorated.',
    'sales': 'درآمد فروش محصولات در سه ماه گذشته کاهش داشته است.',
    'conflict': 'بررسی یک نمونه دیگر نشان می‌دهد درآمد فروش افزایش داشته است.',
    'negative1': 'برنامه نگهداری تجهیزات اداری تغییر کرد.',
    'negative2': 'Tomorrow heavy rainfall is expected.',
}

QUERIES = [
    ('اعتماد به برند', {'trust'}),
    ('وفاداری مشتری', {'loyalty'}),
    ('Brand Perception', {'image'}),
    ('تصویر برند', {'image', 'awareness'}),
    ('تغییر درآمد فروش', {'sales', 'conflict'}),
    ('brand آگاهی', {'awareness'}),
]


def evaluate(model_dir=None, k=3):
    runs = {'lexical': [], 'hybrid': []}
    for query, relevant in QUERIES:
        terms = tokens(query)
        ranking = sorted(PASSAGES, key=lambda key: (-match_score(terms, PASSAGES[key]), key))
        items = [{'segment_id': key, 'matched_terms': [term for term in terms if term in tokens(PASSAGES[key])]}
                 for key in ranking]
        orders = {'lexical': [item['segment_id'] for item in items if item['matched_terms']]}
        if model_dir:
            scores = local_scores(model_dir, query, [PASSAGES[item['segment_id']] for item in items])
            orders['hybrid'] = [item['segment_id'] for item in hybrid_order(items, scores)]
        for method, ordering in orders.items():
            top = ordering[:k]
            hits = len(relevant.intersection(top))
            reciprocal = next((1 / rank for rank, key in enumerate(top, 1) if key in relevant), 0)
            runs[method].append({'query': query, 'ranked': top, 'precision': hits / k,
                                 'recall': hits / len(relevant), 'reciprocal_rank': reciprocal})
    return {method: {'results': rows, **{key: sum(row[key] for row in rows) / len(rows)
                                       for key in ('precision', 'recall', 'reciprocal_rank')}}
            for method, rows in runs.items() if rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model-dir', type=Path)
    args = parser.parse_args()
    print(json.dumps(evaluate(args.model_dir), indent=2, ensure_ascii=False))


if __name__ == '__main__':
    main()
