export function activePanelItem<T extends { href: string; also?: string[]; children?: { href: string }[] }>(items: T[], pathname: string): T | undefined;
