/**
 * Result of the promise, or "pending" when it takes longer than the limit. The work keeps running.
 * @template T
 * @param {Promise<T>} work
 * @param {number} ms
 * @returns {Promise<T | "pending">}
 */
export async function settleWithin(work, ms) {
  let timer;
  const limit = new Promise((resolve) => { timer = setTimeout(() => resolve("pending"), Math.max(0, ms)); });
  try { return await Promise.race([work, limit]); } finally { clearTimeout(timer); }
}
