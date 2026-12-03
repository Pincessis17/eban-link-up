import { Search, Package, Plus, UserRound } from "lucide-react";
import { AppNav } from "@/components/AppNav";

export const SenderNav = () => (
  <AppNav
    home="/sender/requests"
    sub="Sender"
    items={[
      { to: "/sender/trips", label: "Browse trips", short: "Trips", icon: Search },
      { to: "/sender/new-request", label: "Post a request", short: "Send", icon: Plus, primary: true },
      { to: "/sender/requests", label: "My requests", short: "Requests", icon: Package, match: (p) => p.startsWith("/sender/requests") },
      { to: "/profile", label: "Profile", icon: UserRound, match: (p) => p.startsWith("/profile") || p.startsWith("/verify") },
    ]}
  />
);
