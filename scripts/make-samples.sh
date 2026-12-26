#!/usr/bin/env bash
# Dev machine only: files for tests/e2e/prototype.mjs. Needs ffmpeg and public/bench.
cd "$(dirname "$0")/.." && mkdir -p .cache/samples && cd .cache/samples
A=../../public/bench/audio
RU=$(ls $A/ru-*.wav | head -1)
for x in mp3 ogg opus flac m4a webm; do ffmpeg -v error -y -i "$RU" -ar 48000 -ac 2 a.$x; done
head -c 40000 /dev/urandom > broken.mp3
ffmpeg -v error -y -f lavfi -i anullsrc=r=16000:cl=mono -t 20 silence.wav
ls $A/ru-*.wav | head -12 | sed "s#.*#file '&'#" > list.txt
ffmpeg -v error -y -f concat -safe 0 -i list.txt -ac 2 -ar 44100 -b:a 128k two-minutes.mp3
