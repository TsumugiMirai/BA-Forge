import type { CardModel } from '../card/model'
import type { VariantSelection } from '../data/resolve'
import { unitThumbnail } from '../data/resolve'
import { assetSrc, thumbnailUrl } from '../assets'
import { costNumber } from '../cloud/cloudCards'
import { useAppStore } from '../state/store'
import { t } from './i18n'

/** The card as its tile in a specialization's arsenal (silhouette, cost and
 *  name at the size it is shown there), so a new silhouette, or the one an
 *  option brings, can be checked before saving. `selection`: the game
 *  options the card was made with, whose silhouette is the game unit's own. */
export function ArsenalTile({ card, selection }: { card: CardModel; selection?: VariantSelection }) {
  const db = useAppStore((s) => s.db)
  const lang = useAppStore((s) => s.lang)
  const unit = card.unitId != null ? db?.units.get(card.unitId) : undefined
  const own = db && unit ? unitThumbnail(db, unit.Id, selection) : null
  const thumb = assetSrc(card.icon) || thumbnailUrl(own)
  const cost = costNumber(card.cost) ?? unit?.Cost ?? null
  return (
    <div className="arsenal-tile-preview" title={t(lang, 'arsenalTileHint')}>
      <div className="arsenal-tile-label">{t(lang, 'arsenalTile')}</div>
      <div className="arsenal-tile">
        {cost != null && <span className="arsenal-tile-cost">{cost}</span>}
        {thumb ? <img src={thumb} alt="" /> : <span className="arsenal-tile-img" />}
        <span className="arsenal-tile-name">{card.name}</span>
      </div>
    </div>
  )
}
