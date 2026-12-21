import { Search, Package, Plus, UserRound, Calculator } from "lucide-react";
import { AppNav } from "@/components/AppNav";

export const SenderNav = () => (
  <AppNav
    home="/sender/requests"
    sub="Sender"
    items={[
      { to: "/sender/trips", label: "Who's flying", short: "Flights", icon: Search },
      { to: "/sender/new-request", label: "Send a parcel", short: "Send", icon: Plus, primary: true },
      { to: "/sender/requests", label: "My parcels", short: "Parcels", icon: Package, match: (p) => p.startsWith("/sender/requests") },
      { to: "/prices", label: "Prices", icon: Calculator },
      { to: "/profile", label: "Profile", icon: UserRound, match: (p) => p.startsWith("/profile") || p.startsWith("/verify") },
    ]}
  />
);
