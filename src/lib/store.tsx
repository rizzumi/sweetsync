import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  ApiError,
  api,
  type ApiUser,
  type BranchFilter,
  type XenditSessionCreateInput,
  type XenditSessionCreateResponse,
  type XenditSessionVerifyResponse,
} from './api'
import {
  DB_CATEGORIES,
  DB_PRODUCTS,
  DB_VARIANTS_BASE,
  DEFAULT_SETTINGS,
  type BusinessSettings,
  type DbBranch,
  type DbCategory,
  type DbInventoryMovement,
  type DbPaymentMethod,
  type DbProduct,
  type DbProductVariant,
  type DbSale,
  type DbSaleStatus,
  type DbVendor,
  type MovementType,
} from './fixtures'

export type SessionUser = {
  employeeId: number
  username: string
  name: string
  role: 'owner' | 'staff'
  branchId: number | null
  branchCode: string | null
  branchName: string | null
}

export type NewSaleInput = {
  items: Array<{
    variant_id: number
    qty: number
    unit_price: number
  }>
  payment_method: DbPaymentMethod
  sale_status: Exclude<DbSaleStatus, 'voided'>
  discount?: number
  cash_received?: number
  reference_no?: string
  allow_override?: boolean
  client_request_id?: string
  branch_id?: number
}

type StoreValue = {
  ready: boolean
  backendConnected: boolean
  xenditEnabled: boolean
  xenditKeyConfigured: boolean
  xenditTableReady: boolean
  branchEnabled: boolean
  branchUnassigned: boolean
  branchSwitching: boolean
  branches: DbBranch[]
  activeBranchId: BranchFilter
  activeBranch: DbBranch | null
  setActiveBranchId: (next: BranchFilter) => Promise<void>
  saveBranch: (input: {
    branch_id: number
    branch_name: string
    address?: string | null
    phone?: string | null
  }) => Promise<DbBranch>

  user: SessionUser | null
  signIn: (username: string, password: string) => Promise<SessionUser>
  signOut: () => Promise<void>
  refreshData: (branchOverride?: BranchFilter) => Promise<void>
  updateCurrentUser: (user: SessionUser) => void

  categories: DbCategory[]
  products: DbProduct[]
  variants: DbProductVariant[]
  vendors: DbVendor[]
  movements: DbInventoryMovement[]
  sales: DbSale[]

  settings: BusinessSettings
  updateSettings: (next: Partial<BusinessSettings>) => void
  resetSettings: () => void

  variantThresholds: Record<number, number>
  getVariantThreshold: (variantId: number) => number
  setVariantThreshold: (variantId: number, threshold: number) => void

  productPhotos: Record<number, string>
  setProductPhoto: (productId: number, dataUrl: string | null) => void

  // Actions
  saveVendor: (input: {
    vendor_id?: number | null
    first_name: string
    last_name: string
    phone?: string | null
    email?: string | null
    address?: string | null
    date_registered?: string
    expected_version?: string
  }) => Promise<DbVendor>
  deleteVendor: (vendor_id: number) => Promise<void>

  saveProduct: (input: {
    product_id?: number | null
    product_code: string
    product_name: string
    category_id: number
    description?: string | null
    expected_version?: string
  }) => Promise<number>
  uploadProductPhoto: (product_id: number, file: File) => Promise<string>
  deleteProductPhoto: (product_id: number) => Promise<void>
  saveVariant: (input: {
    variant_id?: number | null
    product_id: number
    sku: string
    variant_name: string
    price: number | null
    is_active: boolean
    expected_version?: string
  }) => Promise<number>
  uploadVariantPhoto: (variant_id: number, file: File) => Promise<string>
  deleteVariantPhoto: (variant_id: number) => Promise<void>
  toggleVariant: (variant_id: number, is_active: boolean) => Promise<void>

  createMovement: (input: {
    variant_id: number
    branch_id?: number
    movement_type: Exclude<MovementType, 'sale'>
    qty_change: number
    remarks?: string | null
  }) => Promise<void>

  recordSale: (input: NewSaleInput) => Promise<DbSale>
  updateSaleStatus: (
    sale_id: number,
    sale_status: DbSaleStatus,
    payment_method?: DbPaymentMethod,
  ) => Promise<void>
  startXenditCheckout: (
    input: XenditSessionCreateInput,
  ) => Promise<XenditSessionCreateResponse>
  verifyXenditCheckout: (input: {
    sale_id?: number
    reference_id?: string
  }) => Promise<XenditSessionVerifyResponse>
}

