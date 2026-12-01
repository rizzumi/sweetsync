import {
  BarChart3,
  Boxes,
  Candy,
  ClipboardList,
  History,
  LayoutDashboard,
  Settings,
  ShoppingBag,
  ShieldCheck,
  Truck,
  type LucideIcon,
} from 'lucide-react'

export type AppPath =
  | '/dashboard'
  | '/sale/new'
  | '/sales'
  | '/customers'
  | '/products'
  | '/inventory'
  | '/reports'
  | '/users'
  | '/audit-log'
  | '/settings'

export type NavItem = {
  label: string
  shortLabel?: string
  to: AppPath
  icon: LucideIcon
  description: string
  ownerOnly?: boolean
}

export type NavGroup = { label: string; items: NavItem[] }

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      {
        label: 'Dashboard',
        to: '/dashboard',
        icon: LayoutDashboard,
        description: 'Business performance and live stock alerts',
      },
    ],
  },
  {
    label: 'Counter',
    items: [
      {
        label: 'Record New Sale',
        shortLabel: 'New Sale',
        to: '/sale/new',
        icon: ShoppingBag,
        description: 'Ring up a walk-in transaction',
      },
      {
        label: 'Sales History',
        shortLabel: 'Sales',
        to: '/sales',
        icon: History,
        description: 'Receipts, payments and transaction statuses',
      },
    ],
  },
  {
    label: 'Catalog',
    items: [
      {
        label: 'Vendors',
        shortLabel: 'Vendors',
        to: '/customers',
        icon: Truck,
        description: "Suppliers of Aying's Homemade Pastillas",
      },
      {
        label: 'Products',
        to: '/products',
        icon: Candy,
        description: 'Products, variants, SKUs and selling prices',
      },
      {
        label: 'Inventory',
        to: '/inventory',
        icon: Boxes,
        description: 'Live variant stock and movement history',
      },
    ],
  },
  {
    label: 'Insights',
    items: [
      {
        label: 'Reports',
        to: '/reports',
        icon: BarChart3,
        description: 'Sales analytics, movement reports and CSV export',
      },
    ],
  },
  {
    label: 'Administration',
    items: [
      {
        label: 'Users & Roles',
        shortLabel: 'Users',
        to: '/users',
        icon: ShieldCheck,
        ownerOnly: true,
        description: 'Employee accounts and permissions',
      },
      {
        label: 'Audit Log',
        shortLabel: 'Audit',
        to: '/audit-log',
        icon: ClipboardList,
        ownerOnly: true,
        description: 'Accountability trail of employee actions',
      },
      {
        label: 'Settings',
        to: '/settings',
        icon: Settings,
        description: 'Business profile, receipt and system settings',
      },
    ],
  },
]

export const NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items)

export const findNavItem = (pathname: string) =>
  NAV_ITEMS.find(
    (item) => pathname === item.to || pathname.startsWith(`${item.to}/`),
  )
