import { ALL_FORMATS, AudioBufferSource, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, QUALITY_HIGH, canEncodeAudio } from 'mediabunny';
import { copyTimedAudio } from './audio-timing.js';

/** Assemble audio and the recorded video without waiting for playback. */
export async function exportRecording({ video, song, songBuffer: decodedSong, duration, delay, startOffset = 0, mirrored, copyVideo = false, onProgress = () => {}, signal }) {
  signal?.throwIfAborted();
  if (!window.AudioEncoder || !window.VideoDecoder || !(await canEncodeAudio('aac'))) {
    throw new Error('Fast export needs AAC encoding and WebCodecs. Update iOS and Safari to version 26 or later.');
  }
  signal?.throwIfAborted();
  // Export must not open or close a live output session used by the review player.
  const context = new OfflineAudioContext(1, 1, decodedSong?.sampleRate || 48000);
  let input, output, conversion, cancelPromise;
  const cancel = () => { cancelPromise = Promise.allSettled([conversion?.cancel(), output?.cancel()]); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    onProgress(0);
    const songBuffer = decodedSong || await context.decodeAudioData(await song.arrayBuffer());
    signal?.throwIfAborted();
    input = new Input({ formats: ALL_FORMATS, source: new BlobSource(video) });
    const target = new BufferTarget();
    output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    duration ??= await input.computeDuration();
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('The recording has no playable duration.');
    conversion = await Conversion.init({
      input, output, composable: true,
      audio: { discard: true },
      ...(copyVideo ? { copy: { mode: 'forced' } } : { video: { flip: mirrored, allowTransformationMetadata: !mirrored, codec: 'avc', quality: QUALITY_HIGH } }),
    });
    signal?.throwIfAborted();
    if (!conversion.isValid || !conversion.utilizedTracks.length) throw new Error('This recording format cannot be exported on this device.');
    const audio = new AudioBufferSource({ codec: 'aac', bitrate: 192000 });
    output.addAudioTrack(audio);
    await output.start();
    const rate = songBuffer.sampleRate;
    const total = Math.ceil(duration * rate);
    const channels = Math.min(songBuffer.numberOfChannels, 2);
    const shift = Math.round(delay * rate);
    const songOffset = Math.max(0, Math.round(startOffset * rate));
    for (let pos = 0; pos < total; pos += rate) {
      signal?.throwIfAborted();
      const length = Math.min(rate, total - pos);
      const chunk = context.createBuffer(channels, length, rate);
      copyTimedAudio(songBuffer, chunk, pos, shift, songOffset);
      await Promise.all([audio.add(chunk), conversion.execute({ until: (pos + length) / rate })]);
      onProgress(Math.min(99, Math.round((pos + length) / total * 100)));
    }
    signal?.throwIfAborted();
    audio.close();
    if (conversion.state !== 'done') await conversion.execute();
    await output.finalize();
    signal?.throwIfAborted();
    onProgress(100);
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    signal?.removeEventListener('abort', cancel);
    if (cancelPromise) await cancelPromise;
    if (signal?.aborted) {
      if (conversion && conversion.state !== 'canceled' && conversion.state !== 'done') await conversion.cancel().catch(() => {});
      if (output && output.state !== 'canceled' && output.state !== 'finalized') await output.cancel().catch(() => {});
    }
    input?.dispose();
  }
}

/** Save the reviewed file. Mirroring changes only the picture, copying its audio. */
export async function saveRecording({ video, mirrored, onProgress = () => {}, signal }) {
  signal?.throwIfAborted();
  if (!mirrored) { onProgress(100); return video; }
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(video) });
  let conversion;
  const cancel = () => { void conversion?.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
    conversion = await Conversion.init({ input, output,
      video: { flip: true, allowTransformationMetadata: false, codec: 'avc', quality: QUALITY_HIGH },
      audio: { forceTranscode: false },
    });
    signal?.throwIfAborted();
    if (!conversion.isValid || !conversion.utilizedTracks.length) throw new Error('This recording cannot be mirrored on this device.');
    conversion.onProgress = progress => onProgress(Math.round(progress * 100));
    await conversion.execute();
    signal?.throwIfAborted();
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    signal?.removeEventListener('abort', cancel);
    if (signal?.aborted && conversion && conversion.state !== 'canceled' && conversion.state !== 'done') await conversion.cancel().catch(() => {});
    input.dispose();
  }
}
