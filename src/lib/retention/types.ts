export type RetentionPolicy = { attachment_days: number | null; document_days: number | null; expired_approval_days: number | null; rejected_days: number | null; automatic_enabled: false; version: number };
export type RetentionSnapshot = {
  policy: RetentionPolicy;
  eligible_count: number;
  items: { kind: "attachment" | "document"; target_id: string; label: string; eligible_at: string }[];
  jobs: { id: string; kind: "attachment" | "document"; status: "queued" | "removing" | "done" | "skipped"; attempts: number; last_error: string | null; created_at: string; finished_at: string | null; reason: string }[];
};
