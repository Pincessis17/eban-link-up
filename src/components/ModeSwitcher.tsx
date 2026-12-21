import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Package, Plane } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";

/** One account for both sides: flip between sending packages and traveling. Hidden for admins. */
export const ModeSwitcher = ({ dark = false }: { dark?: boolean }) => {
  const { profile, switchRole } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  if (profile?.role !== "Sender" && profile?.role !== "Traveller") return null;

  const go = async (role: "Sender" | "Traveller") => {
    if (busy || profile.role === role) return;
    setBusy(true);
    const { error } = await switchRole(role);
    setBusy(false);
    if (error) {
      toast({ title: "Could not switch", description: error, variant: "destructive" });
      return;
    }
    navigate(role === "Traveller" ? "/traveler" : "/sender/requests");
  };

  const pill = (role: "Sender" | "Traveller", label: string, Icon: typeof Package) => (
    <button
      type="button"
      onClick={() => go(role)}
      disabled={busy}
      aria-pressed={profile.role === role}
      aria-label={label === "Send" ? "Sending mode" : "Traveling mode"}
      title={label === "Send" ? "Sending mode" : "Traveling mode"}
      className={`relative after:absolute after:-inset-y-2 after:inset-x-0 after:content-[''] flex items-center gap-1.5 px-2 min-[400px]:px-2.5 py-1.5 rounded-md text-[12px] font-body font-semibold transition-colors ${
        profile.role === role ? (dark ? "bg-white text-teal" : "bg-ink text-paper") : dark ? "text-white/80 hover:text-white" : "text-slate hover:text-ink"
      }`}
    >
      <Icon className="w-4 h-4 min-[400px]:w-3.5 min-[400px]:h-3.5" aria-hidden /> <span className="hidden min-[400px]:inline">{label}</span>
    </button>
  );

  return (
    <div className={`flex items-center gap-0.5 rounded-xl p-0.5 ${dark ? "bg-white/15" : "border border-line bg-paper-2"}`} role="group" aria-label="Switch between sending and traveling">
      {pill("Sender", "Send", Package)}
      {pill("Traveller", "Travel", Plane)}
    </div>
  );
};
