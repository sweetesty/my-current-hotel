import { DashboardListSkeleton } from "@/components/ui/loading-layouts";

export default function Loading() {
  return <DashboardListSkeleton label="Loading your profile" count={2} />;
}
