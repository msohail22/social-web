import { getInitials } from '../lib/format'

export function Avatar({ name, className = 'size-11 text-sm' }: { name: string; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full bg-slate-950 font-semibold text-white ${className}`}
    >
      {getInitials(name)}
    </div>
  )
}
