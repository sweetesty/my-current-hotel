import { DashboardTableSkeleton } from "@/components/ui/loading-layouts";

export default function Loading() {
  return <DashboardTableSkeleton label="Loading preferences" tabs={0} rows={8} cols={5} />;
}
