import { ITEM_DATA } from '../../data/itemsData.js'
import { RECIPE_DATA } from '../../data/recipesData.js'
import { SIGNAL_DATA, VEIN_DATA, TECH_DATA } from '../../data/miscData.js'

/** 标记表: 标记名 ↔ 图标 id ↔ 完整标记 ↔ 图标分类 */

/** 图标分类 */
export type IconCategory = '信号' | '矿脉' | '物品' | '建筑' | '配方' | '科技' | '升级'

/** 图标分类的固定顺序 */
export const ICON_CATEGORY_ORDER: readonly IconCategory[] = [
  '信号', '矿脉', '物品', '建筑', '配方', '科技', '升级',
]

/** 标记表里的一条 */
export interface TagInfo {
  /** 标记名（`tiek`，不带反斜杠和分号） */
  tag: string
  /** 图标 id（与图标文件名、蓝图头部的信号 id 同一口径） */
  id: number
  /** 显示名（物品 / 科技名） */
  name: string
  /** 图标分类 */
  category: IconCategory
}

/** 配方自带图标: 图标 id = 配方 id + RECIPE_ICON_OFFSET */
const RECIPE_ICON_OFFSET = 20000
/** 矿脉: 图标 id = 矿脉编号 + VEIN_ICON_OFFSET */
const VEIN_ICON_OFFSET = 12000
/** 科技 / 升级: 图标 id = 科技编号 + TECH_ICON_OFFSET */
const TECH_ICON_OFFSET = 40000

/** 物品 / 建筑按 id 段分: 2000~4999 是建筑，其余算物品 */
function itemCategoryOf(id: number): IconCategory {
  return id >= 2000 && id < 5000 ? '建筑' : '物品'
}

/** 科技 / 升级的图标 id 分界: 42000 以下科技，42000 起升级 */
const TECH_ICON_SPLIT = 42000

function techCategoryOf(iconId: number): IconCategory {
  return iconId < TECH_ICON_SPLIT ? '科技' : '升级'
}

function makeTagInfo(id: number, name: string, tag: string, category: IconCategory): TagInfo {
  return { id, name, tag, category }
}

/** 标记表条目 */
export const TAG_DATA: TagInfo[] = [
  ...ITEM_DATA.map(({ id, name, tag }) => makeTagInfo(id, name, tag, itemCategoryOf(id))),
  ...SIGNAL_DATA.map(({ id, name, tag }) => makeTagInfo(id, name, tag, '信号')),
  ...RECIPE_DATA.flatMap((recipe) => (
    'tag' in recipe
      ? [makeTagInfo(recipe.id + RECIPE_ICON_OFFSET, recipe.name, recipe.tag, '配方')]
      : []
  )),
  ...VEIN_DATA.map(({ id, name, tag }) => makeTagInfo(VEIN_ICON_OFFSET + id, name, tag, '矿脉')),
  ...TECH_DATA.map(({ id, name, tag }) => {
    const iconId = TECH_ICON_OFFSET + id
    return makeTagInfo(iconId, name, tag, techCategoryOf(iconId))
  }),
]

/** 标记名 → 信息 */
const BY_NAME = new Map<string, TagInfo>()
for (const info of TAG_DATA) {
  BY_NAME.set(info.tag, info)
}

/** 标记名长度上限（文法按最长匹配从这么长往下试） */
export const TAG_MAX_LEN = TAG_DATA.reduce((max, item) => Math.max(max, item.tag.length), 0)

/** 标记名 → 信息；不在表里给 null */
export function tagInfoOfName(tag: string): TagInfo | null {
  return BY_NAME.get(tag) ?? null
}

/** 标记名 → 完整标记 `\tiek;` */
export function markupOf(tag: string): string {
  return tag ? `\\${tag};` : ''
}
