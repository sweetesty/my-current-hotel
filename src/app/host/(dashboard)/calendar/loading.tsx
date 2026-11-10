import { DashboardTableSkeleton } from "@/components/ui/loading-layouts";

export default function Loading() {
  return <DashboardTableSkeleton label="Loading calendar" tabs={0} rows={6} cols={7} />;
}
