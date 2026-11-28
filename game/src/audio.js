// Tiny synthesized sounds: no audio files, no network. Every sound is a few
// oscillators through one gain node, created lazily on the first user gesture
// so browsers allow it. M toggles mute.
export function createAudio() {
  let ctx = null;
  let muted = false;

  function ensure() {
    if (!ctx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        ctx = new AC();
      } catch {
        ctx = null;
      }
    }
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(freq, dur, type, vol, when = 0, slideTo = 0) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    const t0 = c.currentTime + when;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  return {
    unlock() { ensure(); },
    toggleMute() { muted = !muted; return muted; },
    get muted() { return muted; },
    jump() { tone(280, 0.16, 'sine', 0.12, 0, 560); },
    coin() { tone(880, 0.09, 'triangle', 0.14); tone(1320, 0.12, 'triangle', 0.1, 0.07); },
    feather() { tone(660, 0.1, 'triangle', 0.14); tone(990, 0.1, 'triangle', 0.12, 0.08); tone(1480, 0.16, 'triangle', 0.1, 0.16); },
    hit() { tone(140, 0.22, 'sawtooth', 0.18, 0, 60); tone(90, 0.25, 'square', 0.1, 0.02, 45); },
    gobble() {
      // A comic gobble: four quick low honks, rising at the end.
      tone(180, 0.09, 'square', 0.09, 0, 140);
      tone(170, 0.09, 'square', 0.09, 0.11, 130);
      tone(190, 0.09, 'square', 0.09, 0.22, 150);
      tone(260, 0.18, 'square', 0.11, 0.33, 340);
    },
    win() {
      [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.14, i * 0.13));
      tone(1319, 0.4, 'triangle', 0.12, 0.55);
    },
    caught() {
      [392, 330, 262, 196].forEach((f, i) => tone(f, 0.25, 'sawtooth', 0.1, i * 0.16));
    },
  };
}
