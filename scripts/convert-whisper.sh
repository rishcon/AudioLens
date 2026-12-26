#!/usr/bin/env bash
# Dev machine only: PyTorch Whisper fine-tunes -> ONNX int8. Python env: torch, optimum-onnx, onnxruntime, onnx-asr, soundfile.
set -e
cd "$(dirname "$0")/.."
BIN=${BIN:-.cache/venv/Scripts}
for m in krasr:whisper bauyrjan:whisper-b; do
  in=.cache/dl/${m%:*}; out=.cache/${m#*:}
  "$BIN/optimum-cli" export onnx --model $in --task automatic-speech-recognition-with-past --opset 17 $out-onnx
  mkdir -p $out-q
  for g in encoder_model decoder_model_merged; do "$BIN/python" scripts/quantize_whisper.py $out-onnx/$g.onnx $out-q/${g}_quantized.onnx; done
done
