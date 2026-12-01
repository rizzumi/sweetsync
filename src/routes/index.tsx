import { useEffect, useState } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  Eye,
  EyeOff,
  Info,
  Loader2,
  Lock,
  Sparkles,
  UserRound,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { BrandLockup, LogoMark } from '@/components/sweetsync/brand'
import { useSweetSync } from '@/lib/store'

export const Route = createFileRoute('/')({
  component: SignInPage,
})

const HIGHLIGHTS = [
  { label: 'Sales Counter', value: 'Walk-in POS & Receipts' },
  { label: 'Catalog & Vendors', value: '31 Products · 44 Variants' },
  { label: 'Stock Movements', value: 'Live MySQL Ledger' },
]

function SignInPage() {
  const { user, ready, settings, signIn } = useSweetSync()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (ready && user) void navigate({ to: '/dashboard', replace: true })
  }, [ready, user, navigate])

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await signIn(username, password)
      await navigate({ to: '/dashboard', replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid min-h-screen bg-background lg:grid-cols-[1.12fr_1fr]">
      <section className="relative hidden overflow-hidden bg-gradient-burgundy px-14 py-12 text-sidebar-foreground lg:flex lg:flex-col">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 h-[460px] w-[460px] rounded-full border border-gold/20"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -right-10 -top-10 h-[300px] w-[300px] rounded-full border border-gold/25"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-32 -left-24 h-[420px] w-[420px] rounded-full bg-primary/30 blur-3xl"
        />

        <div className="relative flex items-center gap-4">
          <LogoMark className="h-[76px] w-[76px]" logoUrl={settings.logoUrl} />
          <div>
            <p className="text-[22px] font-bold leading-tight tracking-tight">
              {settings.name}
            </p>
            <p className="mt-1.5 text-[10.5px] font-semibold uppercase tracking-[0.22em] text-sidebar-foreground/65">
              SweetSync Management System
            </p>
          </div>
        </div>

        <div className="relative my-auto max-w-2xl py-10">
          <span className="inline-flex items-center gap-2 rounded-full border border-gold/40 bg-sidebar-accent/45 px-4 py-1.5 text-[11.5px] font-semibold uppercase tracking-[0.16em] text-gold">
            <Sparkles className="h-3.5 w-3.5" />
            Est. {settings.established} · {settings.location}
          </span>
          <h1 className="mt-6 font-script text-[74px] font-normal leading-none text-sidebar-foreground xl:text-[86px]">
            SweetSync
          </h1>
          <p className="mt-4 max-w-xl text-[16.5px] leading-relaxed text-sidebar-foreground/85">
            One unified counter for sales, product variants, supplier vendors,
            inventory movements, and financial reports for the family business.
          </p>
          <div className="mt-8 grid gap-3.5 sm:grid-cols-3">
            {HIGHLIGHTS.map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-sidebar-border/60 bg-sidebar-accent/45 px-4 py-3.5"
              >
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-sidebar-foreground/60">
                  {item.label}
                </p>
                <p className="mt-1 text-[14.5px] font-semibold">{item.value}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="relative mb-6 max-w-xl overflow-hidden rounded-xl border border-sidebar-border/60 shadow-lg">
          <img
            src="/img/ayings-pastillas.jpg"
            alt="Homemade pastillas on a wooden board"
            width={900}
            height={320}
            className="h-44 w-full object-cover object-center opacity-92"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-sidebar/90 via-sidebar/15 to-transparent" />
          <p className="absolute bottom-3 left-4 text-[13px] font-medium tracking-wide text-sidebar-foreground/95">
            Handcrafted in Cabiao, Nueva Ecija since {settings.established}
          </p>
        </div>
        <p className="relative max-w-xl text-[12.5px] leading-relaxed text-sidebar-foreground/60">
          “Made with carabao&apos;s milk, sugar and a lot of patience.” Internal
          business management system — for the owner and authorized staff only.
        </p>
      </section>

      <section className="flex items-center justify-center px-4 py-8 sm:px-6 sm:py-12 md:px-12">
        <div className="w-full max-w-[460px] animate-fade-in-up rounded-2xl border bg-card p-5 shadow-sm sm:p-9">
          <BrandLockup
            className="lg:hidden"
            subtitle={settings.name}
            logoUrl={settings.logoUrl}
          />

          <div className="mt-6 lg:mt-0">
            <h2 className="text-[30px] font-bold leading-tight tracking-tight">
              Welcome back
            </h2>
            <p className="mt-1.5 text-[15px] text-muted-foreground">
              Sign in with your employee account to open the counter.
            </p>
          </div>

          <form onSubmit={onSubmit} className="mt-7 space-y-5" noValidate>
            <div className="space-y-2">
              <Label htmlFor="username" className="text-[14px] font-semibold">
                Username
              </Label>
              <div className="relative">
                <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="Enter your employee username"
                  className="h-12 bg-background pl-11 text-[15px]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="password" className="text-[14px] font-semibold">
                Password
              </Label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  className="h-12 bg-background pl-11 pr-11 text-[15px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {showPassword ? (
                    <EyeOff className="h-4.5 w-4.5" />
                  ) : (
                    <Eye className="h-4.5 w-4.5" />
                  )}
                </button>
              </div>
            </div>

            {error ? (
              <Alert variant="destructive" role="alert">
                <AlertDescription className="text-[13.5px]">
                  {error}
                </AlertDescription>
              </Alert>
            ) : null}

            <Button
              type="submit"
              size="lg"
              disabled={submitting}
              className="h-12 w-full text-[15.5px] font-semibold"
            >
              {submitting ? <Loader2 className="animate-spin" /> : null}
              {submitting ? 'Signing in…' : 'Sign in to SweetSync'}
            </Button>

            <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <Info className="h-4 w-4 shrink-0" />
              Need a password reset or new employee login? Ask the Owner /
              Admin.
            </p>
          </form>
        </div>
      </section>
    </div>
  )
}
