import type { ReactNode } from 'react'

/** A button that picks a photo or a video from the device. */
export function FilePicker({ className, onPick, children }: {
  className?: string
  onPick: (file: File) => void
  children: ReactNode
}) {
  return (
    <label className={className}>
      {children}
      <input
        type="file"
        accept="image/*,video/*"
        className="visually-hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onPick(file)
        }}
      />
    </label>
  )
}