const SETTINGS_STORAGE_KEY = 'sweetsync.settings.v1'
const THRESHOLDS_STORAGE_KEY = 'sweetsync.thresholds.v1'
const PHOTOS_STORAGE_KEY = 'sweetsync.product_photos.v1'
const ACTIVE_BRANCH_STORAGE_KEY = 'sweetsync.active_branch.v1'

const StoreContext = createContext<StoreValue | null>(null)

function readStoredBranchFilter(): BranchFilter {
  if (typeof window === 'undefined') return 'all'
  try {
    const raw = window.localStorage.getItem(ACTIVE_BRANCH_STORAGE_KEY)
    if (!raw || raw === 'all') return 'all'
    const parsed = Number(raw)
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 'all'
  } catch {
    return 'all'
  }
}

function writeStoredBranchFilter(value: BranchFilter): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(ACTIVE_BRANCH_STORAGE_KEY, String(value))
  } catch {
    // ignore
  }
}

function toSessionUser(user: ApiUser): SessionUser {
  return {
    employeeId: user.employee_id,
    username: user.username,
    name: user.name,
    role: user.role,
    branchId: user.branch_id ?? null,
    branchCode: user.branch_code ?? null,
    branchName: user.branch_name ?? null,
  }
}

/** Recomputes variant stock_qty and movement_count strictly from inventory_movement rows. */
function computeVariantsWithStock(
  baseVariants: Omit<DbProductVariant, 'stock_qty' | 'movement_count'>[],
  products: DbProduct[],
  categories: DbCategory[],
  movements: DbInventoryMovement[],
): DbProductVariant[] {
  const stockByVar = new Map<number, { qty: number; count: number }>()
  for (const m of movements) {
    const entry = stockByVar.get(m.variant_id) ?? { qty: 0, count: 0 }
    entry.qty += m.qty_change
    entry.count += 1
    stockByVar.set(m.variant_id, entry)
  }
  return baseVariants.map((v) => {
    const prod = products.find((p) => p.product_id === v.product_id)
    const cat = categories.find(
      (c) => c.category_id === (prod?.category_id ?? v.category_id),
    )
    const st = stockByVar.get(v.variant_id) ?? { qty: 0, count: 0 }
    return {
      ...v,
      product_code: prod?.product_code ?? v.product_code,
      product_name: prod?.product_name ?? v.product_name,
      category_id: prod?.category_id ?? v.category_id,
      category_name: cat?.category_name ?? v.category_name,
      stock_qty: st.qty,
      movement_count: st.count,
    }
  })
}

function readStoredJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function SweetSyncProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false)
  const [backendConnected, setBackendConnected] = useState(false)
  const [xenditEnabled, setXenditEnabled] = useState(false)
  const [xenditKeyConfigured, setXenditKeyConfigured] = useState(false)
  const [xenditTableReady, setXenditTableReady] = useState(false)
  const [branchEnabled, setBranchEnabled] = useState(false)
  const [branchUnassigned, setBranchUnassigned] = useState(false)
  const [branchSwitching, setBranchSwitching] = useState(false)
  const [branches, setBranches] = useState<DbBranch[]>([])
  const [activeBranchId, setActiveBranchIdState] = useState<BranchFilter>(() =>
    readStoredBranchFilter(),
  )
  const [user, setUser] = useState<SessionUser | null>(null)
  const bootstrapSeqRef = useRef(0)

  const [categories, setCategories] = useState<DbCategory[]>(DB_CATEGORIES)
  const [products, setProducts] = useState<DbProduct[]>(DB_PRODUCTS)
  const [movements, setMovements] = useState<DbInventoryMovement[]>([])
  const [variants, setVariants] = useState<DbProductVariant[]>(() =>
    computeVariantsWithStock(DB_VARIANTS_BASE, DB_PRODUCTS, DB_CATEGORIES, []),
  )
  const [vendors, setVendors] = useState<DbVendor[]>([])
  const [sales, setSales] = useState<DbSale[]>([])

  const [settings, setSettings] = useState<BusinessSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...readStoredJson<Partial<BusinessSettings>>(SETTINGS_STORAGE_KEY, {}),
  }))
  const [variantThresholds, setVariantThresholds] = useState<
    Record<number, number>
  >(() => readStoredJson<Record<number, number>>(THRESHOLDS_STORAGE_KEY, {}))
  const [productPhotos, setProductPhotos] = useState<Record<number, string>>(
    () => readStoredJson<Record<number, string>>(PHOTOS_STORAGE_KEY, {}),
  )

  const applyBootstrap = useCallback(
    (payload: Awaited<ReturnType<typeof api.bootstrap>>) => {
      const hasBranches = Boolean(payload.branch_enabled)
      setBranchEnabled(hasBranches)
      setBranchUnassigned(Boolean(payload.branch_unassigned))
      if (payload.branches) setBranches(payload.branches)

      if (payload.user) {
        if (!hasBranches) {
          setActiveBranchIdState('all')
        } else if (payload.user.role !== 'owner') {
          setActiveBranchIdState(payload.user.branch_id ?? 'all')
        } else {
          const validBranchIds = new Set(
            (payload.branches ?? []).map((b) => b.branch_id),
          )
          const rawActive = payload.active_branch_id
          if (
            typeof rawActive === 'number' &&
            validBranchIds.has(rawActive)
          ) {
            setActiveBranchIdState(rawActive)
            writeStoredBranchFilter(rawActive)
          } else {
            setActiveBranchIdState('all')
            if (rawActive !== 'all') {
              writeStoredBranchFilter('all')
            }
          }
        }
      }

      if (payload.categories) setCategories(payload.categories)
      if (payload.products) {
        setProducts(payload.products)
        const dbPhotos: Record<number, string> = {}
        for (const p of payload.products) {
          if (p.photo_url) dbPhotos[p.product_id] = p.photo_url
        }
        setProductPhotos(dbPhotos)
      }
      if (payload.variants) setVariants(payload.variants)
      if (payload.vendors) setVendors(payload.vendors)
      if (payload.movements) setMovements(payload.movements)
      if (payload.sales) setSales(payload.sales)
      if (typeof payload.xendit_enabled === 'boolean') {
        setXenditEnabled(payload.xendit_enabled)
      }
      if (typeof payload.xendit_key_configured === 'boolean') {
        setXenditKeyConfigured(payload.xendit_key_configured)
      }
      if (typeof payload.xendit_table_ready === 'boolean') {
        setXenditTableReady(payload.xendit_table_ready)
      }
    },
    [],
  )

  const effectiveViewBranch = useMemo<BranchFilter | undefined>(() => {
    if (!branchEnabled || !user) return undefined
    if (user.role === 'owner') return activeBranchId
    return user.branchId ?? undefined
  }, [branchEnabled, user, activeBranchId])

  const activeBranch = useMemo<DbBranch | null>(() => {
    if (!branchEnabled || typeof activeBranchId !== 'number') return null
    return branches.find((b) => b.branch_id === activeBranchId) ?? null
  }, [branchEnabled, branches, activeBranchId])

  const refreshData = useCallback(
    async (branchOverride?: BranchFilter) => {
      const seq = ++bootstrapSeqRef.current
      const targetBranch =
        branchOverride ??
        (user?.role === 'owner'
          ? activeBranchId
          : (user?.branchId ?? readStoredBranchFilter()))
      const payload = await api.bootstrap(targetBranch)
      if (seq !== bootstrapSeqRef.current) return
      setBackendConnected(true)
      setUser(payload.user ? toSessionUser(payload.user) : null)
      applyBootstrap(payload)
    },
    [applyBootstrap, user, activeBranchId],
  )

  const setActiveBranchId = useCallback(
    async (next: BranchFilter) => {
      if (user?.role !== 'owner' || !branchEnabled) return
      const seq = ++bootstrapSeqRef.current
      setBranchSwitching(true)
      writeStoredBranchFilter(next)
      setActiveBranchIdState(next)
      try {
        const payload = await api.bootstrap(next)
        if (seq !== bootstrapSeqRef.current) return
        setBackendConnected(true)
        setUser(payload.user ? toSessionUser(payload.user) : null)
        applyBootstrap(payload)
      } finally {
        if (seq === bootstrapSeqRef.current) {
          setBranchSwitching(false)
        }
      }
    },
    [applyBootstrap, branchEnabled, user?.role],
  )

  const saveBranch = useCallback(
    async (input: {
      branch_id: number
      branch_name: string
      address?: string | null
      phone?: string | null
    }) => {
      const res = await api.saveBranch(input)
      setBranches(res.branches)
      void refreshData().catch(() => undefined)
      return res.branch
    },
    [refreshData],
  )

  useEffect(() => {
    const seq = ++bootstrapSeqRef.current
    const initialBranch = readStoredBranchFilter()
    api
      .bootstrap(initialBranch)
      .then((payload) => {
        if (seq !== bootstrapSeqRef.current) return
        setBackendConnected(true)
        setUser(payload.user ? toSessionUser(payload.user) : null)
        applyBootstrap(payload)
      })
      .catch(() => {
        if (seq !== bootstrapSeqRef.current) return
        setBackendConnected(false)
        setUser(null)
      })
      .finally(() => {
        if (seq === bootstrapSeqRef.current) {
          setReady(true)
        }
      })
  }, [applyBootstrap])

  const signIn = useCallback(
    async (username: string, password: string) => {
      if (!username.trim() || !password) {
        throw new Error('Enter your username and password.')
      }
      const seq = ++bootstrapSeqRef.current
      const result = await api.login(username, password)
      const next = toSessionUser(result.user)
      setUser(next)
      setBackendConnected(true)
      try {
        const preferred =
          next.role === 'owner'
            ? readStoredBranchFilter()
            : (next.branchId ?? undefined)
        const snap = await api.bootstrap(preferred)
        if (seq === bootstrapSeqRef.current) {
          applyBootstrap(snap)
        }
      } catch {
        // Keep session user even if bootstrap partially fails
      }
      return next
    },
    [applyBootstrap],
  )

  const signOut = useCallback(async () => {
    bootstrapSeqRef.current += 1
    try {
      await api.logout()
    } finally {
      setUser(null)
      setBranchUnassigned(false)
      setBranches([])
      setMovements([])
      setSales([])
      setVendors([])
    }
  }, [])

  const updateCurrentUser = useCallback((next: SessionUser) => {
    setUser(next)
  }, [])

  const updateSettings = useCallback((patch: Partial<BusinessSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // ignore
      }
      return next
    })
  }, [])

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS)
    try {
      localStorage.removeItem(SETTINGS_STORAGE_KEY)
    } catch {
      // ignore
    }
  }, [])

  const getVariantThreshold = useCallback(
    (variantId: number) =>
      variantThresholds[variantId] ?? settings.defaultLowStockThreshold,
    [variantThresholds, settings.defaultLowStockThreshold],
  )

  const setVariantThreshold = useCallback(
    (variantId: number, threshold: number) => {
      const clean = Math.max(0, Math.round(threshold))
      setVariantThresholds((prev) => {
        const next = { ...prev, [variantId]: clean }
        try {
          localStorage.setItem(THRESHOLDS_STORAGE_KEY, JSON.stringify(next))
        } catch {
          // ignore
        }
        return next
      })
    },
    [],
  )

  const setProductPhoto = useCallback(
    (productId: number, dataUrl: string | null) => {
      setProductPhotos((prev) => {
        const next = { ...prev }
        if (!dataUrl) delete next[productId]
        else next[productId] = dataUrl
        try {
          localStorage.setItem(PHOTOS_STORAGE_KEY, JSON.stringify(next))
        } catch {
          // ignore
        }
        return next
      })
    },
    [],
  )

  const saveVendor = useCallback(
    async (input: {
      vendor_id?: number | null
      first_name: string
      last_name: string
      phone?: string | null
      email?: string | null
      address?: string | null
      date_registered?: string
      expected_version?: string
    }) => {
      try {
        const res = await api.saveVendor(input)
        setVendors((prev) => {
          const exists = prev.some((v) => v.vendor_id === res.vendor.vendor_id)
          const next = exists
            ? prev.map((v) =>
                v.vendor_id === res.vendor.vendor_id ? res.vendor : v,
              )
            : [res.vendor, ...prev]
          return next.sort((a, b) =>
            `${a.last_name} ${a.first_name}`.localeCompare(
              `${b.last_name} ${b.first_name}`,
            ),
          )
        })
        return res.vendor
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          void refreshData().catch(() => undefined)
        }
        throw err
      }
    },
    [refreshData],
  )

  const deleteVendor = useCallback(async (vendor_id: number) => {
    await api.deleteVendor(vendor_id)
    setVendors((prev) => prev.filter((v) => v.vendor_id !== vendor_id))
  }, [])

  const saveProduct = useCallback(
    async (input: {
      product_id?: number | null
      product_code: string
      product_name: string
      category_id: number
      description?: string | null
      expected_version?: string
    }) => {
      try {
        const res = await api.saveProduct(input, effectiveViewBranch)
        setCategories(res.categories)
        setProducts(res.products)
        setVariants(res.variants)
        const dbPhotos: Record<number, string> = {}
        for (const p of res.products) {
          if (p.photo_url) dbPhotos[p.product_id] = p.photo_url
        }
        setProductPhotos(dbPhotos)
        return res.product_id
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          void refreshData().catch(() => undefined)
        }
        throw err
      }
    },
    [effectiveViewBranch, refreshData],
  )

  const uploadProductPhoto = useCallback(
    async (product_id: number, file: File) => {
      const res = await api.uploadProductPhoto(
        product_id,
        file,
        effectiveViewBranch,
      )
      setCategories(res.categories)
      setProducts(res.products)
      setVariants(res.variants)
      const dbPhotos: Record<number, string> = {}
      for (const p of res.products) {
        if (p.photo_url) dbPhotos[p.product_id] = p.photo_url
      }
      setProductPhotos(dbPhotos)
      return res.photo_url
    },
    [effectiveViewBranch],
  )

  const deleteProductPhoto = useCallback(
    async (product_id: number) => {
      const res = await api.deleteProductPhoto(product_id, effectiveViewBranch)
      setCategories(res.categories)
      setProducts(res.products)
      setVariants(res.variants)
      const dbPhotos: Record<number, string> = {}
      for (const p of res.products) {
        if (p.photo_url) dbPhotos[p.product_id] = p.photo_url
      }
      setProductPhotos(dbPhotos)
    },
    [effectiveViewBranch],
  )

  const saveVariant = useCallback(
    async (input: {
      variant_id?: number | null
      product_id: number
      sku: string
      variant_name: string
      price: number | null
      is_active: boolean
      expected_version?: string
    }) => {
      try {
        const res = await api.saveVariant(input, effectiveViewBranch)
        setCategories(res.categories)
        setProducts(res.products)
        setVariants(res.variants)
        return res.variant_id
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          void refreshData().catch(() => undefined)
        }
        throw err
      }
    },
    [effectiveViewBranch, refreshData],
  )

  const uploadVariantPhoto = useCallback(
    async (variant_id: number, file: File) => {
      const res = await api.uploadVariantPhoto(
        variant_id,
        file,
        effectiveViewBranch,
      )
      setCategories(res.categories)
      setProducts(res.products)
      setVariants(res.variants)
      return res.photo_url
    },
    [effectiveViewBranch],
  )

  const deleteVariantPhoto = useCallback(
    async (variant_id: number) => {
      const res = await api.deleteVariantPhoto(variant_id, effectiveViewBranch)
      setCategories(res.categories)
      setProducts(res.products)
      setVariants(res.variants)
    },
    [effectiveViewBranch],
  )

  const toggleVariant = useCallback(
    async (variant_id: number, is_active: boolean) => {
      const res = await api.toggleVariant(
        variant_id,
        is_active,
        effectiveViewBranch,
      )
      setCategories(res.categories)
      setProducts(res.products)
      setVariants(res.variants)
    },
    [effectiveViewBranch],
  )

  const createMovement = useCallback(
    async (input: {
      variant_id: number
      branch_id?: number
      movement_type: Exclude<MovementType, 'sale'>
      qty_change: number
      remarks?: string | null
    }) => {
      const res = await api.createMovement({
        ...input,
        view_branch_id: effectiveViewBranch,
      })
      setCategories(res.categories)
      setProducts(res.products)
      setVariants(res.variants)
      setMovements(res.movements)
    },
    [effectiveViewBranch],
  )

  const recordSale = useCallback(
    async (input: NewSaleInput) => {
      const res = await api.createSale({
        items: input.items,
        sale_status: input.sale_status,
        payment_method: input.payment_method,
        discount: input.discount ?? 0,
        reference_no: input.reference_no ?? null,
        allow_override: input.allow_override ?? false,
        client_request_id: input.client_request_id,
        branch_id: input.branch_id,
        view_branch_id: effectiveViewBranch,
      })
      setCategories(res.categories)
      setProducts(res.products)
      setVariants(res.variants)
      setMovements(res.movements)
      setSales(res.sales)
      const created = res.sales.find((s) => s.sale_id === res.sale_id)
      if (!created) throw new Error('Sale recorded, but receipt was not returned.')
      return {
        ...created,
        cash_received: input.cash_received,
      }
    },
    [effectiveViewBranch],
  )

  const updateSaleStatus = useCallback(
    async (
      sale_id: number,
      sale_status: DbSaleStatus,
      payment_method?: DbPaymentMethod,
    ) => {
      const res = await api.updateSaleStatus({
        sale_id,
        sale_status,
        payment_method,
        view_branch_id: effectiveViewBranch,
      })
      setCategories(res.categories)
      setProducts(res.products)
      setVariants(res.variants)
      setMovements(res.movements)
      setSales(res.sales)
    },
    [effectiveViewBranch],
  )

  const startXenditCheckout = useCallback(
    async (input: XenditSessionCreateInput) => {
      const res = await api.createXenditSession({
        ...input,
        view_branch_id: input.view_branch_id ?? effectiveViewBranch,
      })
      setCategories(res.categories)
      setProducts(res.products)
      setVariants(res.variants)
      setMovements(res.movements)
      setSales(res.sales)
      return res
    },
    [effectiveViewBranch],
  )

  const verifyXenditCheckout = useCallback(
    async (input: { sale_id?: number; reference_id?: string }) => {
      const res = await api.verifyXenditSession({
        ...input,
        view_branch_id: effectiveViewBranch,
      })
      setCategories(res.categories)
      setProducts(res.products)
      setVariants(res.variants)
      setMovements(res.movements)
      setSales(res.sales)
      return res
    },
    [effectiveViewBranch],
  )

  const value = useMemo<StoreValue>(
    () => ({
      ready,
      backendConnected,
      xenditEnabled,
      xenditKeyConfigured,
      xenditTableReady,
      branchEnabled,
      branchUnassigned,
      branchSwitching,
      branches,
      activeBranchId,
      activeBranch,
      setActiveBranchId,
      saveBranch,
      user,
      signIn,
      signOut,
      refreshData,
      updateCurrentUser,
      categories,
      products,
      variants,
      vendors,
      movements,
      sales,
      settings,
      updateSettings,
      resetSettings,
      variantThresholds,
      getVariantThreshold,
      setVariantThreshold,
      productPhotos,
      setProductPhoto,
      saveVendor,
      deleteVendor,
      saveProduct,
      uploadProductPhoto,
      deleteProductPhoto,
      saveVariant,
      uploadVariantPhoto,
      deleteVariantPhoto,
      toggleVariant,
      createMovement,
      recordSale,
      updateSaleStatus,
      startXenditCheckout,
      verifyXenditCheckout,
    }),
    [
      ready,
      backendConnected,
      xenditEnabled,
      xenditKeyConfigured,
      xenditTableReady,
      branchEnabled,
      branchUnassigned,
      branchSwitching,
      branches,
      activeBranchId,
      activeBranch,
      setActiveBranchId,
      saveBranch,
      user,
      signIn,
      signOut,
      refreshData,
      updateCurrentUser,
      categories,
      products,
      variants,
      vendors,
      movements,
      sales,
      settings,
      updateSettings,
      resetSettings,
      variantThresholds,
      getVariantThreshold,
      setVariantThreshold,
      productPhotos,
      setProductPhoto,
      saveVendor,
      deleteVendor,
      saveProduct,
      uploadProductPhoto,
      deleteProductPhoto,
      saveVariant,
      uploadVariantPhoto,
      deleteVariantPhoto,
      toggleVariant,
      createMovement,
      recordSale,
      updateSaleStatus,
      startXenditCheckout,
      verifyXenditCheckout,
    ],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useSweetSync() {
  const value = useContext(StoreContext)
  if (!value) {
    throw new Error('useSweetSync must be used inside <SweetSyncProvider>.')
  }
  return value
}
