import { latestNoticeAt } from "@/lib/customer/session";
import { NoticeDot } from "./notice-dot";

export async function NoticeIndicator() {
  return <NoticeDot latest={await latestNoticeAt()} />;
}
