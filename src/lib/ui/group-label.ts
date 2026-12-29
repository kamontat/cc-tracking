import type { CardsGroup } from "#lib/domain/cards-view"
import type { LimitsGroup } from "#lib/domain/limits-view"
import type { ListsGroup, TxGroup } from "#lib/domain/transactions"

import { t } from "#lib/i18n/index"

/** Every way any list is sectioned; one set of words serves every page. */
export type Grouping = CardsGroup | TxGroup | ListsGroup | LimitsGroup

/** A grouping's name, for a *Group by* chip and the page's group chip: *Place*, *Day*, *None*. */
export const groupingLabel = (by: Grouping): string => t(`group.${by}`)
