import { Skeleton } from '@/components/ui/skeleton'

export default function Loading() {
  return (
    <div className="p-4 md:p-8 flex flex-col gap-4">
      <Skeleton className="h-8 w-40 rounded-xl" style={{ background: 'var(--muted)' }} />
      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)]">
        <Skeleton className="h-80 rounded-2xl lg:order-2 lg:h-[36rem]" style={{ background: 'var(--muted)' }} />
        <Skeleton className="h-80 rounded-2xl lg:order-1" style={{ background: 'var(--muted)' }} />
      </div>
    </div>
  )
}
