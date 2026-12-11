import { useEffect } from "react";
import { useLocation } from "react-router-dom";

// Each page gets its own browser-tab title (also what screen readers announce on page change).
const TITLES: [string, string][] = [
  ["/login", "Log in"],
  ["/signup", "Create account"],
  ["/forgot-password", "Reset password"],
  ["/reset-password", "Choose a new password"],
  ["/terms", "Terms of Service"],
  ["/privacy", "Privacy Policy"],
  ["/profile", "Profile"],
  ["/verify-id", "Verify your ID"],
  ["/verify", "Verify your identity"],
  ["/verify-identity", "Face check"],
  ["/call/", "Call"],
  ["/sender/new-request", "Send a parcel"],
  ["/sender/requests/", "Your request"],
  ["/sender/requests", "Your requests"],
  ["/sender/trips", "Find a traveler"],
  ["/traveler/new-trip", "Post a trip"],
  ["/traveler/browse", "Find parcels"],
  ["/traveler/requests/", "Delivery"],
  ["/traveler/requests", "Your bookings"],
  ["/traveler/earnings", "Earnings"],
  ["/traveler", "Your trips"],
  ["/admin", "Admin"],
];
const SITE = "EBAN: send it with someone already flying your way";

export const PageTitle = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    // "/x/" entries match pages under /x (a detail page); "/x" entries match /x itself and anything under it.
    const hit = TITLES.find(([prefix]) =>
      prefix.endsWith("/") ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(prefix + "/"));
    document.title = hit ? `${hit[1]} · EBAN` : SITE;
  }, [pathname]);
  return null;
};
