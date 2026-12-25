import { describe, expect, it } from 'vitest'
import { cameraTilt, heldAt, turnFor, upFromAngles } from '../src/orientation'

const held = (beta: number, gamma: number) => heldAt(upFromAngles(beta, gamma))

describe('which way up', () => {
  it('knows the four ways to hold a phone', () => {
    expect(held(90, 0)).toBe(0)
    expect(held(0, -90)).toBe(90)    // Its top points left.
    expect(held(0, 90)).toBe(270)    // Its top points right.
    expect(held(-90, 0)).toBe(180)
  })
  it('allows for a stand that leans back or sits a little crooked', () => {
    expect(held(0, -70)).toBe(90)
    expect(held(15, -80)).toBe(90)
    expect(held(60, 0)).toBe(0)
  })
  it('does not guess when the phone lies flat or halfway', () => {
    expect(held(5, 5)).toBeNull()
    expect(held(45, -89)).toBeNull()
  })
  it('turns the page only when the phone has not done it', () => {
    expect(turnFor(90, 0)).toBe(90)
    expect(turnFor(90, 90)).toBe(0)
    expect(turnFor(270, 270)).toBe(0)
    expect(turnFor(0, 90)).toBe(270)
  })
  it('measures how far the camera looks up', () => {
    expect(cameraTilt(upFromAngles(90, 0))).toBeCloseTo(0)
    expect(cameraTilt(upFromAngles(100, 0))).toBeCloseTo(10)
    expect(cameraTilt(upFromAngles(0, -80))).toBeCloseTo(-10)
  })
})
