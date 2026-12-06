import { useCallback, useEffect, useMemo, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import {
  AlertTriangle,
  ClipboardList,
  Download,
  Info,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  PageHeader,
  PaginationBar,
  StatTile,
} from '@/components/sweetsync/parts'
import { api } from '@/lib/api'
import { downloadCsv } from '@/lib/csv'
import type { DbAuditLog } from '@/lib/fixtures'
import { formatDateTime } from '@/lib/format'
import { useSweetSync } from '@/lib/store'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/_app/audit-log')({
  head: () => ({ meta: [{ title: 'Audit Log · SweetSync' }] }),
  component: AuditLogPage,
})

const PAGE_SIZE = 15

const ENTITY_LABELS: Record<string, string> = {
  sale: 'Sales',
  inventory_movement: 'Inventory',
  product: 'Products',
  product_variant: 'Variants / SKUs',
  vendor: 'Vendors',
  employee: 'Employees',
  branch: 'Branches',
}

function actionBadgeTone(action: string): string {
  if (action.includes('delete') || action.includes('void')) {
    return 'bg-destructive/12 text-destructive'
  }
  if (action.includes('create') || action.includes('upload') || action.includes('login')) {
    return 'bg-success-soft text-success'
  }
  if (action.includes('logout')) {
    return 'bg-muted text-muted-foreground'
  }
  return 'bg-accent text-gold-deep'
}

function formatActionLabel(action: string): string {
  return action
    .split('_')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ')
}

