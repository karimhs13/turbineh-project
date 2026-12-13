// Marca de Turbine: rotor de tres palas. Mismo dibujo que public/turbine.svg (icono de la pestaña).
export function Logo({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="14" className="fill-primary" />
      <g className="fill-primary-foreground" transform="translate(32 32)">
        <path id="pala-logo" d="M0 0 C-4 -6 -5 -15 0 -24 C5 -15 4 -6 0 0 Z" />
        <use href="#pala-logo" transform="rotate(120)" />
        <use href="#pala-logo" transform="rotate(240)" />
      </g>
      <circle cx="32" cy="32" r="4" fill="#E0A84A" />
    </svg>
  )
}

export function Marca({ subtitulo, grande }: { subtitulo?: string; grande?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <Logo className={grande ? "size-10" : "size-7"} />
      <span className="flex flex-col leading-tight">
        <span className={grande ? "text-xl font-semibold tracking-tight" : "text-lg font-semibold tracking-tight"}>Turbine</span>
        {subtitulo && <span className="text-xs text-muted-foreground">{subtitulo}</span>}
      </span>
    </span>
  )
}
