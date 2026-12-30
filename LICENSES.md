# Лицензии

## Модели

| Модель | Лицензия | Можно включать в рабочую сборку |
|---|---|---|
| GigaAM Multilingual CTC 220M ([оригинал](https://huggingface.co/ai-sage/GigaAM-Multilingual), [ONNX int8](https://huggingface.co/i2z1/gigaam-multilingual-ctc-onnx-int8)) | MIT | Да, с текстом лицензии |
| FastConformer Hybrid KK-RU ([оригинал](https://huggingface.co/nvidia/stt_kk_ru_fastconformer_hybrid_large), [ONNX](https://huggingface.co/OpenVoiceOS/stt_kk_ru_fastconformer_hybrid_large_onnx)) | CC-BY-4.0 | Да, с указанием авторства NVIDIA |
| Whisper Base ([ONNX](https://huggingface.co/onnx-community/whisper-base)) | Apache-2.0 | Да |
| Whisper Small KK ([BauyrjanQ](https://huggingface.co/BauyrjanQ/whisper-small-kk)) | Apache-2.0 | Да |
| Whisper Small KK-RU ([KRASR](https://huggingface.co/KRASR/kazakh-russian-asr-whisper-small-full-ft)) | `other`, условия не описаны | Нет, только для сравнения |
| [Silero VAD](https://github.com/snakers4/silero-vad) | MIT | Да |
| [Знаки препинания, XLM-RoBERTa](https://huggingface.co/1-800-BAD-CODE/xlm-roberta_punctuation_fullstop_truecase), словарь сокращён, веса сжаты | Apache-2.0 | Да |
| [pyannote segmentation 3.0](https://huggingface.co/onnx-community/pyannote-segmentation-3.0) | MIT | Да |
| [WeSpeaker ResNet34-LM](https://huggingface.co/onnx-community/wespeaker-voxceleb-resnet34-LM) | CC-BY-4.0 | Да, с указанием авторства WeSpeaker |

## Тестовые записи

[FLEURS](https://huggingface.co/datasets/google/fleurs) (Google) и [Kazakh Code-Switching ASR Benchmark](https://huggingface.co/datasets/Tim2190/kazakh-codeswitch-asr) (Timur Seidalin), обе CC-BY-4.0. Записи переведены в 16 кГц моно.

Знаки препинания проверены на FLEURS и [Tatoeba](https://tatoeba.org) (CC-BY 2.0). В сборку эти тексты не входят.

Разделение говорящих проверено на [simsamu](https://huggingface.co/datasets/diarizers-community/simsamu) (MIT). В сборку эти записи не входят.

## Библиотеки в сборке

| Библиотека | Версия | Лицензия |
|---|---|---|
| onnxruntime-web | 1.31.0-dev.20260914-8d85527a0 | MIT |
| @huggingface/transformers | 4.3.2 | Apache-2.0 |
| mediabunny | 1.66.8 | MPL-2.0 |
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| lucide-react | 1.96.0 | ISC |
