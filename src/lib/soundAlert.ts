// Sistema de Alerta Sonoro para Mensagens e Notificações do PontoDigital
// Combina Web Audio API + WAV PCM em memória desbloqueado no primeiro toque do usuário

let audioCtx: AudioContext | null = null;
let audioUnlocked = false;
let chimeAudioUrl: string | null = null;
let sharedAudioEl: HTMLAudioElement | null = null;
let lastPlayedAt = 0;

const PLAY_COOLDOWN_MS = 1200;

/**
 * Gera um áudio WAV PCM (duplo toque agradável D5 -> A5) em memória para máxima compatibilidade mobile
 */
function buildChimeWavDataUrl(): string {
  if (chimeAudioUrl) return chimeAudioUrl;

  const sampleRate = 22050;
  const durationSec = 0.55;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // Cabeçalho WAV RIFF
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // Subchunk1Size (PCM)
  view.setUint16(20, 1, true); // AudioFormat (1 = PCM)
  view.setUint16(22, 1, true); // NumChannels (Mono)
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  // Notas: 587.33 Hz (D5) de 0s..0.18s e 880 Hz (A5) de 0.14s..0.55s
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;

    if (t < 0.22) {
      const env1 = Math.sin(Math.PI * Math.min(1, t / 0.015)) * Math.exp(-t * 11);
      sample += Math.sin(2 * Math.PI * 587.33 * t) * 0.42 * env1;
    }

    if (t >= 0.14) {
      const t2 = t - 0.14;
      const env2 = Math.sin(Math.PI * Math.min(1, t2 / 0.015)) * Math.exp(-t2 * 7.5);
      sample += Math.sin(2 * Math.PI * 880 * t2) * 0.5 * env2;
    }

    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.floor(clamped * 32767), true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  chimeAudioUrl = `data:audio/wav;base64,${btoa(binary)}`;
  return chimeAudioUrl;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
    }
  }
  return audioCtx;
}

/**
 * Deve ser chamado uma vez no carregamento do app para desbloquear áudio no mobile após o primeiro toque
 */
export function initAudioUnlock(): () => void {
  if (typeof window === 'undefined') return () => {};

  const unlock = () => {
    if (audioUnlocked) return;

    try {
      const ctx = getAudioContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      if (!sharedAudioEl) {
        sharedAudioEl = new Audio(buildChimeWavDataUrl());
        sharedAudioEl.preload = 'auto';
        sharedAudioEl.volume = 0.01;
        sharedAudioEl
          .play()
          .then(() => {
            if (sharedAudioEl) {
              sharedAudioEl.pause();
              sharedAudioEl.currentTime = 0;
              sharedAudioEl.volume = 0.85;
            }
            audioUnlocked = true;
          })
          .catch(() => {
            if (sharedAudioEl) {
              sharedAudioEl.volume = 0.85;
            }
          });
      } else {
        audioUnlocked = true;
      }

      if (!sharedPunchAudioEl) {
        sharedPunchAudioEl = new Audio(buildPunchReminderWavDataUrl());
        sharedPunchAudioEl.preload = 'auto';
        sharedPunchAudioEl.volume = 0.01;
        sharedPunchAudioEl
          .play()
          .then(() => {
            if (sharedPunchAudioEl) {
              sharedPunchAudioEl.pause();
              sharedPunchAudioEl.currentTime = 0;
              sharedPunchAudioEl.volume = 0.95;
            }
          })
          .catch(() => {
            if (sharedPunchAudioEl) {
              sharedPunchAudioEl.volume = 0.95;
            }
          });
      }
    } catch {
      // Ignora silenciosamente
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });

  return () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('touchstart', unlock);
    window.removeEventListener('keydown', unlock);
  };
}

/**
 * Dispara o alerta sonoro + vibração ao receber nova mensagem da empresa
 */
export function playMessageAlertSound(force = false): void {
  if (typeof window === 'undefined') return;

  const now = Date.now();
  if (!force && now - lastPlayedAt < PLAY_COOLDOWN_MS) {
    return;
  }
  lastPlayedAt = now;

  // Vibração tátil para celulares Android suportados
  try {
    if ('vibrate' in navigator) {
      navigator.vibrate([220, 90, 220]);
    }
  } catch {
    // Ignora se bloqueado
  }

  // 1. Tenta via HTMLAudioElement pré-carregado (WAV PCM)
  let playedViaAudio = false;
  try {
    const audio = sharedAudioEl || new Audio(buildChimeWavDataUrl());
    sharedAudioEl = audio;
    audio.volume = 0.85;
    audio.currentTime = 0;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.catch(() => {
        playViaWebAudio();
      });
    }
    playedViaAudio = true;
  } catch {
    playedViaAudio = false;
  }

  if (!playedViaAudio) {
    playViaWebAudio();
  }
}

