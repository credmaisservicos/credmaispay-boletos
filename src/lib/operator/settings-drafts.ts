/** Unsaved settings stay only in this tab's memory and are separated by operator. */
export const settingsDrafts = new Map<string, string>();

export function clearSettingsDrafts() {
  settingsDrafts.clear();
}
