import { Component, useEffect, useState, type ReactNode } from 'react'
import {
  Link,
  Outlet,
  createFileRoute,
  useLocation,
  useNavigate,
} from '@tanstack/react-router'
import {
  AlertTriangle,
  Bell,
  Building2,
  ChevronDown,
  ClipboardList,
  History,
  LayoutDashboard,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Truck,
  Users,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { BrandLockup, LogoMark } from '@/components/sweetsync/brand'
import {
  NAV_GROUPS,
  findNavItem,
  type NavItem,
} from '@/components/sweetsync/nav'
import { initials } from '@/lib/format'
import { useSweetSync, type SessionUser } from '@/lib/store'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app')({
  component: AppLayout,
})

function AppLayout() {
  const {
    ready,
    user,
    settings,
    branchEnabled,
    branchUnassigned,
    refreshData,
    signOut,
  } = useSweetSync()
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    if (ready && !user) void navigate({ to: '/', replace: true })
  }, [ready, user, navigate])

  if (!ready || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3.5 text-muted-foreground">
          <LogoMark
            className="h-16 w-16 animate-pulse motion-reduce:animate-none"
            logoUrl={settings.logoUrl}
          />
          <p className="text-[14px] font-medium tracking-wide">
            Opening the SweetSync counter…
          </p>
        </div>
      </div>
    )
  }

  const handleSignOut = () => {
    void signOut()
    void navigate({ to: '/', replace: true })
  }

  const showUnassignedBlocker =
    branchEnabled && branchUnassigned && user.role !== 'owner'

  const ownerOnlyBlocked =
    !showUnassignedBlocker &&
    findNavItem(location.pathname)?.ownerOnly &&
    user.role !== 'owner'

  return (
    <div className="flex min-h-screen bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground focus:shadow-lg"
      >
        Skip to main content
      </a>
      <aside className="sticky top-0 hidden h-screen w-[284px] shrink-0 flex-col bg-gradient-burgundy text-sidebar-foreground lg:flex print:hidden">
        <div className="px-6 pb-5 pt-7">
          <Link
            to={showUnassignedBlocker ? '/dashboard' : '/dashboard'}
            aria-label="SweetSync dashboard"
          >
            <BrandLockup
              variant="dark"
              subtitle={settings.name}
              logoUrl={settings.logoUrl}
            />
          </Link>
        </div>
        {!showUnassignedBlocker ? (
          <>
            <div className="px-5 pb-3">
              <Button
                asChild
                size="lg"
                className="h-12 w-full bg-sidebar-primary text-[15px] font-semibold text-sidebar-primary-foreground shadow-sm hover:bg-sidebar-primary/90"
              >
                <Link to="/sale/new">
                  <Plus className="h-5 w-5" /> Record New Sale
                </Link>
              </Button>
            </div>
            <SidebarNav user={user} />
          </>
        ) : (
          <div className="flex-1 px-6 py-4 text-[13px] text-sidebar-foreground/75">
            Waiting for branch assignment before counter features become
            available.
          </div>
        )}
        <SidebarAccount
          user={user}
          branchEnabled={branchEnabled}
          onSignOut={handleSignOut}
        />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          user={user}
          showUnassignedBlocker={showUnassignedBlocker}
          onOpenMenu={() => setMenuOpen(true)}
          onSignOut={handleSignOut}
        />
        <main
          id="main-content"
          tabIndex={-1}
          className="min-w-0 flex-1 px-3.5 pb-[calc(6.75rem+env(safe-area-inset-bottom))] pt-4 focus:outline-none sm:px-6 sm:pt-6 lg:px-9 lg:pb-12 print:p-0"
        >
          {showUnassignedBlocker ? (
            <BranchUnassigned
              onRefresh={() => refreshData()}
              onSignOut={handleSignOut}
            />
          ) : ownerOnlyBlocked ? (
            <OwnerOnly />
          ) : (
            <AppErrorBoundary key={location.pathname}>
              <Outlet />
            </AppErrorBoundary>
          )}
        </main>
      </div>

      {!showUnassignedBlocker ? (
        <MobileNav onOpenMenu={() => setMenuOpen(true)} />
      ) : null}

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent
          side="left"
          className="w-[min(296px,86vw)] border-sidebar-border bg-gradient-burgundy p-0 text-sidebar-foreground"
        >
          <SheetHeader className="px-6 pt-7">
            <SheetTitle className="sr-only">SweetSync navigation</SheetTitle>
            <SheetDescription className="sr-only">
              Pages available to your account
            </SheetDescription>
            <Link to="/dashboard" onClick={() => setMenuOpen(false)}>
              <BrandLockup
                variant="dark"
                subtitle={settings.name}
                logoUrl={settings.logoUrl}
              />
            </Link>
          </SheetHeader>
          {!showUnassignedBlocker ? (
            <SidebarNav user={user} onNavigate={() => setMenuOpen(false)} />
          ) : (
            <div className="flex-1 px-6 py-4 text-[13px] text-sidebar-foreground/75">
              Waiting for branch assignment from an Owner account.
            </div>
          )}
          <SidebarAccount
            user={user}
            branchEnabled={branchEnabled}
            onSignOut={handleSignOut}
          />
        </SheetContent>
      </Sheet>
    </div>
  )
}

