/**
 * Normalize a single text value from a URL; repeated parameters are arrays and are ignored.
 * @param {unknown} value
 * @param {number} [maxLength=100]
 */
export function queryText(value, maxLength = 100) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}
