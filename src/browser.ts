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

export function beep() {
  if (audio?.state !== 'running') return
  const start = audio.currentTime
  for (const at of [0, 0.18]) {
    const tone = audio.createOscillator()
    const volume = audio.createGain()
    tone.frequency.value = 1040
    volume.gain.setValueAtTime(0, start + at)
    volume.gain.linearRampToValueAtTime(0.35, start + at + 0.01)
    volume.gain.setValueAtTime(0.35, start + at + 0.1)
    volume.gain.linearRampToValueAtTime(0, start + at + 0.13)
    tone.connect(volume).connect(audio.destination)
    tone.start(start + at)
    tone.stop(start + at + 0.14)
  }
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
