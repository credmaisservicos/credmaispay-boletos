/** The deepest matching authorized route owns the active menu entry. */
export function activePanelItem(items, pathname) {
  return items.flatMap(item => [item.href, ...(item.also ?? []), ...(item.children ?? []).map(child => child.href)]
    .filter(href => pathname === href || (!['/loja', '/cliente/inicio'].includes(href) && pathname.startsWith(`${href}/`)))
    .map(href => ({ item, length: href.length })))
    .sort((a, b) => b.length - a.length)[0]?.item;
}
