import { requireOperator } from "@/lib/operator/context";
import { AdminScreen } from "@/components/operator/admin-ui";
import { OperatorSupportInbox } from "./operator-support-inbox";
import "./operator-support-inbox.css";

export default async function OperatorSupportPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const [{ client, user }, query] = await Promise.all([requireOperator(), searchParams]);
  return <AdminScreen><OperatorSupportInbox client={client} userId={user.id} query={query} /></AdminScreen>;
}
