import { cn } from '@/lib/utils'

export function LogoMark({
  className,
  logoUrl = '/brand/sweetsync-logo.png',
}: {
  className?: string
  logoUrl?: string
}) {
  return (
    <span
      className={cn(
        'relative inline-flex shrink-0 overflow-hidden rounded-full bg-[#c8193a] ring-2 ring-gold/45',
        className,
      )}
    >
      <img
        src={logoUrl}
        alt="SweetSync logo"
        width={112}
        height={112}
        className="h-full w-full object-contain"
      />
    </span>
  )
}

export function BrandLockup({
  variant = 'light',
  className,
  subtitle = "Aying's Homemade Pastillas",
  logoUrl,
}: {
  variant?: 'light' | 'dark'
  className?: string
  subtitle?: string
  logoUrl?: string
}) {
  const dark = variant === 'dark'
  return (
    <div className={cn('flex items-center gap-3.5', className)}>
      <LogoMark className="h-13 w-13" logoUrl={logoUrl} />
      <div className="min-w-0">
        <p
          className={cn(
            'truncate text-[21px] font-bold leading-none tracking-tight',
            dark ? 'text-sidebar-foreground' : 'text-foreground',
          )}
        >
          SweetSync
        </p>
        <p
          className={cn(
            'mt-1.5 truncate text-[10px] font-semibold uppercase tracking-[0.18em]',
            dark ? 'text-sidebar-foreground/65' : 'text-muted-foreground',
          )}
        >
          {subtitle}
        </p>
      </div>
    </div>
  )
}
