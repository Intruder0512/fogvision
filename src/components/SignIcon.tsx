import sprite from '../assets/signs.webp'
import { SIGN_KINDS, SPRITE_COLUMNS } from '../engine/signs'

const ROWS = Math.ceil(SIGN_KINDS.length / SPRITE_COLUMNS)

/** The picture of one sign. Always shown next to its name, so it has no text of its own. */
export function SignIcon({ kind }: { kind: number }) {
  const x = ((kind % SPRITE_COLUMNS) / (SPRITE_COLUMNS - 1)) * 100
  const y = (Math.floor(kind / SPRITE_COLUMNS) / (ROWS - 1)) * 100
  return (
    <span
      className="sign-icon" aria-hidden="true"
      style={{
        backgroundImage: `url(${sprite})`, backgroundPosition: `${x}% ${y}%`,
        backgroundSize: `${SPRITE_COLUMNS * 100}% ${ROWS * 100}%`,
      }}
    />
  )
}
