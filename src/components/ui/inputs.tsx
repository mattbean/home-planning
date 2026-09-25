import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Units } from '../../store/types'
import { formatLength, parseLength, FT, IN } from '../../lib/units'

interface LengthInputProps {
  value: number | undefined
  units: Units
  onChange: (m: number) => void
  placeholder?: string
  min?: number
  label?: string
  suffix?: ReactNode
  'aria-label'?: string
}

/**
 * A length field that understands how people actually type measurements:
 * 12' 6", 12.5, 150", 3.8 m… Arrow keys nudge by an inch (or a foot with Shift).
 */
export function LengthInput({ value, units, onChange, placeholder, min = 0.05, label, suffix, ...rest }: LengthInputProps) {
  const shown = value == null ? '' : formatLength(value, units)
  const [text, setText] = useState(shown)
  const [bad, setBad] = useState(false)
  const focused = useRef(false)
  const cancelled = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(shown)
  }, [shown])

  const commit = () => {
    // Escape, an empty field, or an untouched value all leave things as they were.
    if (cancelled.current || !text.trim() || text.trim() === shown) {
      cancelled.current = false
      setText(shown)
      return
    }
    const m = parseLength(text, units)
    if (m == null || m < min) {
      setBad(true)
      setTimeout(() => setBad(false), 500)
      setText(shown)
      return
    }
    onChange(m)
    setText(formatLength(m, units))
  }
  const step = (dir: number, big: boolean) => {
    const base = value ?? parseLength(placeholder ?? '', units) ?? 0
    const inc = units === 'imperial' ? (big ? FT : IN) : big ? 0.1 : 0.01
    const next = Math.max(min, base + dir * inc)
    onChange(next)
    setText(formatLength(next, units))
  }
  return (
    <label className={`field ${bad ? 'bad' : ''}`}>
      {label && <span className="field-label">{label}</span>}
      <span className="field-box">
        <input
          value={text}
          placeholder={placeholder}
          aria-label={rest['aria-label'] ?? label}
          onFocus={(e) => {
            focused.current = true
            e.target.select()
          }}
          onBlur={() => {
            focused.current = false
            commit()
          }}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            if (e.key === 'Escape') {
              cancelled.current = true
              ;(e.target as HTMLInputElement).blur()
            }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              step(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey)
            }
            e.stopPropagation()
          }}
        />
        {suffix}
      </span>
    </label>
  )
}

export function TextInput({ value, onChange, placeholder, className, autoFocusSignal }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; autoFocusSignal?: number }) {
  const [text, setText] = useState(value)
  const ref = useRef<HTMLInputElement>(null)
  const focused = useRef(false)
  const cancelled = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(value)
  }, [value])
  useEffect(() => {
    if (autoFocusSignal) {
      ref.current?.focus()
      ref.current?.select()
    }
  }, [autoFocusSignal])
  const commit = () => {
    const v = text.trim()
    if (!cancelled.current && v && v !== value) onChange(v)
    else setText(value)
    cancelled.current = false
  }
  return (
    <input
      ref={ref}
      className={className ?? 'text-input'}
      value={text}
      placeholder={placeholder}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false
        commit()
      }}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') {
          cancelled.current = true
          ;(e.target as HTMLInputElement).blur()
        }
        e.stopPropagation()
      }}
    />
  )
}

export function DegreesInput({ value, onChange }: { value: number; onChange: (deg: number) => void }) {
  const shown = `${Math.round(((value % 360) + 360) % 360)}°`
  const [text, setText] = useState(shown)
  const focused = useRef(false)
  const cancelled = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(shown)
  }, [shown])
  return (
    <span className="field-box deg">
      <input
        value={text}
        aria-label="Rotation in degrees"
        onFocus={(e) => {
          focused.current = true
          e.target.select()
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          focused.current = false
          const n = parseFloat(text)
          if (!cancelled.current && text !== shown && Number.isFinite(n)) onChange(n)
          else setText(shown)
          cancelled.current = false
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            cancelled.current = true
            ;(e.target as HTMLInputElement).blur()
          }
          e.stopPropagation()
        }}
      />
    </span>
  )
}

export function Swatches({ colors, value, onChange, labels, size = 26 }: { colors: string[]; value?: string; onChange: (c: string) => void; labels?: string[]; size?: number }) {
  return (
    <div className="swatches" role="radiogroup">
      {colors.map((c, i) => (
        <button
          key={c}
          role="radio"
          aria-checked={value?.toLowerCase() === c.toLowerCase()}
          aria-label={labels?.[i] ?? c}
          title={labels?.[i]}
          className={`swatch ${value?.toLowerCase() === c.toLowerCase() ? 'on' : ''}`}
          style={{ background: c, width: size, height: size }}
          onClick={() => onChange(c)}
        />
      ))}
    </div>
  )
}

export function Segmented<T extends string>({ options, value, onChange, small }: { options: { value: T; label: ReactNode; title?: string }[]; value: T; onChange: (v: T) => void; small?: boolean }) {
  return (
    <div className={`seg ${small ? 'small' : ''}`} role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)} title={o.title}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
