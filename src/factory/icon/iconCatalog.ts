import { TAG_DATA, ICON_CATEGORY_ORDER, markupOf } from '../richText/tagCatalog.ts'
import type { TagInfo } from '../richText/tagCatalog.ts'
import {
  RECIPE_DATA,
  recipeData,
  recipeIdsOfType,
  recipeTypeOfBuilding,
} from '../../data/recipesData.js'

/** 选择器里的一项 */
export interface IconRef {
  /** 图标 id */
  id: number
  /** 显示名 */
  name: string
  /** 图标标记 `\tiek;` */
  markup?: string
  /** 配方 id */
  recipeId?: number
}

/** 分类名 → 该类下的图标 */
export type IconCategories = Record<string, IconRef[]>

// ── 图标库 ──────────────────────────────────────────────────
/** 标记表里的一条 → 选择器里的一项 */
function iconRefOf(entry: TagInfo): IconRef {
  const markup = markupOf(entry.tag)
  return {
    id: entry.id,
    name: entry.name,
    ...(markup ? { markup } : {}),
  }
}

/** 图标分类清单 */
export const ICON_CATEGORIES: IconCategories = (() => {
  const out: IconCategories = {}
  for (const category of ICON_CATEGORY_ORDER) out[category] = []
  for (const entry of TAG_DATA) out[entry.category].push(iconRefOf(entry))
  return out
})()

// ── 配方库: 按游戏配方选择窗的两个分类（物品 / 建筑）分组 ──────────────────────────

/** 选择窗里的页 → 分类名 */
const PAGE_NAMES: Record<number, string> = { 1: '物品', 2: '建筑' }

/** 一个配方项: 图标 id 取配方自己的 icon，名字取配方名，recipeId 供调用方直接用 */
function recipeEntry(recipeId: number): IconRef {
  const data = recipeData(recipeId)
  return {
    id: data?.icon ?? 0,
    name: data?.name || `#${recipeId}`,
    recipeId,
  }
}

/** 按游戏选择窗的页分组；单页的建筑只会得到一个分类（选择器那时不显示分类按钮） */
function groupByPage(recipeIds: number[]): IconCategories {
  const groups = new Map<number, IconRef[]>()
  for (const recipeId of recipeIds) {
    const page = recipeData(recipeId)?.page ?? 0
    const list = groups.get(page)
    if (list) list.push(recipeEntry(recipeId))
    else groups.set(page, [recipeEntry(recipeId)])
  }

  // 已知的两页按固定顺序在前，页号对不上的（改版 / MOD）排在后面
  const out: IconCategories = {}
  for (const page of [1, 2]) {
    const items = groups.get(page)
    if (items) {
      out[PAGE_NAMES[page]] = items
      groups.delete(page)
    }
  }
  for (const [page, items] of groups) out[`第 ${page} 页`] = items
  return out
}

/** 某类配方按选择窗的分页分组（类型是游戏 ERecipeType 的数值，见 RECIPE_TYPES） */
export function recipeCategoriesOfType(typeId: number): IconCategories {
  const ids = recipeIdsOfType(typeId)
  return ids.length ? groupByPage(ids) : {}
}

/** 全量配方 */
export function recipeCategoriesAll(): IconCategories {
  return groupByPage(RECIPE_DATA.map((recipe) => recipe.id))
}

/**
 * 这栋建筑能选的配方分类（按游戏的物品 / 建筑两分类；只有一类时选择器不显示分类按钮）。
 * 不指定配方的建筑（传送带等）给空对象。
 */
export function recipeCategoriesForBuilding(itemId: number): IconCategories {
  const typeId = recipeTypeOfBuilding(itemId)
  if (!typeId) return {}
  return recipeCategoriesOfType(typeId)
}
