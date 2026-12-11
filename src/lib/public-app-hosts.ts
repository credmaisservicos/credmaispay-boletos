const hostVariables = ["STORE_HOST", "STORE_HOST_ALIASES", "ADMIN_HOST", "ADMIN_HOST_ALIASES", "CUSTOMER_HOST"] as const;

export function configuredHosts(...variables: (typeof hostVariables)[number][]) {
  return [...new Set(variables.flatMap(name => (process.env[name] ?? "").split(",")
    .map(host => host.trim().toLowerCase()).filter(Boolean)))];
}

export function publicAppHosts() {
  return configuredHosts(...hostVariables);
}
