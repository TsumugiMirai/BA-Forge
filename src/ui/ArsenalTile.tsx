import type { CardModel } from '../card/model'
import { assetSrc, thumbnailUrl } from '../assets'
import { costNumber } from '../cloud/cloudCards'
import { useAppStore } from '../state/store'
import { t } from './i18n'

/** The card as its tile in a specialization's arsenal (silhouette, cost and
 *  name at the size it is shown there), so a new silhouette, or the one an
 *  option brings, can be checked before saving. */
export function ArsenalTile({ card }: { card: CardModel }) {
  const db = useAppStore((s) => s.db)
  const lang = useAppStore((s) => s.lang)
  const unit = card.unitId != null ? db?.units.get(card.unitId) : undefined
  const thumb = assetSrc(card.icon) || thumbnailUrl(unit?.ThumbnailFileName ?? null)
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
