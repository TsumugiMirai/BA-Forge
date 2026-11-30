// The site's own confirm / prompt / message boxes (instead of the browser's
// window.confirm/prompt/alert): openDialog() queues one and resolves with the
// button pressed; <DialogHost /> (in App) shows the first in the queue.

import type { ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'

interface Choice {
  key: string
  label: string
  kind?: 'primary' | 'danger'
}

export interface DialogSpec {
  title: string
  body?: ReactNode
  /** buttons, left to right; the last one is what Enter presses */
  choices: Choice[]
  /** a text field (a prompt) */
  input?: { value?: string; placeholder?: string; type?: 'text' | 'password' }
  /** a checkbox under the text */
  check?: { label: string; value: boolean }
}

export interface DialogResult {
  /** the button pressed; null = closed (Esc, outside click) */
  key: string | null
  text: string
  checked: boolean
}

interface Pending extends DialogSpec {
  id: number
  resolve(result: DialogResult): void
}

const useDialogs = create<{ queue: Pending[] }>(() => ({ queue: [] }))
let nextId = 1

export function openDialog(spec: DialogSpec): Promise<DialogResult> {
  return new Promise((resolve) => {
    const id = nextId++
    useDialogs.setState((s) => ({ queue: [...s.queue, { ...spec, id, resolve }] }))
  })
}

/** true when the confirm button was pressed */
export async function confirmDialog(o: {
  title: string
  body?: ReactNode
  confirm: string
  cancel: string
  danger?: boolean
}): Promise<boolean> {
  const r = await openDialog({
    title: o.title,
    body: o.body,
    choices: [
      { key: 'cancel', label: o.cancel },
      { key: 'ok', label: o.confirm, kind: o.danger ? 'danger' : 'primary' },
    ],
  })
  return r.key === 'ok'
}

/** the text entered, or null when cancelled */
export async function promptDialog(o: {
  title: string
  body?: ReactNode
  value?: string
  placeholder?: string
  type?: 'text' | 'password'
  confirm: string
  cancel: string
}): Promise<string | null> {
  const r = await openDialog({
    title: o.title,
    body: o.body,
    input: { value: o.value, placeholder: o.placeholder, type: o.type },
    choices: [
      { key: 'cancel', label: o.cancel },
      { key: 'ok', label: o.confirm, kind: 'primary' },
    ],
  })
  return r.key === 'ok' ? r.text : null
}

export async function alertDialog(o: { title: string; body?: ReactNode; ok: string }): Promise<void> {
  await openDialog({ title: o.title, body: o.body, choices: [{ key: 'ok', label: o.ok, kind: 'primary' }] })
}

export function DialogHost() {
  const current = useDialogs((s) => s.queue[0])
  if (!current) return null
  return <DialogBox key={current.id} dialog={current} />
}

function DialogBox({ dialog }: { dialog: Pending }) {
  const [text, setText] = useState(dialog.input?.value ?? '')
  const [checked, setChecked] = useState(dialog.check?.value ?? false)
  const inputRef = useRef<HTMLInputElement>(null)
  const defaultRef = useRef<HTMLButtonElement>(null)

  const finish = (key: string | null) => {
    useDialogs.setState((s) => ({ queue: s.queue.filter((d) => d.id !== dialog.id) }))
    dialog.resolve({ key, text, checked })
  }

  useEffect(() => {
    if (inputRef.current) inputRef.current.focus()
    else defaultRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        finish(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const last = dialog.choices[dialog.choices.length - 1]
  return (
    <div className="crop-overlay dialog-overlay" onMouseDown={(e) => e.target === e.currentTarget && finish(null)}>
      <div className="confirm-dialog" role="dialog" aria-modal="true" aria-label={dialog.title}>
        <h3>{dialog.title}</h3>
        {dialog.body != null && <div className="confirm-body">{dialog.body}</div>}
        {dialog.input && (
          <input
            ref={inputRef}
            className="cloud-input confirm-input"
            type={dialog.input.type ?? 'text'}
            value={text}
            placeholder={dialog.input.placeholder}
            autoComplete="off"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && last) {
                e.preventDefault()
                finish(last.key)
              }
            }}
          />
        )}
        {dialog.check && (
          <label className="confirm-check">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            <span>{dialog.check.label}</span>
          </label>
        )}
        <div className="confirm-actions">
          {dialog.choices.map((c) => (
            <button
              key={c.key}
              ref={c === last ? defaultRef : undefined}
              className={c.kind ?? ''}
              onClick={() => finish(c.key)}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
