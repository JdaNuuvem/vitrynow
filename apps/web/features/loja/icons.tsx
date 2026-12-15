// Ícones de linha simples (sem dependência externa) — visual neutro parecido com apps de
// cardápio online, no lugar de emoji colorido.
type IconSize = "sm" | "md" | "lg";

const SIZE_CLASS: Record<IconSize, string> = {
  sm: "loja__icon",
  md: "loja__icon loja__icon--md",
  lg: "loja__icon loja__icon--lg",
};

function Svg({ size, strokeWidth, children }: { size: IconSize; strokeWidth: number; children: React.ReactNode }) {
  // Ícones são decorativos: o nome vem do texto ao lado (ou do aria-label do botão).
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={SIZE_CLASS[size]} aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

export function PinIcon() {
  return (
    <Svg size="sm" strokeWidth={1.8}>
      <path d="M12 21s-6.5-5.6-6.5-11A6.5 6.5 0 0 1 18.5 10c0 5.4-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.2" />
    </Svg>
  );
}

export function CoinIcon() {
  return (
    <Svg size="sm" strokeWidth={1.8}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5v9M9.5 9.5h3.8a1.7 1.7 0 0 1 0 3.4H10a1.7 1.7 0 0 0 0 3.4h4.5" />
    </Svg>
  );
}

export function SearchIcon({ size = "sm" }: { size?: IconSize }) {
  return (
    <Svg size={size} strokeWidth={1.8}>
      <circle cx="10.5" cy="10.5" r="7.5" />
      <path d="m16 16 5 5" />
    </Svg>
  );
}

export function ChatIcon() {
  return (
    <Svg size="sm" strokeWidth={1.8}>
      <path d="M21 11.5a8.5 8.5 0 0 1-12.9 7.3L3 20l1.3-5A8.5 8.5 0 1 1 21 11.5Z" />
      <path d="M9 10h7m-7 3h4" />
    </Svg>
  );
}

export function ListIcon() {
  return (
    <Svg size="lg" strokeWidth={1.8}>
      <path d="M3 15a9 9 0 0 1 18 0M2 15h20M4 18.5h16M12 6V3.5M10.5 3.5h3" />
      <path d="M7.4 11.8a5.5 5.5 0 0 1 2.3-2" />
    </Svg>
  );
}

export function FiltersIcon() {
  return (
    <Svg size="md" strokeWidth={1.8}>
      <rect x="3" y="3" width="7" height="7" rx="2" />
      <rect x="14" y="3" width="7" height="7" rx="2" />
      <rect x="3" y="14" width="7" height="7" rx="2" />
      <rect x="14" y="14" width="7" height="7" rx="2" />
    </Svg>
  );
}

export function OrdersIcon() {
  return (
    <Svg size="lg" strokeWidth={1.8}>
      <path d="M4.5 21V5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v16l-3.75-2.5L12 21l-3.75-2.5Z" />
      <path d="M8.5 8h7m-7 4h5" />
    </Svg>
  );
}

export function CloseIcon() {
  return (
    <Svg size="lg" strokeWidth={2}>
      <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
    </Svg>
  );
}

export function ClockIcon() {
  return (
    <Svg size="md" strokeWidth={1.8}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ChevronIcon() {
  return (
    <Svg size="md" strokeWidth={2}>
      <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function TrashIcon() {
  return (
    <Svg size="md" strokeWidth={1.8}>
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function InfoIcon() {
  return (
    <Svg size="md" strokeWidth={1.8}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" strokeLinecap="round" />
    </Svg>
  );
}

export function PlusIcon() {
  return (
    <Svg size="md" strokeWidth={2.1}>
      <path d="M12 4v16M4 12h16" />
    </Svg>
  );
}

export function MinusIcon() {
  return (
    <Svg size="md" strokeWidth={2.1}>
      <path d="M4 12h16" />
    </Svg>
  );
}
