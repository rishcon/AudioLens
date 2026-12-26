/** Records the sound of one tab after the operator's click. The tab stays audible. */
export async function startTabCapture(streamId: string, onPcm: (pcm: Float32Array) => void, onEnd: () => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } } as unknown as MediaTrackConstraints,
  });
  const speakers = new AudioContext();
  speakers.createMediaStreamSource(stream).connect(speakers.destination);
  // The context resamples to the rate the models need.
  const context = new AudioContext({ sampleRate: 16000 });
  await context.audioWorklet.addModule(chrome.runtime.getURL('capture-worklet.js'));
  const node = new AudioWorkletNode(context, 'audiolens-capture', { numberOfOutputs: 0 });
  node.port.onmessage = (e: MessageEvent<Float32Array>) => onPcm(e.data);
  context.createMediaStreamSource(stream).connect(node);
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    for (const t of stream.getTracks()) t.stop();
    void context.close(); void speakers.close();
    onEnd();
  };
  stream.getAudioTracks()[0]!.addEventListener('ended', stop);
  return stop;
}
