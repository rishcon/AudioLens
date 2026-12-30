"""Dev machine only. Punctuation model: leaves Russian, Kazakh and frequent Latin pieces of the vocabulary, compresses
to int8, writes the vocabulary and the test fixture. 1112 MB -> 118 MB; quality is measured by measure_punctuation.py."""
import json, os, re
import onnx, sentencepiece as spm
from onnx import numpy_helper as nh
from onnxruntime.quantization import quantize_dynamic, QuantType

D = ".cache/dl/punct/xlm/"; T = D + "trim/"
CY = "абвгдежзийклмнопрстуфхцчшщъыьэюяёіғқңүұһәө"
LATIN = 12000  # most frequent pieces; words outside are split into shorter ones
os.makedirs(T, exist_ok=True)
sp = spm.SentencePieceProcessor(D + "sp.model")
piece = [sp.id_to_piece(i) for i in range(sp.get_piece_size())]
allowed = [i for i in range(4, len(piece)) if re.fullmatch(rf"▁?[a-z'{CY}]*", piece[i])]
latin = {i for i in allowed if not re.search(f"[{CY}]", piece[i])}
top = set(sorted(latin, key=lambda i: (-sp.get_score(i), i))[:LATIN]) | {i for i in latin if len(piece[i]) <= 2}
keep = [0, 1, 2, 3] + [i for i in allowed if i not in latin or i in top]  # the service pieces keep their numbers

m = onnx.load(D + "model.onnx")
init = {i.name: i for i in m.graph.initializer}
emb = init["bert_model.embeddings.word_embeddings.weight"]
emb.CopyFrom(nh.from_array(nh.to_array(emb)[keep].copy(), emb.name))
onnx.save(m, T + "model.onnx")
# Compressed output layers lose capital letters, and they are tiny.
heads = [n.name for n in m.graph.node if n.op_type in ("MatMul", "Gemm", "Gather") and any(i in init for i in n.input) and "/encoder/" not in n.name and "word_embeddings" not in n.name]
out = T + "model.int8.onnx"
quantize_dynamic(T + "model.onnx", out, weight_type=QuantType.QInt8, nodes_to_exclude=heads, extra_options={"MatMulConstBOnly": True})
json.dump(keep, open(T + "keep.json", "w"))
# Control pieces get score 1: never used for text. `marks` = meaning of the classes after a piece, `max` = pieces in one window.
json.dump({"unk": 3, "bos": 0, "eos": 2, "max": 250, "marks": ["", "", ".", ",", "?"], "pieces": [[piece[i], 1 if i < 4 else round(sp.get_score(i), 5)] for i in keep]},
          open(T + "vocab.json", "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
new = {old: i for i, old in enumerate(keep)}
bench = json.load(open("public/bench/bench.json", encoding="utf8"))
words = sorted({w for i in bench["items"] for w in re.sub(r"[^\w\s-]", " ", i["refs"][0].lower()).split() if re.fullmatch(f"[{CY}]+", w)})
json.dump([[w, [new[i] for i in sp.encode(w)]] for w in words[::3]], open("tests/fixtures/unigram.json", "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
print(len(keep), "pieces,", os.path.getsize(out) // 10**6, "MB,", len(words[::3]), "fixture words")