function playViaWebAudio(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    gain1.gain.setValueAtTime(0.16, now);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.26);

    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880, now + 0.14);
    gain2.gain.setValueAtTime(0.2, now + 0.14);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.14);
    osc2.stop(now + 0.56);
  } catch (err) {
    console.debug('Alerta sonoro WebAudio indisponível:', err);
  }
}

let punchReminderAudioUrl: string | null = null;
let sharedPunchAudioEl: HTMLAudioElement | null = null;
let lastPunchSoundAt = 0;

/**
 * Gera um áudio WAV PCM distinto (três toques ascendentes E5 -> G#5 -> B5 repetidos)
 * para alertar claramente que faltam 5 minutos para bater o ponto.
 */
function buildPunchReminderWavDataUrl(): string {
  if (punchReminderAudioUrl) return punchReminderAudioUrl;

  const sampleRate = 22050;
  const durationSec = 1.45;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  // Sequência de alarme gentil e marcante: duas séries de 3 bipes ascendentes
  const notes = [
    { start: 0.00, dur: 0.16, freq: 659.25 }, // E5
    { start: 0.17, dur: 0.16, freq: 830.61 }, // G#5
    { start: 0.34, dur: 0.28, freq: 987.77 }, // B5
    { start: 0.78, dur: 0.16, freq: 659.25 }, // E5
    { start: 0.95, dur: 0.16, freq: 830.61 }, // G#5
    { start: 1.12, dur: 0.32, freq: 987.77 }, // B5
  ];

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;

    for (const note of notes) {
      if (t >= note.start && t < note.start + note.dur) {
        const nt = t - note.start;
        const attack = Math.min(1, nt / 0.012);
        const decay = Math.exp(-nt * 6.5);
        const env = Math.sin((Math.PI * attack) / 2) * decay;
        sample += Math.sin(2 * Math.PI * note.freq * nt) * 0.45 * env;
        // Harmônico sutil para maior clareza no alto-falante do celular
        sample += Math.sin(4 * Math.PI * note.freq * nt) * 0.12 * env;
      }
    }

    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + i * 2, Math.floor(clamped * 32767), true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  punchReminderAudioUrl = `data:audio/wav;base64,${btoa(binary)}`;
  return punchReminderAudioUrl;
}

/**
 * Dispara o alerta sonoro + vibração de lembrete de ponto (5 minutos antes)
 */
export function playPunchReminderSound(force = false): void {
  if (typeof window === 'undefined') return;

  const now = Date.now();
  if (!force && now - lastPunchSoundAt < PLAY_COOLDOWN_MS) {
    return;
  }
  lastPunchSoundAt = now;
  // Evita colisão imediata com o som genérico de mensagem (ex: push chegando junto)
  lastPlayedAt = now;

  try {
    if ('vibrate' in navigator) {
      navigator.vibrate([300, 120, 300, 120, 450]);
    }
  } catch {
    // Ignora se bloqueado
  }

  let playedViaAudio = false;
  try {
    const audio = sharedPunchAudioEl || new Audio(buildPunchReminderWavDataUrl());
    sharedPunchAudioEl = audio;
    audio.volume = 0.95;
    audio.currentTime = 0;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise.catch(() => {
        playPunchReminderViaWebAudio();
      });
    }
    playedViaAudio = true;
  } catch {
    playedViaAudio = false;
  }

  if (!playedViaAudio) {
    playPunchReminderViaWebAudio();
  }
}

function playPunchReminderViaWebAudio(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const base = ctx.currentTime;
    const notes = [
      { start: 0.00, dur: 0.16, freq: 659.25 },
      { start: 0.17, dur: 0.16, freq: 830.61 },
      { start: 0.34, dur: 0.28, freq: 987.77 },
      { start: 0.78, dur: 0.16, freq: 659.25 },
      { start: 0.95, dur: 0.16, freq: 830.61 },
      { start: 1.12, dur: 0.32, freq: 987.77 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, base + note.start);
      gain.gain.setValueAtTime(0.001, base + note.start);
      gain.gain.linearRampToValueAtTime(0.24, base + note.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, base + note.start + note.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(base + note.start);
      osc.stop(base + note.start + note.dur + 0.02);
    }
  } catch (err) {
    console.debug('Alerta sonoro de ponto WebAudio indisponível:', err);
  }
}

