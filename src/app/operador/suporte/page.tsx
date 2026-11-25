import { SupportInbox } from "@/components/support-inbox";
import { requireOperator } from "@/lib/operator/context";
import "@/components/support-center.css";

export default async function OperatorSupportPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const [{ client, user }, query] = await Promise.all([requireOperator(), searchParams]);
  return <div className="page-content ob-page support-center">
    <SupportInbox client={client} area="operator" userId={user.id} query={new URLSearchParams(query)} />
  </div>;
}
