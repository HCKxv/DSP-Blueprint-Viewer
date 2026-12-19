import { BOOK_HEADER_PREFIX } from '../prefixes.js';

/**
 * 蓝图集头部（文件夹里的 `_intro_` 文件）
 *
 * 格式：BPBOOK:<flag>,<layout>,<icon0>,<icon1>,<icon2>,<icon3>,<icon4>,<0>,<desc>
 */

/** 解码 desc 单元格；解不开就原样返回 */
function decodeDesc(cell) {
  if (cell === undefined) return '';
  try {
    return decodeURIComponent(cell);
  } catch {
    return cell;
  }
}

/**
 * 解析蓝图集头部
 * @param {string} text `_intro_` 文件内容
 * @returns {{ layout: number, icons: number[], desc: string } | null} 不是合法 BPBOOK 时返回 null
 */
function parseBookHeader(text) {
  if (typeof text !== 'string') return null;
  const value = text.trim().replace(/^\uFEFF/, '');
  if (!value.startsWith(BOOK_HEADER_PREFIX)) return null;
  const cells = value.slice(BOOK_HEADER_PREFIX.length).split(',');
  if (cells.length < 9) return null;
  const toInt = (cell) => Number.parseInt(cell, 10) || 0;
  return {
    layout: toInt(cells[1]),
    icons: cells.slice(2, 7).map(toInt),
    desc: decodeDesc(cells[8]),
  };
}

export { parseBookHeader };