import { RouteLoading } from "@/app/_ui/route-loading";

// Shown at once while the page's data is read, so the frame and navigation never wait on the database.
export default function Loading() {
  return <RouteLoading label="Loading this page from the database…" />;
}