function SidebarNav({
  user,
  onNavigate,
}: {
  user: SessionUser
  onNavigate?: () => void
}) {
  return (
    <nav
      aria-label="Main"
      className="flex-1 space-y-6 overflow-y-auto px-4 py-5"
    >
      {NAV_GROUPS.map((group) => {
        const items = group.items.filter(
          (item) => !item.ownerOnly || user.role === 'owner',
        )
        if (!items.length) return null
        return (
          <div key={group.label}>
            <p className="px-3.5 pb-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-sidebar-foreground/50">
              {group.label}
            </p>
            <ul className="space-y-1">
              {items.map((item) => (
                <li key={item.to}>
                  <SidebarLink item={item} onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </nav>
  )
}

function SidebarLink({
  item,
  onNavigate,
}: {
  item: NavItem
  onNavigate?: () => void
}) {
  const Icon = item.icon
  return (
    <Link
      to={item.to}
      onClick={onNavigate}
      className="group relative flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-[14.5px] font-medium text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent/65 hover:text-sidebar-foreground motion-reduce:transition-none data-[status=active]:bg-sidebar-primary/18 data-[status=active]:font-semibold data-[status=active]:text-sidebar-foreground"
    >
      {({ isActive }) => (
        <>
          <span
            aria-hidden
            className={cn(
              'absolute left-0 top-1/2 h-6 w-[3.5px] -translate-y-1/2 rounded-r-full bg-gold transition-opacity',
              isActive ? 'opacity-100' : 'opacity-0',
            )}
          />
          <Icon
            className={cn(
              'h-5 w-5',
              isActive
                ? 'text-gold'
                : 'text-sidebar-foreground/65 group-hover:text-gold',
            )}
          />
          {item.label}
        </>
      )}
    </Link>
  )
}

function SidebarAccount({
  user,
  branchEnabled,
  onSignOut,
}: {
  user: SessionUser
  branchEnabled: boolean
  onSignOut: () => void
}) {
  const roleBranchLabel =
    user.role === 'owner'
      ? branchEnabled
        ? 'Owner · All Branches'
        : 'Owner / Admin'
      : branchEnabled
        ? `Staff · ${user.branchName ?? 'Unassigned'}`
        : 'Staff'
  return (
    <div className="border-t border-sidebar-border/60 p-4">
      <div className="flex items-center gap-3 rounded-xl bg-sidebar-accent/55 px-3 py-2.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-[13.5px] font-bold text-sidebar-primary-foreground">
          {initials(user.name)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold">{user.name}</p>
          <p className="flex items-center gap-1.5 truncate text-[12px] text-sidebar-foreground/65">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{roleBranchLabel}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          aria-label="Sign out"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring"
        >
          <LogOut className="h-4.5 w-4.5" />
        </button>
      </div>
    </div>
  )
}

function TopBar({
  user,
  showUnassignedBlocker,
  onOpenMenu,
  onSignOut,
}: {
  user: SessionUser
  showUnassignedBlocker: boolean
  onOpenMenu: () => void
  onSignOut: () => void
}) {
  const location = useLocation()
  const navigate = useNavigate()
  const {
    variants,
    sales,
    getVariantThreshold,
    branchEnabled,
    branchSwitching,
    branches,
    activeBranchId,
    setActiveBranchId,
  } = useSweetSync()
  const current = findNavItem(location.pathname)
  const lowStock = variants.filter(
    (v) => v.is_active && v.stock_qty <= getVariantThreshold(v.variant_id),
  )
  const pending = sales.filter((s) => s.sale_status === 'draft')
  const alertCount = lowStock.length + (pending.length ? 1 : 0)

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2.5 border-b bg-background/90 px-3.5 backdrop-blur sm:h-18 sm:gap-3.5 sm:px-7 lg:px-9 print:hidden">
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="Open navigation"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-foreground hover:bg-accent lg:hidden"
      >
        <Menu className="h-5.5 w-5.5" />
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[16px] font-semibold leading-tight sm:text-[17px]">
          {showUnassignedBlocker
            ? 'Branch Assignment Required'
            : (current?.label ?? 'SweetSync')}
        </p>
      </div>

      {branchEnabled && !showUnassignedBlocker ? (
        user.role === 'owner' ? (
          <div className="flex items-center gap-1.5">
            <Select
              value={String(activeBranchId)}
              onValueChange={(value) =>
                void setActiveBranchId(value === 'all' ? 'all' : Number(value))
              }
              disabled={branchSwitching}
            >
              <SelectTrigger
                aria-label="Active branch filter"
                className="h-9 w-[142px] rounded-full bg-card px-3 text-[12.5px] font-medium sm:h-10 sm:w-[190px] sm:text-[13.5px]"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {branchSwitching ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                  ) : (
                    <Building2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                  )}
                  <SelectValue placeholder="Branch" />
                </span>
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All Branches</SelectItem>
                {branches.map((b) => (
                  <SelectItem key={b.branch_id} value={String(b.branch_id)}>
                    {b.branch_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <span className="inline-flex h-9 max-w-[175px] items-center gap-1.5 rounded-full border bg-card px-3 text-[12.5px] font-medium text-foreground sm:h-10 sm:max-w-none sm:text-[13.5px]">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="truncate">
              {user.branchName ?? user.branchCode ?? 'Assigned branch'}
            </span>
          </span>
        )
      ) : null}

      {!showUnassignedBlocker ? (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`Notifications (${alertCount})`}
              className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border bg-card text-muted-foreground transition-colors hover:text-foreground sm:h-10.5 sm:w-10.5"
            >
              <Bell className="h-5 w-5" />
              {alertCount ? (
                <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[10.5px] font-bold text-primary-foreground">
                  {alertCount}
                </span>
              ) : null}
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            className="w-[min(22rem,calc(100vw-1.5rem))] p-0"
          >
            <div className="border-b px-4 py-3.5">
              <p className="text-[14.5px] font-semibold">Notifications</p>
            </div>
            {alertCount === 0 ? (
              <div className="px-4 py-7 text-center">
                <p className="text-[14px] font-medium">
                  You&apos;re all caught up
                </p>
                <p className="mt-1 text-[12.5px] text-muted-foreground">
                  New low-stock and draft transaction alerts will appear here.
                </p>
              </div>
            ) : (
              <ul className="max-h-88 divide-y overflow-y-auto">
                {pending.length ? (
                  <li className="px-4 py-3.5">
                    <p className="text-[13.5px] font-medium">
                      {pending.length} draft / pending sale
                      {pending.length === 1 ? '' : 's'}
                    </p>
                    <p className="text-[12.5px] text-muted-foreground">
                      Awaiting completion in Sales History
                    </p>
                  </li>
                ) : null}
                {lowStock.slice(0, 12).map((variant) => (
                  <li key={variant.variant_id} className="px-4 py-3.5">
                    <p className="text-[13.5px] font-medium">
                      {variant.product_name} · {variant.variant_name}
                    </p>
                    <p className="text-[12px] text-muted-foreground">
                      {variant.stock_qty <= 0
                        ? 'Out of stock · record production or restock'
                        : `Only ${variant.stock_qty} left · threshold ${getVariantThreshold(variant.variant_id)}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </PopoverContent>
        </Popover>
      ) : null}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex items-center gap-2.5 rounded-full border bg-card py-1.5 pl-1.5 pr-3 transition-colors hover:bg-accent"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-[12px] font-bold text-primary-foreground">
              {initials(user.name)}
            </span>
            <span className="hidden text-[14px] font-medium sm:block">
              {user.name.split(' ')[0]}
            </span>
            <ChevronDown className="hidden h-4 w-4 text-muted-foreground sm:block" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <div className="px-3 py-2">
            <p className="text-[14px] font-semibold">{user.name}</p>
            <p className="text-[12.5px] text-muted-foreground">
              @{user.username}
              {branchEnabled
                ? ` · ${
                    user.role === 'owner'
                      ? 'All Branches'
                      : (user.branchName ?? 'Unassigned')
                  }`
                : ''}
            </p>
          </div>
          {!showUnassignedBlocker ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => void navigate({ to: '/settings' })}
              >
                <Settings /> Profile &amp; settings
              </DropdownMenuItem>
              {user.role === 'owner' ? (
                <>
                  <DropdownMenuItem
                    onSelect={() => void navigate({ to: '/users' })}
                  >
                    <Users /> Users &amp; roles
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => void navigate({ to: '/audit-log' })}
                  >
                    <ClipboardList /> Audit log
                  </DropdownMenuItem>
                </>
              ) : null}
            </>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={onSignOut}
            className="text-destructive focus:text-destructive"
          >
            <LogOut /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}

function MobileNav({ onOpenMenu }: { onOpenMenu: () => void }) {
  const itemClass =
    'flex min-w-0 flex-1 flex-col items-center gap-1 px-0.5 py-2 text-[11px] font-medium text-muted-foreground data-[status=active]:text-primary'
  return (
    <nav
      aria-label="Quick"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden print:hidden"
    >
      <div className="mx-auto flex max-w-md items-end justify-around px-1 sm:px-2">
        <Link to="/dashboard" className={itemClass}>
          <LayoutDashboard className="h-5 w-5 shrink-0" />
          <span className="truncate">Home</span>
        </Link>
        <Link to="/sales" className={itemClass}>
          <History className="h-5 w-5 shrink-0" />
          <span className="truncate">Sales</span>
        </Link>
        <Link
          to="/sale/new"
          aria-label="Record a new sale"
          className="-mt-4 flex min-w-0 flex-1 flex-col items-center gap-1 pb-2 text-[11px] font-semibold text-primary"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-background sm:h-14 sm:w-14">
            <Plus className="h-5.5 w-5.5 sm:h-6 sm:w-6" />
          </span>
          <span className="truncate">New Sale</span>
        </Link>
        <Link to="/customers" className={itemClass}>
          <Truck className="h-5 w-5 shrink-0" />
          <span className="truncate">Vendors</span>
        </Link>
        <button type="button" onClick={onOpenMenu} className={itemClass}>
          <Menu className="h-5 w-5 shrink-0" />
          <span className="truncate">More</span>
        </button>
      </div>
    </nav>
  )
}

function BranchUnassigned({
  onRefresh,
  onSignOut,
}: {
  onRefresh: () => Promise<void>
  onSignOut: () => void
}) {
  const [refreshing, setRefreshing] = useState(false)

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await onRefresh()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <div className="mx-auto mt-16 max-w-md rounded-xl border bg-card p-8 text-center shadow-sm">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-warning-soft text-warning">
        <MapPin className="h-6 w-6" />
      </span>
      <h1 className="mt-4 text-xl font-semibold">No Branch Assigned Yet</h1>
      <p className="mt-2 text-[14px] text-muted-foreground">
        Your staff account has not been assigned to <strong>Cabiao Branch</strong>{' '}
        or <strong>Pampanga Branch</strong> yet. Ask the Owner / Admin to assign
        your branch under <strong>Users &amp; Roles</strong>, then click Refresh.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
        >
          {refreshing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          Refresh
        </Button>
        <Button type="button" variant="outline" onClick={onSignOut}>
          <LogOut className="h-4 w-4" /> Sign out
        </Button>
      </div>
    </div>
  )
}

function OwnerOnly() {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-xl border bg-card p-8 text-center">
      <ShieldCheck className="mx-auto h-9 w-9 text-primary" />
      <h1 className="mt-3 text-xl font-semibold">Owner access only</h1>
      <p className="mt-2 text-[14.5px] text-muted-foreground">
        This page is limited to the owner account. Ask the owner if you need
        access.
      </p>
      <Button asChild className="mt-6">
        <Link to="/dashboard">Back to dashboard</Link>
      </Button>
    </div>
  )
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  componentDidCatch() {
    // Error handled gracefully by fallback UI without exposing internal stack traces
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="mx-auto mt-16 max-w-lg rounded-xl border bg-card p-8 text-center shadow-sm"
        >
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-warning-soft text-warning">
            <AlertTriangle className="h-6 w-6" />
          </span>
          <h1 className="mt-4 text-xl font-semibold">
            Something went wrong while displaying this page
          </h1>
          <p className="mt-2 text-[14px] text-muted-foreground">
            Your database records are safe. Try reloading this view or returning
            to the dashboard.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button
              type="button"
              onClick={() => this.setState({ hasError: false })}
            >
              <RefreshCw className="h-4 w-4" /> Try again
            </Button>
            <Button asChild variant="outline">
              <Link to="/dashboard">Back to dashboard</Link>
            </Button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
