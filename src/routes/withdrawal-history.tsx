import { createFileRoute, Navigate } from "@tanstack/react-router";
import { meta } from "@/components/pb/shell";

export const Route = createFileRoute("/withdrawal-history")({
  head: () => meta("Transaction History", "Track FruitGo wallet transactions and withdrawal request statuses."),
  component: () => <Navigate to="/history" search={{ tab: "Withdrawal" }} replace />,
});
