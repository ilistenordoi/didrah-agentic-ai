"""Optional local E5 retrieval. No downloads or external inference."""
from functools import lru_cache
from pathlib import Path
import math


@lru_cache(maxsize=1)
def _runtime(directory):
    import onnxruntime
    from tokenizers import Tokenizer

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    runtime = onnxruntime.InferenceSession(
        str(Path(directory) / 'model.onnx'), sess_options=options, providers=['CPUExecutionProvider'])
    tokenizer = Tokenizer.from_file(str(Path(directory) / 'tokenizer.json'))
    tokenizer.enable_truncation(max_length=256)
    tokenizer.enable_padding()
    return runtime, tokenizer


def local_scores(directory, query, passages):
    import numpy as np

    runtime, tokenizer = _runtime(str(directory))
    inputs = {item.name for item in runtime.get_inputs()}

    def vectors(values):
        encodings = tokenizer.encode_batch(values)
        components = {
            'input_ids': [item.ids for item in encodings],
            'attention_mask': [item.attention_mask for item in encodings],
            'token_type_ids': [item.type_ids for item in encodings],
        }
        tensors = {name: np.asarray(components[name], dtype=np.int64) for name in inputs}
        hidden = runtime.run(['last_hidden_state'], tensors)[0]
        mask = tensors['attention_mask'][..., None]
        average = (hidden * mask).sum(axis=1) / mask.sum(axis=1).clip(min=1)
        return average / np.linalg.norm(average, axis=1, keepdims=True).clip(min=1e-12)

    query_vector = vectors(['query: ' + query[:2000]])[0]
    scores = []
    for offset in range(0, len(passages), 8):
        batch = ['passage: ' + text[:4000] for text in passages[offset:offset + 8]]
        scores.extend(float(value) for value in (vectors(batch) @ query_vector))
    return scores


def hybrid_order(documents, scores):
    """Equal-weight reciprocal rank fusion with stable IDs for ties."""
    if len(documents) != len(scores) or any(not math.isfinite(score) for score in scores):
        raise ValueError('Invalid semantic scores')
    lexical = {item['segment_id']: rank for rank, item in enumerate(documents, 1)
               if item['matched_terms']}
    semantic = sorted(zip(documents, scores), key=lambda pair: (-pair[1], str(pair[0]['segment_id'])))
    ranked = []
    for rank, (item, _) in enumerate(semantic, 1):
        previous = lexical.get(item['segment_id'])
        score = 1 / (60 + rank) + (1 / (60 + previous) if previous else 0)
        ranked.append((score, item))
    ranked.sort(key=lambda pair: (-pair[0], str(pair[1]['segment_id'])))
    return [item for _, item in ranked]
