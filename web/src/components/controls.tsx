// Lightweight CSS replacements for the Liquid Glass kit controls.
//
// Every mounted WebGL glass surface re-snapshots/repaints against the whole
// 147-item list DOM on layout/list changes, which dropped FPS on iPhone
// (filter panel, Priority taps, Settings open). These controls keep the same
// look — translucent gradient, specular top edge, pill shapes, solid active
// state, press scale — with no canvas, no DOM snapshot and no backdrop blur,
// so mounting/pressing them is nearly free. Kit files stay in the repo
// verbatim but are no longer imported.
import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'

import { ChevronDownIcon, CloseIcon } from './icons'

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
}

export function SegmentedTabs<T extends string>(props: {
  'aria-label': string
  size?: 'md' | 'lg'
  value: T
  onValueChange: (value: T) => void
  options: Array<SegmentedOption<T>>
  className?: string
  // Wishlist tab bar: the parent is a horizontal scroller (.tab-bar-scroll).
  // Enables swipe-vs-tap disambiguation and keeps the active tab in view by
  // scrolling only the bar horizontally (never the page).
  scrollable?: boolean
}) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const dragRef = useRef<{ x: number; y: number; moved: boolean; endedAt: number } | null>(null)
  const revealedOnce = useRef(false)
  const selectedIndex = Math.max(
    0,
    props.options.findIndex((option) => option.value === props.value),
  )

  useEffect(() => {
    if (!props.scrollable) return
    const scroller = rootRef.current?.parentElement
    const tab = refs.current[selectedIndex]
    if (!scroller || !tab || scroller.scrollWidth <= scroller.clientWidth) return
    const pad = 12
    const scrollerRect = scroller.getBoundingClientRect()
    const tabRect = tab.getBoundingClientRect()
    const tabLeft = tabRect.left - scrollerRect.left + scroller.scrollLeft
    const tabRight = tabLeft + tabRect.width
    let left: number | null = null
    if (tabLeft < scroller.scrollLeft + pad) left = tabLeft - pad
    else if (tabRight > scroller.scrollLeft + scroller.clientWidth - pad)
      left = tabRight - scroller.clientWidth + pad
    if (left === null) {
      revealedOnce.current = true
      return
    }
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    scroller.scrollTo({
      left: Math.max(0, left),
      behavior: revealedOnce.current && !reduceMotion ? 'smooth' : 'auto',
    })
    revealedOnce.current = true
  }, [props.scrollable, selectedIndex])

  const onPointerDown = (event: PointerEvent) => {
    if (!props.scrollable) return
    dragRef.current = { x: event.clientX, y: event.clientY, moved: false, endedAt: 0 }
  }
  const onPointerMove = (event: PointerEvent) => {
    const drag = dragRef.current
    if (!drag || drag.moved) return
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 10) drag.moved = true
  }
  const onPointerEnd = () => {
    if (dragRef.current) dragRef.current.endedAt = Date.now()
  }
  // A swipe that ends on a tab must not select it. Browsers usually suppress
  // the click after a scroll drag, but small drags can still produce one.
  const onClickCapture = (event: MouseEvent) => {
    const drag = dragRef.current
    if (drag?.moved && Date.now() - drag.endedAt < 400) {
      event.preventDefault()
      event.stopPropagation()
      dragRef.current = null
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const last = props.options.length - 1
    let next: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = selectedIndex >= last ? 0 : selectedIndex + 1
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = selectedIndex <= 0 ? last : selectedIndex - 1
    } else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    if (next === null) return
    event.preventDefault()
    props.onValueChange(props.options[next].value)
    refs.current[next]?.focus()
  }

  return (
    <div
      ref={rootRef}
      role="tablist"
      aria-label={props['aria-label']}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onClickCapture={onClickCapture}
      className={`segmented ${props.size === 'lg' ? 'segmented-lg' : ''} ${props.className ?? ''}`}
    >
      {props.options.map((option, index) => {
        const active = option.value === props.value
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={`segmented-tab ${active ? 'segmented-tab-active' : ''}`}
            onClick={() => props.onValueChange(option.value)}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function PillInput(props: {
  id?: string
  type?: string
  inputMode?: 'numeric' | 'text' | 'search'
  min?: number
  max?: number
  step?: number
  maxLength?: number
  placeholder?: string
  value: string
  onValueChange: (value: string) => void
  disabled?: boolean
  clearable?: boolean
  clearLabel?: string
  start?: ReactNode
  size?: 'md' | 'lg'
  className?: string
  'aria-label'?: string
}) {
  const clearable = props.clearable !== false && props.value !== '' && !props.disabled
  return (
    <span className={`pill-field ${props.size === 'lg' ? 'pill-field-lg' : ''} ${props.className ?? ''}`}>
      {props.start !== undefined && (
        <span aria-hidden className="pill-field-prefix">
          {props.start}
        </span>
      )}
      <input
        id={props.id}
        type={props.type ?? 'text'}
        inputMode={props.inputMode}
        min={props.min}
        max={props.max}
        step={props.step}
        maxLength={props.maxLength}
        placeholder={props.placeholder}
        value={props.value}
        disabled={props.disabled}
        aria-label={props['aria-label']}
        onChange={(e) => props.onValueChange(e.target.value)}
      />
      {clearable && (
        <button
          type="button"
          aria-label={props.clearLabel ?? 'Clear'}
          className="pill-field-clear"
          onClick={() => props.onValueChange('')}
        >
          <CloseIcon />
        </button>
      )}
    </span>
  )
}

// Native select in pill-field clothing: same look as the old GlassSelect
// trigger, no WebGL surface, iOS gets its native picker. With a label it
// renders the label above the field (filter panel / budget-auto layout);
// without, just the field (sort control, where the label is the aria-label).
export function PillSelect(props: {
  label?: string
  value: string
  onValueChange: (value: string) => void
  options: Array<{ value: string; label: string }>
  className?: string
}) {
  const field = (
    <span className={`pill-field ${props.label ? 'w-full' : (props.className ?? '')}`}>
      <select
        value={props.value}
        onChange={(e) => props.onValueChange(e.target.value)}
        aria-label={props.label}
      >
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span aria-hidden className="pill-field-chevron">
        <ChevronDownIcon />
      </span>
    </span>
  )
  if (!props.label) return field
  return (
    <label className={`flex min-w-0 flex-col gap-1 ${props.className ?? ''}`}>
      <span className="text-sm font-medium text-ink">{props.label}</span>
      {field}
    </label>
  )
}
