import { Sparkles } from 'lucide-react'

/** Informational banner component (all Milestone 2/3/4 placeholders have been replaced with working modules). */
export function ComingUp({
  milestone,
  items,
}: {
  milestone: string
  items: string[]
}) {
  return (
    <div className="rounded-xl border border-dashed border-gold/60 bg-accent/40 p-4">
      <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.14em] text-gold-deep">
        <Sparkles className="h-4 w-4" /> {milestone}
      </p>
      <ul className="mt-2 grid gap-x-6 gap-y-1 text-[13.5px] text-foreground/80 sm:grid-cols-2">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <span
              aria-hidden
              className="mt-[8px] h-1.5 w-1.5 shrink-0 rounded-full bg-gold-deep"
            />
            {item}
          </li>
        ))}
      </ul>
    </div>
  )
}
