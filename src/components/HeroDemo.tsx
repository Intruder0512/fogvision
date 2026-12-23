import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { FogEngine } from '../engine/engine'
import { PRESETS } from '../engine/presets'

const SAMPLE = `${import.meta.env.BASE_URL}sample-road.jpg`

/** The real filter running on a sample picture: foggy on the left of the line, cleared on the right. */
export function HeroDemo() {
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<FogEngine | null>(null)
  const [split, setSplit] = useState(0.5)
  /** The line's position on screen, in percent, or null while the demo is not running. */
  const [line, setLine] = useState<number | null>(null)

  useEffect(() => {
    const box = host.current!
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    let e: FogEngine
    try {
      e = new FogEngine(canvas, null, 'cover')
    } catch {
      return   // No WebGL: the plain picture underneath stays visible.
    }
    box.append(canvas)
    e.setMode('dense', PRESETS.dense)
    e.setCompare(true)
    const image = new Image()
    image.src = SAMPLE
    let alive = true
    void image.decode().then(() => {
      if (!alive) return
      e.showImage(image)
      engine.current = e
      requestAnimationFrame(() => requestAnimationFrame(() => alive && setLine(50)))
    }).catch(() => {})
    return () => {
      alive = false
      engine.current = null
      e.dispose()
      canvas.remove()
    }
  }, [])

  const move = (percent: number) => {
    const e = engine.current
    const width = host.current?.clientWidth
    if (!e || !width) return
    const at = Math.min(97, Math.max(3, percent))
    const fraction = e.picture().fraction((at / 100) * width)
    setLine(at)
    setSplit(fraction)
    e.setSplit(fraction)
  }

  const drag = (ev: PointerEvent<HTMLDivElement>) => {
    if (ev.type === 'pointerdown') ev.currentTarget.setPointerCapture(ev.pointerId)
    if (!ev.currentTarget.hasPointerCapture(ev.pointerId)) return
    const r = host.current!.getBoundingClientRect()
    move(((ev.clientX - r.left) / r.width) * 100)
  }

  return (
    <div className="demo" ref={host}>
      <img src={SAMPLE} alt="A highway in fog with a truck ahead and an oncoming car. Computer-generated scene." />
      {line !== null && (
        <div
          className="demo-line"
          style={{ left: `${line}%` }}
          role="slider"
          tabIndex={0}
          aria-label="Compare the foggy and the cleared picture"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(split * 100)}
          onPointerDown={drag}
          onPointerMove={drag}
          onKeyDown={(ev) => {
            const by = { ArrowLeft: -4, ArrowRight: 4 }[ev.key]
            if (!by) return
            ev.preventDefault()
            move(line + by)
          }}
        >
          <span className="demo-grip" aria-hidden="true" />
        </div>
      )}
    </div>
  )
}
