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
  closing: { notes: [1040, 1040], length: 0.13, volume: 0.35 },
  drift: { notes: [520, 520, 520], length: 0.1, volume: 0.35 },
  gap: { notes: [780], length: 0.2, volume: 0.25 },
  moved: { notes: [660, 880], length: 0.16, volume: 0.25 },
}

export function play(name: keyof typeof SOUNDS) {
  if (audio?.state !== 'running') return
  const { notes, length, volume } = SOUNDS[name]
  notes.forEach((frequency, i) => {
    const start = audio!.currentTime + i * (length + 0.05)
    const tone = audio!.createOscillator()
    const level = audio!.createGain()
    tone.frequency.value = frequency
    level.gain.setValueAtTime(0, start)
    level.gain.linearRampToValueAtTime(volume, start + 0.01)
    level.gain.setValueAtTime(volume, start + length - 0.03)
    level.gain.linearRampToValueAtTime(0, start + length)
    tone.connect(level).connect(audio!.destination)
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
  const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }
  await orientation.lock?.('landscape').catch(() => {})
}
