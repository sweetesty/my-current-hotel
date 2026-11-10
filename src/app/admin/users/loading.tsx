import { DashboardTableSkeleton } from "@/components/ui/loading-layouts";

export default function Loading() {
  return <DashboardTableSkeleton label="Loading users" tabs={0} rows={10} cols={6} />;
}
