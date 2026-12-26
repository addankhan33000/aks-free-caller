const DTMF_FREQUENCIES: Record<string, [number, number]> = {
  '1': [697, 1209],
  '2': [697, 1336],
  '3': [697, 1477],
  '4': [770, 1209],
  '5': [770, 1336],
  '6': [770, 1477],
  '7': [852, 1209],
  '8': [852, 1336],
  '9': [852, 1477],
  '*': [941, 1209],
  '0': [941, 1336],
  '#': [941, 1477],
};

let sharedAudioCtx: AudioContext | null = null;

export function playDtmfTone(digit: string, durationMs = 140): void {
  const pair = DTMF_FREQUENCIES[digit];
  if (!pair) return;

  try {
    const AudioCtx = window.AudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }

    const now = sharedAudioCtx.currentTime;
    const gain = sharedAudioCtx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationMs / 1000);
    gain.connect(sharedAudioCtx.destination);

    const oscLow = sharedAudioCtx.createOscillator();
    const oscHigh = sharedAudioCtx.createOscillator();
    oscLow.type = 'sine';
    oscHigh.type = 'sine';
    oscLow.frequency.value = pair[0];
    oscHigh.frequency.value = pair[1];
    oscLow.connect(gain);
    oscHigh.connect(gain);

    oscLow.start(now);
    oscHigh.start(now);
    oscLow.stop(now + durationMs / 1000);
    oscHigh.stop(now + durationMs / 1000);
  } catch {
    // Audio playback unavailable
  }
}
