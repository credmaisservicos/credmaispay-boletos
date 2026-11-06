import { SETTINGS_SECTIONS, type SettingsSection } from "./sections";

export type SettingsSearchParams = Promise<Record<string, string | undefined>>;

export function SettingsPageHeading({ section }: { section: SettingsSection }) {
  const item = SETTINGS_SECTIONS.find((item) => item.slug === section)!;
  return <div className="page-heading settings-page-heading"><div>
    <p className="eyebrow">{item.group}</p>
    <h1>{item.label}</h1>
    <p>{item.description}</p>
  </div></div>;
}
