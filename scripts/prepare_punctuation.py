"""Dev machine only. Compresses the punctuation model to int8, exports its vocabulary, writes the test fixture."""
import json, os, re, sys
import numpy as np, onnxruntime as ort, sentencepiece as spm
from onnxruntime.quantization import quantize_dynamic, QuantType

D = ".cache/dl/punct/p47/"
out = D + "model.int8.onnx"
if not os.path.exists(out):
    quantize_dynamic(D + "model.onnx", out, weight_type=QuantType.QInt8, extra_options={"MatMulConstBOnly": True})
sp = spm.SentencePieceProcessor(D + "spe.model")
# Control pieces get score 1: never used for text.
pieces = [[sp.id_to_piece(i), 1 if sp.is_control(i) or sp.is_unknown(i) or sp.is_unused(i) else round(sp.get_score(i), 5)] for i in range(sp.get_piece_size())]
json.dump({"unk": sp.unk_id(), "bos": sp.bos_id(), "eos": sp.eos_id(), "pieces": pieces}, open(D + "vocab.json", "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
bench = json.load(open("public/bench/bench.json", encoding="utf8"))
words = sorted({w for i in bench["items"] for w in re.sub(r"[^\w\s-]", " ", i["refs"][0].lower()).split()})
json.dump([[w, sp.encode(w)] for w in words[::3]], open("tests/fixtures/unigram.json", "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
print(len(pieces), "pieces,", os.path.getsize(out) // 10**6, "MB,", len(words[::3]), "fixture words")
