import { Plane, Search, Plus, Package, Wallet, UserRound, Calculator } from "lucide-react";
import { AppNav } from "@/components/AppNav";

export const TravelerNav = () => (
  <AppNav
    home="/traveler"
    sub="Traveler"
    items={[
      { to: "/traveler", label: "Your trips", short: "Trips", icon: Plane },
      { to: "/traveler/browse", label: "Find parcels", short: "Find", icon: Search },
      { to: "/traveler/new-trip", label: "Post a trip", short: "Post", icon: Plus, primary: true },
      { to: "/traveler/requests", label: "Bookings", icon: Package, match: (p) => p.startsWith("/traveler/requests") },
      { to: "/traveler/earnings", label: "Earnings", icon: Wallet },
      { to: "/prices", label: "Prices", icon: Calculator },
      { to: "/profile", label: "Profile", icon: UserRound, desktopOnly: true, match: (p) => p.startsWith("/profile") || p.startsWith("/verify") },
    ]}
  />
);
