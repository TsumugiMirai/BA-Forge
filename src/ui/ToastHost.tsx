import { create } from 'zustand'

export type ToastKind = 'ok' | 'error' | 'info'

interface ToastItem {
  id: number
  text: string
  kind: ToastKind
}

const MAX_TOASTS = 4
const timers = new Map<number, ReturnType<typeof setTimeout>>()
let nextId = 1

const useToasts = create<{ items: ToastItem[] }>(() => ({ items: [] }))

function dismissToast(id: number) {
  const timer = timers.get(id)
  if (timer) {
    clearTimeout(timer)
    timers.delete(id)
  }
  useToasts.setState((s) => ({ items: s.items.filter((x) => x.id !== id) }))
}

/** Show a brief floating notification at the bottom-right corner. */
export function showToast(text: string, kind: ToastKind = 'ok') {
  const clean = text.trim()
  if (!clean) return
  const id = nextId++
  useToasts.setState((s) => {
    const kept = s.items.filter((x) => x.text !== clean).slice(-(MAX_TOASTS - 1))
    return { items: [...kept, { id, text: clean, kind }] }
  })
  const duration = kind === 'error' ? 4500 : 2800
  timers.set(
    id,
    setTimeout(() => dismissToast(id), duration),
  )
}

export function ToastHost() {
  const items = useToasts((s) => s.items)
  if (items.length === 0) return null
  return (
    <div className="toast-host" aria-live="polite" aria-atomic="false">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role={item.kind === 'error' ? 'alert' : 'status'}
          className={`toast-item ${item.kind}`}
          onClick={() => dismissToast(item.id)}
        >
          <span className="toast-dot" aria-hidden="true" />
          <span className="toast-text">{item.text}</span>
        </button>
      ))}
    </div>
  )
}
