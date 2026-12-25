import { useEffect, useState } from 'react'
import { unlockSound } from '../browser'
import { allowOrientation } from '../orientation'
import type { Opening } from '../App'
import { FilePicker } from './FilePicker'
import { HeroDemo } from './HeroDemo'
import { HowItWorks } from './HowItWorks'
import { SignIcon } from './SignIcon'
import { SIGN_KINDS, type SignKind } from '../engine/signs'

interface InstallEvent extends Event {
  prompt: () => Promise<unknown>
}

const FEATURES = [
  ['Clears the haze', 'Works out how thick the fog is around each part of the picture and removes it, many times a second.'],
  ['Marks what is ahead', 'Puts a box around vehicles, people and animals. It searches the cleared picture, so it finds things the foggy one hides.'],
  ['Reads Indian road signs', 'Spots speed limits, warnings and other signs, and keeps them at the side of the screen after you pass.'],
  ['Shows how far the car ahead is', 'Marks the vehicle in front with its rough distance, and tells you when you follow too closely.'],
  ['Watches your lane', 'Beeps when you drift over a painted line, and tells you when the traffic ahead has moved off.'],
  ['Warns when something closes in', 'Beeps and turns the box red when an object straight ahead is growing fast.'],
  ['Picks the mode for you', 'Auto reads the fog and the light, then switches between Light fog, Dense fog, Night boost and Off.'],
  ['Shows the lanes', 'Lane assist paints road markings and edges amber. Cartoon reduces the scene to bold shapes.'],
  ['Saves what you see', 'Take a picture or record up to 10 minutes. Both go straight to your phone.'],
]

const SIGN_GROUPS: [string, SignKind['group'][]][] = [
  ['Rules', ['rule', 'must']], ['Speed limits, in km/h', ['speed']], ['Warnings', ['warn']],
]

export function Home({ onOpen }: { onOpen: (what: Opening) => void }) {
  const [install, setInstall] = useState<InstallEvent | null>(null)

  useEffect(() => {
    const offer = (e: Event) => {
      e.preventDefault()
      setInstall(e as InstallEvent)
    }
    const installed = () => setInstall(null)
    window.addEventListener('beforeinstallprompt', offer)
    window.addEventListener('appinstalled', installed)
    return () => {
      window.removeEventListener('beforeinstallprompt', offer)
      window.removeEventListener('appinstalled', installed)
    }
  }, [])

  const open = (what: Opening) => {
    unlockSound()
    allowOrientation()
    onOpen(what)
  }

  return (
    <div className="home">
      <header className="hero">
        <HeroDemo />
        <div className="hero-text">
          <p className="brand">RastaDrishti</p>
          <h1>See the road through the fog</h1>
          <p className="lede">
            Point your phone's rear camera at the road. The fog clears on screen as you watch, and vehicles, people
            and animals get marked. Nothing leaves your phone.
          </p>
          <div className="actions">
            <button className="button primary" onClick={() => open({ kind: 'camera' })}>Start camera</button>
            <FilePicker className="button" onPick={(file) => open({ kind: 'file', file })}>
              Try a photo or video
            </FilePicker>
          </div>
        </div>
      </header>

      <main>
        <section className="safety" aria-labelledby="safety-title">
          <h2 id="safety-title">Before you drive</h2>
          <div>
            <p>
              This is for a passenger or a dashboard-mounted phone. The driver should not hold or watch the screen.
            </p>
            <p>
              It only enhances what the camera can already see. The boxes, signs, distances and warnings will miss things and are
              sometimes wrong, so never rely on them. Fog lights, low speed and a safe distance still matter most.
            </p>
          </div>
        </section>

        <HowItWorks />

        <section className="features" aria-labelledby="features-title">
          <h2 id="features-title">What it does</h2>
          <dl>
            {FEATURES.map(([name, text]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="sign-guide" aria-labelledby="signs-title">
          <h2 id="signs-title">Signs it can read</h2>
          <div>
            {SIGN_GROUPS.map(([title, groups]) => (
              <div key={title}>
                <h3>{title}</h3>
                <ul>
                  {SIGN_KINDS.map((s, kind) => groups.includes(s.group) && (
                    <li key={s.id}><SignIcon kind={kind} />{s.name.replace('Speed limit ', '')}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section className="offline" aria-labelledby="offline-title">
          <h2 id="offline-title">Works without signal</h2>
          <div>
            <p>
              Open the live view once with a connection, with Detect and Signs turned on. After that it works offline. Add it to
              your home screen to open it like an app.
            </p>
            {install && (
              <button className="button" onClick={() => void install.prompt().finally(() => setInstall(null))}>
                Install RastaDrishti
              </button>
            )}
          </div>
        </section>
      </main>

      <footer>
        <p>
          Based on <a href="https://github.com/nsisodiya/fog-vision">Fog Vision by Narendra Sisodiya</a>, MIT License.
          Object detection by <a href="https://github.com/Megvii-BaseDetection/YOLOX">YOLOX</a>, Apache License 2.0.
          Sign drawings adapted from <a href="https://github.com/mapillary/mapillary_sprite_source">Mapillary</a>, MIT License.
        </p>
        <p><a href="https://github.com/Intruder0512/fogvision">Source code</a></p>
      </footer>
    </div>
  )
}
