import camera from '../assets/step-camera.webp'
import contrast from '../assets/step-contrast.webp'
import veil from '../assets/step-veil.webp'

const STEPS = [
  [camera, 'The camera sees a faint road', 'The truck and the lane lines are there, but only slightly darker or lighter than the fog. A camera records those small differences as numbers, even where our eyes see plain grey.'],
  [veil, 'The app removes the white veil', 'It measures how bright the fog is and how thick it looks around each part of the picture, then takes that much white away.'],
  [contrast, 'What is left is made stronger', 'The faint differences are stretched until edges, lines and vehicles stand out. It also strengthens noise, so the picture looks grainy.'],
]

/** Fixed places for the drops in the drawing, so it looks the same every time. */
const DROPS = Array.from({ length: 46 }, (_, i) => ({
  x: 215 + ((i * 97) % 330), y: 38 + ((i * 61) % 190), r: 2.5 + (i % 4),
}))

export function HowItWorks() {
  return (
    <section className="how" aria-labelledby="how-title">
      <h2 id="how-title">How it sees in fog</h2>
      <div>
        <p>
          Fog is a cloud at ground level: tiny drops of water floating in the air. Each drop scatters light. Some light
          from the road still reaches you, but it is mixed with a lot of white light from the drops, and that hides the view.
        </p>

        <figure className="fog-drawing">
          <svg viewBox="0 0 760 270" role="img" aria-label="Light from a truck passes through fog drops to a phone. Part of it arrives directly. The drops also send white light to the phone.">
            <g className="truck">
              <rect x="40" y="70" width="110" height="105" rx="5" />
              <rect x="52" y="180" width="26" height="28" rx="4" />
              <rect x="112" y="180" width="26" height="28" rx="4" />
              <circle cx="56" cy="160" r="8" className="lamp" />
              <circle cx="134" cy="160" r="8" className="lamp" />
            </g>
            {DROPS.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.r} className="drop" />)}
            <path className="direct" d="M165 132H628" />
            <path className="direct" d="m616 123 14 9-14 9" />
            {[[330, 40], [430, 62], [385, 226], [500, 214]].map(([x, y]) => (
              <path key={x} className="stray" d={`M${x} ${y}L628 ${y < 130 ? 112 : 152}`} />
            ))}
            <g className="phone">
              <rect x="646" y="66" width="70" height="132" rx="10" />
              <circle cx="663" cy="132" r="9" />
            </g>
          </svg>
          <figcaption>
            <span><i className="key is-direct" />Light from the road that gets through</span>
            <span><i className="key is-stray" />White light added by the drops</span>
          </figcaption>
        </figure>

        <p>
          There is no special lens, and no filter is taken off the camera. The app works on the picture itself, many
          times a second:
        </p>

        <ol className="steps">
          {STEPS.map(([src, title, text]) => (
            <li key={title}>
              <img src={src} alt="" width="640" height="480" loading="lazy" />
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
        <p className="note">Computer-generated scene, cleared by the app's own filter.</p>

        <h3>What it cannot do</h3>
        <p>
          It cannot show what never reached the camera. If the fog is so thick that no light from a vehicle gets
          through, the vehicle stays invisible, and nothing on screen tells you so. Oncoming headlights also look larger
          than they are. An empty road on the screen does not mean the road is empty.
        </p>
      </div>
    </section>
  )
}
