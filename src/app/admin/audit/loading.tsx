import { DashboardTableSkeleton } from "@/components/ui/loading-layouts";

export default function Loading() {
  return <DashboardTableSkeleton label="Loading audit log" tabs={0} rows={10} cols={4} />;
}
