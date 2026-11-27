/** Display masks for form inputs. The server strips formatting before validating. */
const digits = (value: string, max: number) => value.replace(/\D/g, "").slice(0, max);

export function maskCpf(value: string) {
  const d = digits(value, 11);
  return d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
}

export function maskPhone(value: string) {
  const raw = value.replace(/\D/g, "");
  const d = (/^55\d{10,11}$/.test(raw) ? raw.slice(2) : raw).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export function maskCep(value: string) {
  const d = digits(value, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

export function formatBytes(size: number) {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

/** CPF for lists: only the middle digits (***.456.789-**). Detail pages show the full value. */
export function hideCpf(value: string) {
  const d = digits(value, 11);
  return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : "***";
}

/** CPF shown to Financeiro, including results already masked by the database. */
export function maskCpfLastTwo(value: string) {
  if (/^\*\*\*\.\*\*\*\.\*\*\*-\d{2}$/.test(value)) return value;
  const raw = value.replace(/\D/g, "");
  return raw.length === 11 ? `***.***.***-${raw.slice(-2)}` : "—";
}

/** Phone for lists: DDD and the last four digits ((11) *****-1234). */
export function hidePhone(value: string) {
  const d = digits(value, 11);
  return d.length >= 10 ? `(${d.slice(0, 2)}) *****-${d.slice(-4)}` : value ? "****" : "";
}

export function hideEmail(value: string) {
  const parts = /^([^\s@])[^\s@]*@([^\s@]+)$/.exec(value.trim());
  return parts ? `${parts[1]}***@${parts[2]}` : "";
}
