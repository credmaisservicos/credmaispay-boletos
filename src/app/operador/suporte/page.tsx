import { requireOperator } from "@/lib/operator/context";
import { OperatorSupportInbox } from "./operator-support-inbox";

export default async function OperatorSupportPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const [{ client, user }, query] = await Promise.all([requireOperator(), searchParams]);
  return <OperatorSupportInbox client={client} userId={user.id} query={query} />;
}
