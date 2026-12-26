/** Small helpers around browser features that may be missing. */

let audio: AudioContext | null = null

/** Browsers only allow sound after a tap, so this is called from click handlers. */
export function unlockSound() {
  try {
    audio ??= new AudioContext()
    void audio.resume()
  } catch {
    // No sound on this browser; the alert is still shown.
  }
}

/** Each warning has its own sound, so it can be told apart without looking. */
const SOUNDS = {
  /** Very fast and high: something grows quickly right ahead. */
  closing: { notes: [1320, 1320, 1320], length: 0.09, wave: 'square', volume: 0.5 },
  /** Two beeps, like a parking sensor. */
  near: { notes: [1000, 1000], length: 0.13, wave: 'square', volume: 0.4 },
  /** One lower beep. */
  gap: { notes: [780], length: 0.3, wave: 'square', volume: 0.3 },
  drift: { notes: [440, 440, 440], length: 0.12, wave: 'sawtooth', volume: 0.45 },
  /** Three rising notes. */
  moved: { notes: [660, 880, 1175], length: 0.2, wave: 'triangle', volume: 0.95 },
} satisfies Record<string, { notes: number[]; length: number; wave: OscillatorType; volume: number }>

export type SoundName = keyof typeof SOUNDS

export function play(name: SoundName) {
  if (!audio) return
  if (audio.state === 'running') return ring(audio, name)
  // A call, another app or the camera starting can pause the sound. Late is worse than silent, though.
  const asked = performance.now()
  const context = audio
  void context.resume().then(() => {
    if (performance.now() - asked < 1000) ring(context, name)
  }).catch(() => {})
}

function ring(context: AudioContext, name: SoundName) {
  const { notes, length, wave, volume } = SOUNDS[name]
  notes.forEach((frequency, i) => {
    const start = context.currentTime + 0.02 + i * (length + 0.05)
    const tone = context.createOscillator()
    const level = context.createGain()
    tone.type = wave
    tone.frequency.value = frequency
    level.gain.setValueAtTime(0, start)
    level.gain.linearRampToValueAtTime(volume, start + 0.01)
    level.gain.setValueAtTime(volume, start + length - 0.03)
    level.gain.linearRampToValueAtTime(0, start + length)
    tone.connect(level).connect(context.destination)
    tone.start(start)
    tone.stop(start + length + 0.01)
  })
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function timestamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/** Keeps the screen on until the returned function is called. */
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | null = null
  let done = false
  const request = async () => {
    if (done || document.visibilityState !== 'visible' || !navigator.wakeLock) return
    try {
      lock = await navigator.wakeLock.request('screen')
      if (done) void lock.release()
    } catch {
      // Refused, for example on low battery.
    }
  }
  document.addEventListener('visibilitychange', request)
  void request()
  return () => {
    done = true
    document.removeEventListener('visibilitychange', request)
    void lock?.release()
  }
}

export async function toggleFullscreen() {
  if (document.fullscreenElement) return document.exitFullscreen()
  await document.documentElement.requestFullscreen()
}
