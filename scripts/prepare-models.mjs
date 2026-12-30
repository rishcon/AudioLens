// Dev machine only: lays out downloaded models in public/ and writes models.json with checksums.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, link, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const DL = '.cache/dl';
const whisperJson = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json'];
const whisper = (json, onnx) => Object.fromEntries([
  ...whisperJson.map((f) => [f, `${json}/${f}`]),
  ...['encoder_model_quantized.onnx', 'decoder_model_merged_quantized.onnx'].map((f) => [`onnx/${f}`, `${onnx}/${f}`]),
]);

const models = [
  { id: 'gigaam-multilingual-ctc', name: 'GigaAM Multilingual 220M (int8)', kind: 'ctc', frontend: 'gigaam', modelFile: 'model.int8.onnx', vocabFile: 'tokens.txt', frameSeconds: 0.04, maxChunkSeconds: 22, languageSelectable: false, license: 'MIT',
    source: 'https://huggingface.co/i2z1/gigaam-multilingual-ctc-onnx-int8', from: { 'model.int8.onnx': `${DL}/gigaam/model.int8.onnx`, 'tokens.txt': `${DL}/gigaam/tokens.txt`, LICENSE: `${DL}/gigaam/LICENSE` } },
  { id: 'fastconformer-kk-ru', name: 'FastConformer KK-RU 115M (int8)', kind: 'ctc', frontend: 'nemo80', modelFile: 'model.int8.onnx', vocabFile: 'vocab.txt', frameSeconds: 0.08, maxChunkSeconds: 22, languageSelectable: false, license: 'CC-BY-4.0',
    source: 'https://huggingface.co/OpenVoiceOS/stt_kk_ru_fastconformer_hybrid_large_onnx', from: { 'model.int8.onnx': `${DL}/fastconformer/model.int8.onnx`, 'vocab.txt': `${DL}/fastconformer/vocab.txt` } },
  { id: 'fastconformer-kk-ru-fp32', name: 'FastConformer KK-RU 115M (fp32)', kind: 'ctc', frontend: 'nemo80', modelFile: 'model.onnx', vocabFile: 'vocab.txt', frameSeconds: 0.08, maxChunkSeconds: 22, languageSelectable: false, license: 'CC-BY-4.0',
    source: 'https://huggingface.co/OpenVoiceOS/stt_kk_ru_fastconformer_hybrid_large_onnx', from: { 'model.onnx': `${DL}/fastconformer/model.onnx`, 'vocab.txt': `${DL}/fastconformer/vocab.txt` } },
  { id: 'whisper-small-kk-ru', name: 'Whisper Small, дообучен KK-RU (int8)', kind: 'whisper', timestamps: false, maxChunkSeconds: 22, languageSelectable: true, license: 'other (условия автором не указаны)',
    source: 'https://huggingface.co/KRASR/kazakh-russian-asr-whisper-small-full-ft', from: whisper('.cache/whisper-onnx', '.cache/whisper-q') },
  { id: 'whisper-small-kk', name: 'Whisper Small, дообучен KK (int8)', kind: 'whisper', timestamps: false, maxChunkSeconds: 22, languageSelectable: true, license: 'Apache-2.0',
    source: 'https://huggingface.co/BauyrjanQ/whisper-small-kk', from: whisper('.cache/whisper-b-onnx', '.cache/whisper-b-q') },
  { id: 'whisper-base', name: 'Whisper Base (int8)', kind: 'whisper', timestamps: true, maxChunkSeconds: 22, languageSelectable: true, license: 'Apache-2.0',
    source: 'https://huggingface.co/onnx-community/whisper-base', from: whisper(`${DL}/whisper-base`, `${DL}/whisper-base/onnx`) },
];

async function place(from, to) {
  await mkdir(dirname(to), { recursive: true });
  await rm(to, { force: true });
  await link(from, to).catch(() => copyFile(from, to));
}
async function sha256(path) {
  const h = createHash('sha256');
  for await (const part of createReadStream(path)) h.update(part);
  return h.digest('hex');
}

// Helpers applied after recognition.
const extras = [
  { id: 'punctuation', name: 'Знаки препинания (XLM-RoBERTa, русский и казахский, int8)', license: 'Apache-2.0', source: 'https://huggingface.co/1-800-BAD-CODE/xlm-roberta_punctuation_fullstop_truecase',
    from: { 'model.int8.onnx': `${DL}/punct/xlm/trim/model.int8.onnx`, 'vocab.json': `${DL}/punct/xlm/trim/vocab.json` } },
  { id: 'speakers', name: 'Разделение говорящих (pyannote 3.0, WeSpeaker)', license: 'MIT, CC-BY-4.0', source: 'https://huggingface.co/onnx-community/pyannote-segmentation-3.0, https://huggingface.co/onnx-community/wespeaker-voxceleb-resnet34-LM',
    from: { 'segmentation.onnx': `${DL}/punct/seg/model.onnx`, 'voice.onnx': `${DL}/punct/emb/model.onnx` } },
];

const describe = (l) => Promise.all(l.map(async ({ from, ...model }) => ({
  ...model,
  files: await Promise.all(Object.entries(from).map(async ([path, source]) => {
    await place(source, `public/models/${model.id}/${path}`);
    return { path, bytes: (await stat(source)).size, sha256: await sha256(source) };
  })),
})));
const list = await describe(models), helpers = await describe(extras);
await writeFile('public/models/extras.json', JSON.stringify(helpers, null, 1));
for (const f of ['silero_vad.onnx', 'LICENSE']) await place(`${DL}/vad/${f}`, `public/models/silero-vad/${f}`);
await writeFile('public/models/models.json', JSON.stringify(list, null, 1));
for (const m of [...list, ...helpers]) console.log(m.id, Math.round(m.files.reduce((n, f) => n + f.bytes, 0) / 1e6), 'MB');
