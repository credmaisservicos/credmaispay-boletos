import "server-only";
import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: {
    paths: ["req.headers.authorization", "req.headers.cookie", "password", "token", "cpf", "email", "phone", "*.apiKey", "*.secretKey",
      "*.cpf", "*.token", "*.email", "*.phone", "*.*.token", "*.*.cpf", "err.details.*"],
    censor: "[REDACTED]",
  },
});
