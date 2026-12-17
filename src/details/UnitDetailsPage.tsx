import { useEffect, useMemo, useRef } from 'react'
import type { View } from '../state/store'
import { useAppStore } from '../state/store'
import type { VariantSelection } from '../data/resolve'
import { gameModSlots } from '../data/gameMods'
import { ammoIconUrl, flagUrl, weaponIconUrl } from '../assets'
import { ModificationsPanel } from '../ui/ModificationsPanel'
import type { UiStringKey } from '../ui/i18n'
import { t } from '../ui/i18n'
import { useArmory } from '../armory/ArmoryPage'
import type { AmmoDetails, DetailBlock, DetailItem, WeaponDetails } from './detailsModel'
import { buildUnitDetails } from './detailsModel'
import { dt } from './text'
import './details.css'

const BACK_LABEL: Partial<Record<View, UiStringKey>> = {
  units: 'navUnits',
  library: 'navLibrary',
  specs: 'navSpecs',
  decks: 'navDecks',
  tier: 'tierTitle',
}

/** A game unit's numbers (#unit=…): what its card shows and what it doesn't,
 *  for the options chosen on the right. */
export function UnitDetailsPage() {
  const db = useAppStore((s) => s.db)!
  const lang = useAppStore((s) => s.lang)
  const ref = useAppStore((s) => s.details)
  const returnTo = useAppStore((s) => s.detailsReturn)
  const setView = useAppStore((s) => s.setView)
  const setDetails = useAppStore((s) => s.setDetails)

  const unitId = ref?.unitId ?? -1
  const selection = useMemo(() => {
    const sel: VariantSelection = {}
    for (const id of ref?.options ?? []) {
      const opt = db.options.get(id)
      if (opt) sel[opt.ModificationId] = id
    }
    return sel
  }, [db, ref])
  const details = useMemo(() => buildUnitDetails(db, unitId, selection, lang), [db, unitId, selection, lang])
  const slots = useMemo(() => (details ? gameModSlots(db, unitId, selection) : []), [db, unitId, selection, details])

  // another unit (through the address) starts at the top of the page
  const pageRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    pageRef.current?.parentElement?.scrollTo(0, 0)
  }, [unitId])

  const back = () => {
    // the arsenal shows the options last looked at here
    if (returnTo === 'units' && details) useArmory.getState().set({ unitId, selection })
    setView(returnTo)
  }
  const backKey = BACK_LABEL[returnTo]
  const flag = details ? flagUrl(details.flag) : null

  return (
    <div className="details-page" ref={pageRef}>
      <div className="toolbar details-bar">
        <button className="toolbar-back" onClick={back}>
          {backKey ? `← ${t(lang, backKey)}` : t(lang, 'back')}
        </button>
        {details && (
          <h1 className="details-name">
            {flag && <img className="details-flag" src={flag} alt="" />}
            <span>{details.name}</span>
            <span className="details-cost">{details.cost}</span>
          </h1>
        )}
      </div>
      {details ? (
        <div className="details-body">
          <div className="details-main">
            <div className="details-blocks">
              {details.blocks.map((b) => (
                <Block key={b.title} block={b} />
              ))}
            </div>
            <h2 className="details-heading">{dt(lang, 'weapons')}</h2>
            {details.weapons.length ? (
              <div className="details-weapons">
                {details.weapons.map((w, i) => (
                  <Weapon key={i} weapon={w} />
                ))}
              </div>
            ) : (
              <div className="details-empty">{db.cardLocOr('ui_infocard_no_weapons', 'Unit has no weapons')}</div>
            )}
          </div>
          {slots.length > 0 && (
            <aside className="details-side">
              <ModificationsPanel
                slots={slots}
                onSelect={(slot, option) => {
                  const next = { ...selection, [Number(slot)]: Number(option) }
                  setDetails({ unitId, options: Object.values(next) })
                }}
              />
            </aside>
          )}
        </div>
      ) : (
        <div className="details-empty">{dt(lang, 'notFound')}</div>
      )}
    </div>
  )
}

function Block({ block }: { block: DetailBlock }) {
  return (
    <section className="details-block">
      <h3>{block.title}</h3>
      <Items items={block.items} />
      <Tags tags={block.tags} />
    </section>
  )
}

function Weapon({ weapon }: { weapon: WeaponDetails }) {
  const icon = weaponIconUrl(weapon.icon)
  return (
    <section className="details-weapon">
      <header className="details-weapon-head">
        {icon && <img className="details-weapon-icon" src={icon} alt="" />}
        <div className="details-weapon-title">
          <div className="details-weapon-name">
            {weapon.name}
            {weapon.count && <span className="details-count">{weapon.count}</span>}
          </div>
          <div className="details-weapon-type">{weapon.type}</div>
        </div>
      </header>
      <Tags tags={weapon.tags} />
      <Items items={weapon.items} />
      {weapon.ammo.map((a, i) => (
        <Ammo key={i} ammo={a} />
      ))}
    </section>
  )
}

function Ammo({ ammo }: { ammo: AmmoDetails }) {
  const icon = ammoIconUrl(ammo.icon)
  return (
    <div className="details-ammo">
      <header className="details-ammo-head">
        {icon && <img className="details-ammo-icon" src={icon} alt="" />}
        <span className="details-ammo-name">{ammo.name}</span>
        <span className="details-count">{ammo.count}</span>
      </header>
      <Tags tags={ammo.tags} />
      <Items items={ammo.items} />
    </div>
  )
}

function Items({ items }: { items: DetailItem[] }) {
  if (!items.length) return null
  return (
    <div className="dl">
      {items.map((it, i) =>
        it.kind === 'line' ? (
          <div key={i} className="dl-row">
            <span className="dl-label">{it.label}</span>
            <span className="dl-value">{it.value}</span>
          </div>
        ) : it.kind === 'sub' ? (
          <div key={i} className="dl-sub">
            {it.text}
          </div>
        ) : (
          <table key={i} className="dl-grid">
            <thead>
              <tr>
                {it.head.map((h, j) => (j === 0 ? <th key={j} className="dl-label">{h}</th> : <th key={j}>{h}</th>))}
              </tr>
            </thead>
            <tbody>
              {it.rows.map((r, j) => (
                <tr key={j}>
                  <th className="dl-label">{r.label}</th>
                  {r.cells.map((c, k) => (
                    <td key={k}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ),
      )}
    </div>
  )
}

function Tags({ tags }: { tags: string[] }) {
  if (!tags.length) return null
  return (
    <div className="dl-tags">
      {tags.map((tag) => (
        <span key={tag} className="dl-tag">
          {tag}
        </span>
      ))}
    </div>
  )
}
