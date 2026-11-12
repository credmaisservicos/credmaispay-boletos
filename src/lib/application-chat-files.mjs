const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Object keys of the application-chat bucket (same rule as the table check and the reaper). */
export const CHAT_ATTACHMENT_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|pdf)$/;

/** Folder of a chat file: `<store_id>/<application_id>`, lowercase. Never a CPF; null for anything that is not two UUIDs. */
export function chatAttachmentFolder(storeId, applicationId) {
  if (typeof storeId !== "string" || typeof applicationId !== "string" || !UUID.test(storeId) || !UUID.test(applicationId)) return null;
  return `${storeId.toLowerCase()}/${applicationId.toLowerCase()}`;
}
