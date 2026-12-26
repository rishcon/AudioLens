#!/usr/bin/env bash
# Dev machine only: downloads pinned models and open test data into .cache/dl. Needs curl and tar.
set -u
cd "$(dirname "$0")/.." && mkdir -p .cache/dl && cd .cache/dl
H=https://huggingface.co
get() { mkdir -p "$(dirname "$2")"; curl -sfL -C - --retry 3 -o "$2" "$1" && echo "ok $2" || echo "FAIL $2"; }
repo() { local url=$1 dir=$2; shift 2; for f in "$@"; do get "$url/$f" "$dir/$f" & done; }
FT="added_tokens.json config.json generation_config.json merges.txt normalizer.json preprocessor_config.json special_tokens_map.json tokenizer_config.json vocab.json"
repo $H/i2z1/gigaam-multilingual-ctc-onnx-int8/resolve/ba9011bfb2e52cacad5a12e5d9346392d7825c76 gigaam model.int8.onnx tokens.txt LICENSE
repo $H/OpenVoiceOS/stt_kk_ru_fastconformer_hybrid_large_onnx/resolve/489c2d5b5671509737c64b44ee6b2a2b7d619558 fastconformer model.int8.onnx model.onnx vocab.txt
repo $H/onnx-community/whisper-base/resolve/27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c whisper-base config.json generation_config.json preprocessor_config.json tokenizer.json tokenizer_config.json onnx/encoder_model_quantized.onnx onnx/decoder_model_merged_quantized.onnx
repo $H/KRASR/kazakh-russian-asr-whisper-small-full-ft/resolve/6d7a5755fbef5fefbc0fc0cd327a25270091cb27 krasr $FT model.safetensors
repo $H/BauyrjanQ/whisper-small-kk/resolve/3fbab92f21eec0065389d046c473cc962df6fc18 bauyrjan $FT pytorch_model.bin
repo https://raw.githubusercontent.com/snakers4/silero-vad/master vad LICENSE src/silero_vad/data/silero_vad.onnx
P=punct
get $H/1-800-BAD-CODE/punct_cap_seg_47_language/resolve/1b9d51fc7989ebc61e844d407d9dadd08ff4ba28/punct_cap_seg_47lang.onnx $P/p47/model.onnx &
get $H/1-800-BAD-CODE/punct_cap_seg_47_language/resolve/1b9d51fc7989ebc61e844d407d9dadd08ff4ba28/spe_unigram_64k_lowercase_47lang.model $P/p47/spe.model &
get $H/onnx-community/pyannote-segmentation-3.0/resolve/733a93b6473d019a773298e08cefa686894b1854/onnx/model.onnx $P/seg/model.onnx &
get $H/onnx-community/wespeaker-voxceleb-resnet34-LM/resolve/6a61a1833ff2583aabeba044f5c8221f00b67ceb/onnx/model.onnx $P/emb/model.onnx &
get $H/datasets/diarizers-community/simsamu/resolve/main/data/train-00000-of-00001.parquet diar/simsamu.parquet &
F=$H/datasets/google/fleurs/resolve/main/data
for l in ru:ru_ru kk:kk_kz; do
  get $F/${l#*:}/test.tsv fleurs/${l%:*}.tsv &
  # Only the first files of the archive are needed.
  (mkdir -p fleurs/${l%:*}; curl -sL -r 0-47000000 $F/${l#*:}/audio/test.tar.gz | tar xz -C fleurs/${l%:*} 2>/dev/null) &
done
C=$H/datasets/Tim2190/kazakh-codeswitch-asr/resolve/main
get $C/metadata.csv cs/metadata.csv &
for i in $(seq 1 31); do get $C/audio/kzaudio_$i.wav cs/audio/kzaudio_$i.wav & done
wait
[ -f vad/src/silero_vad/data/silero_vad.onnx ] && mv vad/src/silero_vad/data/silero_vad.onnx vad/ && rm -r vad/src
