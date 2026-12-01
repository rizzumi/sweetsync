# AGENTS.md

SweetSync is the sales and business management system for Aying's Homemade Pastillas. Milestone 1, the full product surface on sample data, is complete. **Continue from [PLAN.md](PLAN.md)**, which holds the numbered roadmap. Milestone 2 is next.

## Stack

TanStack Start (React 19, TanStack Router file routes), Vite 8, Tailwind CSS 4 with theme variables, shadcn/ui components in `src/components/ui`, lucide-react icons, and sonner toasts. It deploys to Netlify through `@netlify/vite-plugin-tanstack-start`.

## Layout

```
public/brand/sweetsync-logo.png   Round logo (heavily padded PNG; LogoMark scales it 1.5× inside a circle)
public/img/ayings-pastillas.jpg   Product photo used on the sign-in screen
src/lib/fixtures.ts               ALL sample data + domain types (Product, Customer, Sale, ...)
src/lib/store.tsx                 SweetSyncProvider: demo session, products, customers, sales + actions
src/lib/format.ts                 Peso/date formatters, cdnImage() helper for Netlify Image CDN
src/components/sweetsync/         App-specific components: brand, nav config, parts (PageHeader, StatTile,
                                  StatusBadge, ProductSwatch, StockPill), receipt dialog, ComingUp banner
src/routes/index.tsx              Sign-in screen (landing page)
src/routes/_app.tsx               Pathless layout: session guard, sidebar, top bar, mobile nav, owner-only gate
src/routes/_app/*.tsx             dashboard, sale/new (POS), sales, customers, products, inventory,
                                  reports, users, settings
```

## Conventions and decisions

- **Data boundary**: screens only call `useSweetSync()`. When you add persistence (Milestone 3, Netlify Database + Drizzle, schema in `db/schema.ts`), keep the store's public API (`recordSale`, `updateSaleStatus`, `addCustomer`, ...) and swap its internals for server functions and loaders. Don't import fixtures directly into new screens.
- **Auth is a demo**: `signIn` checks `DEMO_ACCOUNTS` and `DEMO_PASSWORD`, and keeps the session in `sessionStorage`. Milestone 2 replaces this with Netlify Identity. The owner-only check in `_app.tsx` is client-side only.
- **SSR safety**: browser state (session, generated sales) loads in `useEffect`. `_app.tsx` shows a loading state until `ready`, so data screens render only on the client.
- **Sample sales** come from a seeded PRNG in `buildSampleSales()`, which covers about 45 days ending today.
- **Theme**: burgundy, cream and gold variables live in `src/styles.css`, with extra tokens `primary-deep`, `primary-soft`, `gold`, `gold-deep`, `success`, `warning`, plus the `.bg-gradient-burgundy` and `.tabular` utilities. Use the token classes, not raw colors. The script font (`font-script`) is reserved for the SweetSync wordmark.
- **Images**: serve them through `cdnImage(path, width)` (Netlify Image CDN), never the full-size originals.
- Nav entries live in `src/components/sweetsync/nav.ts`. `AppPath` must match real route files.
- Currency is PHP, formatted with `en-PH`. Copy is friendly and local, for example "Salamat po!".
- Printing: `.receipt` is the only visible element in print media.
