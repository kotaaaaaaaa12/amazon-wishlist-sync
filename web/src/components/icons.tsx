// Inline SVG icons (colourless, currentColor) — same paths as the current dashboard.
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const

export const SearchIcon = () => (
  <svg {...base}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16L21 21" />
  </svg>
)

export const FilterIcon = () => (
  <svg {...base}>
    <path d="M4 7h16M7 12h10M10 17h4" />
  </svg>
)

export const GearIcon = () => (
  <svg {...base} strokeWidth={1.6}>
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.09a2 2 0 0 1 1 1.74v.5a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.09a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)

export const ChevronRightIcon = () => (
  <svg {...base}>
    <path d="M9 6l6 6-6 6" />
  </svg>
)

export const ChevronLeftIcon = () => (
  <svg {...base}>
    <path d="M15 6l-6 6 6 6" />
  </svg>
)

export const ChevronDownIcon = () => (
  <svg {...base}>
    <path d="M6 9l6 6 6-6" />
  </svg>
)

export const ArrowUpIcon = () => (
  <svg {...base} strokeWidth={2}>
    <path d="M6 14l6-6 6 6" />
  </svg>
)

export const ExternalIcon = () => (
  <svg {...base}>
    <path d="M7 17L17 7M9 7h8v8" />
  </svg>
)

export const CloseIcon = () => (
  <svg {...base} strokeWidth={2}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
)

export const CheckIcon = () => (
  <svg {...base} strokeWidth={2.2}>
    <path d="M4.5 12.5l5 5L19.5 7" />
  </svg>
)

export const HeartIcon = ({ className = '' }: { className?: string }) => (
  <svg {...base} className={className} strokeWidth={1.6}>
    <path d="M12 20.5C7 16.5 3.5 13.3 3.5 9.6 3.5 6.8 5.6 4.8 8.2 4.8c1.6 0 3 .8 3.8 2 .8-1.2 2.2-2 3.8-2 2.6 0 4.7 2 4.7 4.8 0 3.7-3.5 6.9-8.5 10.9Z" />
  </svg>
)

export const PlusIcon = () => (
  <svg {...base} strokeWidth={2}>
    <path d="M12 5v14M5 12h14" />
  </svg>
)

export const MinusIcon = () => (
  <svg {...base} strokeWidth={2}>
    <path d="M5 12h14" />
  </svg>
)

export const TrendUpIcon = () => (
  <svg {...base} strokeWidth={2}>
    <path d="M4 17l6-6 4 4 6-7" />
    <path d="M14 8h6v6" />
  </svg>
)
