// Pure verdict of one preview-smoke visit, kept apart from the browser driver so it has a unit test.
const CUSTOMER_LOGIN = "/cliente";

/**
 * @param {{ page: string, ready: boolean, finalPath: string, overflow: number, errors: string[], mainStatus: number,
 *   iframes: { status: number, path: string }[], expectedRedirect?: boolean, customer?: boolean }} visit
 * @returns {{ problems: string[], iframeProblems: string[], skipped?: string }}
 */
export function classifyVisit(visit) {
  const redirected = visit.finalPath && visit.finalPath !== visit.page;
  const iframeProblems = visit.iframes.filter((frame) => frame.status >= 400).map((frame) => `iframe ${frame.path} HTTP ${frame.status}`);
  // Without the customer demo flag every customer page goes back to the login; that is "not tested", never a pass.
  if (visit.customer && redirected && visit.finalPath === CUSTOMER_LOGIN && visit.ready && visit.mainStatus === 200
    && visit.overflow <= 1 && !visit.errors.length && !iframeProblems.length) {
    return { problems: [], iframeProblems: [], skipped: "demo do cliente desativada (ENABLE_PRODUCTION_DEMO_PREVIEW)" };
  }
  const problems = [
    !visit.ready && "timeout de carregamento",
    visit.mainStatus >= 400 && `HTTP ${visit.mainStatus}`,
    redirected && !visit.expectedRedirect && `redirecionou para ${visit.finalPath}`,
    visit.overflow > 1 && `horizontal scroll ${visit.overflow}px`,
    ...visit.errors,
  ].filter(Boolean);
  return { problems, iframeProblems };
}