function AuditLogPage() {
  const { user, branchEnabled, activeBranchId, activeBranch } = useSweetSync()
  const [logs, setLogs] = useState<DbAuditLog[]>([])
  const [auditEnabled, setAuditEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [query, setQuery] = useState('')
  const [entityFilter, setEntityFilter] = useState('all')
  const [employeeFilter, setEmployeeFilter] = useState('all')
  const [page, setPage] = useState(1)

  useEffect(() => {
    if (user?.role !== 'owner') return
    let cancelled = false
    api
      .auditLogs({ branch_id: activeBranchId })
      .then((res) => {
        if (cancelled) return
        setAuditEnabled(res.audit_enabled)
        setLogs(res.logs)
        setError(null)
      })
      .catch((err) => {
        if (cancelled) return
        setError(
          err instanceof Error ? err.message : 'Unable to load audit log.',
        )
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [user?.role, activeBranchId])

  const handleRefresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.auditLogs({
        branch_id: activeBranchId,
      })
      setAuditEnabled(res.audit_enabled)
      setLogs(res.logs)
      toast.success('Audit log refreshed.')
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to refresh audit log.'
      setError(message)
      toast.error(message)
    } finally {
      setLoading(false)
    }
  }, [activeBranchId])

  const employeeOptions = useMemo(() => {
    const names = new Set<string>()
    for (const log of logs) {
      if (log.employee_name) names.add(log.employee_name)
    }
    return [...names].sort((a, b) => a.localeCompare(b))
  }, [logs])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return logs.filter((log) => {
      if (entityFilter !== 'all' && log.entity_type !== entityFilter) {
        return false
      }
      if (employeeFilter !== 'all' && log.employee_name !== employeeFilter) {
        return false
      }
      if (!q) return true
      return (
        log.employee_name.toLowerCase().includes(q) ||
        log.action_type.toLowerCase().includes(q) ||
        log.entity_type.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        String(log.entity_id ?? '').includes(q)
      )
    })
  }, [logs, entityFilter, employeeFilter, query])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const visible = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  )

  const todayCount = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return logs.filter((log) => log.created_at.slice(0, 10) === today).length
  }, [logs])

  const uniqueActors = useMemo(
    () => new Set(logs.map((log) => log.employee_name)).size,
    [logs],
  )

  const exportCsv = () => {
    downloadCsv(
      `sweetsync-audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Audit ID',
        'Timestamp',
        ...(branchEnabled ? ['Branch'] : []),
        'Employee',
        'Role',
        'Action',
        'Module / Table',
        'Record ID',
        'Summary',
      ],
      filtered.map((log) => [
        log.audit_id,
        log.created_at,
        ...(branchEnabled
          ? [log.branch_name ?? log.branch_code ?? 'Shared / Historical']
          : []),
        log.employee_name,
        log.employee_role,
        log.action_type,
        log.entity_type,
        log.entity_id ?? '',
        log.summary,
      ]),
    )
    toast.success(`Exported ${filtered.length} audit log entries to CSV.`)
  }

  return (
    <div className="mx-auto max-w-content space-y-6 animate-fade-in-up">
      <PageHeader
        eyebrow="Administration · Accountability"
        title="Audit Log"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleRefresh()}
              disabled={loading}
            >
              <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
              Refresh
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={exportCsv}
              disabled={filtered.length === 0}
            >
              <Download className="h-4 w-4" /> Export CSV
            </Button>
          </>
        }
      />

      {!auditEnabled ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning-soft/70 px-5 py-4 text-[14px]"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
          <div>
            <p className="font-semibold text-foreground">
              Audit log table is not yet created in MySQL
            </p>
            <p className="mt-1 text-muted-foreground">
              Run the additive migration{' '}
              <code className="rounded bg-background/80 px-1.5 py-0.5 text-[12.5px]">
                migrations/001_audit_log.sql
              </code>{' '}
              on your MySQL database (after taking a backup) to enable persistent
              audit logging. Existing tables, photos, and records will not be
              modified.
            </p>
          </div>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-5 py-3.5 text-[14px] text-destructive"
        >
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4">
        <StatTile
          label="Recorded events"
          value={String(logs.length)}
          hint="Latest 300 entries in MySQL audit_log"
          icon={ClipboardList}
        />
        <StatTile
          label="Events today"
          value={String(todayCount)}
          hint="Actions recorded on today's date"
          icon={ShieldCheck}
          tone="success"
        />
        <StatTile
          label="Active employees logged"
          value={String(uniqueActors)}
          hint="Distinct employee accounts in this log"
          icon={ShieldCheck}
          tone="gold"
          className="col-span-2 sm:col-span-1"
        />
      </div>

      <section className="overflow-hidden rounded-xl border bg-card">
        <div className="flex flex-col gap-2.5 border-b p-3.5 sm:p-5 lg:flex-row lg:items-center lg:gap-3">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setPage(1)
              }}
              aria-label="Search audit log"
              placeholder="Search employee, action, record ID…"
              className="w-full pl-10"
            />
          </div>
          <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:w-auto lg:items-center lg:gap-2.5">
            <Select
              value={entityFilter}
              onValueChange={(v) => {
                setEntityFilter(v)
                setPage(1)
              }}
            >
              <SelectTrigger
                className="h-10 w-full min-w-0 lg:w-[180px]"
                aria-label="Filter by module"
              >
                <SelectValue placeholder="All modules" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All modules</SelectItem>
                {Object.entries(ENTITY_LABELS).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={employeeFilter}
              onValueChange={(v) => {
                setEmployeeFilter(v)
                setPage(1)
              }}
            >
              <SelectTrigger
                className="h-10 w-full min-w-0 lg:w-[180px]"
                aria-label="Filter by employee"
              >
                <SelectValue placeholder="All employees" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All employees</SelectItem>
                {employeeOptions.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {branchEnabled && activeBranchId !== 'all' ? (
          <div className="flex items-center gap-2 border-b bg-muted/30 px-5 py-2.5 text-[12.5px] text-muted-foreground">
            <Info className="h-4 w-4 shrink-0 text-primary" />
            <span>
              Filtering by{' '}
              <strong>{activeBranch?.branch_name ?? 'selected branch'}</strong>.
              Historical pre-branch records and shared catalog/login entries
              without a branch appear under <strong>All Branches</strong>.
            </span>
          </div>
        ) : null}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[14px]">
            <thead className="border-b bg-muted/40 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-5 py-3.5">Timestamp</th>
                <th className="px-5 py-3.5">Employee</th>
                <th className="px-5 py-3.5">Action</th>
                <th className="px-5 py-3.5">Affected Record</th>
                <th className="px-5 py-3.5">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {loading ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-5 py-10 text-center text-muted-foreground"
                  >
                    Loading audit trail…
                  </td>
                </tr>
              ) : visible.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-5 py-10 text-center text-muted-foreground"
                  >
                    {auditEnabled
                      ? 'No audit events match your current filters.'
                      : 'Audit logging will appear here once migrations/001_audit_log.sql is applied.'}
                  </td>
                </tr>
              ) : (
                visible.map((log) => (
                  <tr key={log.audit_id} className="hover:bg-muted/20">
                    <td className="tabular whitespace-nowrap px-5 py-3.5 text-[13px] text-muted-foreground">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-semibold">{log.employee_name}</p>
                      <p className="text-[12px] capitalize text-muted-foreground">
                        {log.employee_role}
                      </p>
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={cn(
                          'inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold',
                          actionBadgeTone(log.action_type),
                        )}
                      >
                        {formatActionLabel(log.action_type)}
                      </span>
                      {branchEnabled ? (
                        <div className="mt-1 flex flex-wrap gap-1">
                          <span className="rounded border bg-muted/50 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-muted-foreground">
                            {log.branch_code ?? 'Shared / Historical'}
                          </span>
                        </div>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-[13px]">
                      <span className="font-medium">
                        {ENTITY_LABELS[log.entity_type] ?? log.entity_type}
                      </span>
                      {log.entity_id !== null ? (
                        <span className="ml-1.5 font-mono text-[12px] text-muted-foreground">
                          #{log.entity_id}
                        </span>
                      ) : null}
                    </td>
                    <td className="max-w-md px-5 py-3.5 text-[13.5px]">
                      {log.summary}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          page={safePage}
          pageCount={pageCount}
          totalItems={filtered.length}
          pageSize={PAGE_SIZE}
          itemLabel="audit entries"
          onPageChange={setPage}
        />
      </section>
    </div>
  )
}
