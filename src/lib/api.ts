/**
 * Centralized API Client for SweetSync
 *
 * Ready for local Laragon PHP API today and Node.js / Express + Railway MySQL REST APIs later.
 * Database credentials and secret keys are NEVER stored in the frontend.
 */

import type {
  DbCategory,
  DbInventoryMovement,
  DbPaymentMethod,
  DbProduct,
  DbProductVariant,
  DbSale,
  DbSaleStatus,
  DbVendor,
  MovementType,
} from './fixtures'

export const API_URL =
  import.meta.env.VITE_API_URL || 'http://localhost/sweetsync-api/api.php'

export type ApiUser = {
  employee_id: number
  name: string
  username: string
  role: 'owner' | 'staff'
  is_active: boolean
}

export type BootstrapPayload = {
  user: ApiUser | null
  categories?: DbCategory[]
  products?: DbProduct[]
  variants?: DbProductVariant[]
  vendors?: DbVendor[]
  movements?: DbInventoryMovement[]
  sales?: DbSale[]
}

export type CatalogSnapshot = {
  categories: DbCategory[]
  products: DbProduct[]
  variants: DbProductVariant[]
}

async function request<T>(
  action: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(
    `${API_URL}?action=${encodeURIComponent(action)}`,
    {
      method: body ? 'POST' : 'GET',
      credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    },
  )
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload.success === false) {
    throw new Error(payload.message || `Request failed (${response.status})`)
  }
  return payload as T
}

async function requestForm<T>(
  action: string,
  formData: FormData,
): Promise<T> {
  const response = await fetch(
    `${API_URL}?action=${encodeURIComponent(action)}`,
    {
      method: 'POST',
      credentials: 'include',
      body: formData,
    },
  )
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || payload.success === false) {
    throw new Error(payload.message || `Upload failed (${response.status})`)
  }
  return payload as T
}

export const api = {
  // Session & Employees
  bootstrap: () => request<BootstrapPayload>('bootstrap'),
  me: () => request<{ user: ApiUser | null }>('me'),
  login: (username: string, password: string) =>
    request<{ user: ApiUser }>('login', { username, password }),
  logout: () => request<{ success: boolean }>('logout', {}),
  users: () => request<{ users: ApiUser[] }>('users'),
  createUser: (input: {
    name: string
    username: string
    password: string
    role: 'owner' | 'staff'
  }) => request<{ user: ApiUser }>('create_user', input),
  changePassword: (input: { current_password: string; new_password: string }) =>
    request<{ message: string }>('change_password', input),
  updateProfile: (input: { name: string }) =>
    request<{ user: ApiUser }>('update_profile', input),

  // Vendors (Suppliers)
  vendors: () => request<{ vendors: DbVendor[] }>('vendors'),
  saveVendor: (input: {
    vendor_id?: number | null
    first_name: string
    last_name: string
    phone?: string | null
    email?: string | null
    address?: string | null
    date_registered?: string
  }) => request<{ vendor: DbVendor }>('vendor_save', input),
  deleteVendor: (vendor_id: number) =>
    request<{ vendor_id: number }>('vendor_delete', { vendor_id }),

  // Products & Variants
  catalog: () => request<CatalogSnapshot>('catalog'),
  saveProduct: (input: {
    product_id?: number | null
    product_code: string
    product_name: string
    category_id: number
    description?: string | null
  }) => request<{ product_id: number } & CatalogSnapshot>('product_save', input),
  uploadProductPhoto: (product_id: number, file: File) => {
    const formData = new FormData()
    formData.append('product_id', String(product_id))
    formData.append('photo', file)
    return requestForm<
      { product_id: number; photo_url: string } & CatalogSnapshot
    >('product_photo_upload', formData)
  },
  deleteProductPhoto: (product_id: number) =>
    request<{ product_id: number; photo_url: null } & CatalogSnapshot>(
      'product_photo_delete',
      { product_id },
    ),
  saveVariant: (input: {
    variant_id?: number | null
    product_id: number
    sku: string
    variant_name: string
    price: number | null
    is_active: boolean
  }) => request<{ variant_id: number } & CatalogSnapshot>('variant_save', input),
  uploadVariantPhoto: (variant_id: number, file: File) => {
    const formData = new FormData()
    formData.append('variant_id', String(variant_id))
    formData.append('photo', file)
    return requestForm<
      { variant_id: number; photo_url: string } & CatalogSnapshot
    >('variant_photo_upload', formData)
  },
  deleteVariantPhoto: (variant_id: number) =>
    request<{ variant_id: number; photo_url: null } & CatalogSnapshot>(
      'variant_photo_delete',
      { variant_id },
    ),
  toggleVariant: (variant_id: number, is_active: boolean) =>
    request<{ variant_id: number } & CatalogSnapshot>('variant_toggle', {
      variant_id,
      is_active,
    }),

  // Inventory Movements
  movements: () => request<{ movements: DbInventoryMovement[] }>('movements'),
  createMovement: (input: {
    variant_id: number
    movement_type: Exclude<MovementType, 'sale'>
    qty_change: number
    remarks?: string | null
  }) =>
    request<
      {
        movement_id: number
        movements: DbInventoryMovement[]
      } & CatalogSnapshot
    >('movement_create', input),

  // Sales & Payments
  sales: () => request<{ sales: DbSale[] }>('sales'),
  createSale: (input: {
    items: Array<{ variant_id: number; qty: number; unit_price?: number }>
    sale_status: Exclude<DbSaleStatus, 'voided'>
    payment_method: DbPaymentMethod
    discount?: number
    reference_no?: string | null
    allow_override?: boolean
  }) =>
    request<
      {
        sale_id: number
        sales: DbSale[]
        movements: DbInventoryMovement[]
      } & CatalogSnapshot
    >('sale_create', input),
  updateSaleStatus: (input: {
    sale_id: number
    sale_status: DbSaleStatus
    payment_method?: DbPaymentMethod
  }) =>
    request<
      {
        sale_id: number
        sales: DbSale[]
        movements: DbInventoryMovement[]
      } & CatalogSnapshot
    >('sale_status', input),
}
