import { useEffect, useState } from "react";
import { EmptyIllustration } from "@/components/EmptyIllustration";
import { YourTurn, type TurnItem } from "@/components/YourTurn";
import { PageHero, HeroAction } from "@/components/PageHero";
import { RouteLine } from "@/components/RouteLine";
import { Link } from "react-router-dom";
import { Package, ArrowRight, Plus, Sparkles, Filter, ChevronRight, Clock, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { SenderNav } from "@/components/SenderNav";
import { DeleteButton } from "@/components/AdminDeleteButton";
import { SENDER_STATUS_LABEL as STATUS_LABEL, STATUS_BADGE, SENDER_DELETABLE, errMsg } from "@/lib/marketplace";
import { useLiveTick } from "@/lib/liveRefresh";

interface DeliveryRequestRow {
  id: string;
  origin_city: string;
  origin_country: string;
  destination_city: string;
  destination_country: string;
  item_type: string;
  weight_kg: number;
  status: string;
  created_at: string;
  handover_mode?: string | null;
}

const SenderRequests = () => {
  const { user, profile: me, loading: authLoading } = useAuth();
  const firstName = (me?.full_name ?? "").trim().split(/\s+/)[0];
  const [requests, setRequests] = useState<DeliveryRequestRow[]>([]);
  const [filter, setFilter] = useState<"all" | "active" | "delivered">("all");
  const [loading, setLoading] = useState(true);

  const live = useLiveTick();
  useEffect(() => {
    if (!user) {
      if (!authLoading) setLoading(false);
      return;
    }

    const load = async () => {
      const { data } = await supabase
        .from("delivery_requests")
        .select("*")
        .eq("sender_id", user.id)
        .order("created_at", { ascending: false });

      setRequests((data as DeliveryRequestRow[]) || []);
      setLoading(false);
    };

    load();
  }, [user, authLoading, live]);

  const deleteRequest = async (id: string): Promise<string | null> => {
    const { data, error } = await supabase.from("delivery_requests").delete().eq("id", id).select("id");
    if (error) return errMsg(error);
    if (!data || data.length === 0) return "Nothing was deleted. You may not have permission.";
    setRequests((prev) => prev.filter((r) => r.id !== id));
    return null;
  };

  const filteredRequests = requests.filter((r) => {
    if (filter === "active") return !["delivered", "completed", "cancelled"].includes(r.status);
    if (filter === "delivered") return ["delivered", "completed"].includes(r.status);
    return true;
  });

  const turns: TurnItem[] = requests.flatMap((r): TurnItem[] => {
    const item = (r.item_type ?? "parcel").toLowerCase();
    const to = (step: string) => `/sender/requests/${r.id}?step=${step}`;
    if (r.status === "submitted") return [{ to: "/sender/trips", title: `Book a traveler for your ${item}`, sub: "Pick a flight" }];
    if (r.status === "accepted_by_traveller") return [{ to: to("pay"), title: `Pay for your ${item}`, sub: "EBAN holds the money" }];
    if (r.status === "paid" && r.handover_mode === "eban_checked") return [{ to: to("dropoff"), title: `Drop your ${item} at EBAN`, sub: "Bring it open" }];
    if (r.status === "paid") return [{ to: to("handover"), title: `Hand over your ${item}`, sub: "Meet your traveler" }];
    if (r.status === "delivered" && r.handover_mode !== "eban_checked") return [{ to: to("arrived"), title: `Did your ${item} arrive?`, sub: "Confirm to finish" }];
    return [];
  });

  return (
    <div className="min-h-screen bg-background">
      <SenderNav />

      <PageHero
        eyebrow={firstName ? `Hi ${firstName}` : undefined}
        title="Your parcels"
        right={<HeroAction to="/sender/new-request"><Plus className="w-4 h-4" strokeWidth={2.8} aria-hidden /> Send</HeroAction>}
        overlap={requests.length > 0 && !loading}
      />
      <div className={`container relative mx-auto px-4 sm:px-6 pb-10 max-w-4xl ${requests.length > 0 && !loading ? "-mt-[72px]" : "pt-6"}`}>
        {requests.length > 0 && <YourTurn items={turns} loading={loading} />}

        {/* Filter Tabs */}
        <div className="flex items-center gap-2 mb-6 border-b border-border/80 pb-3 overflow-x-auto">
          <button
            onClick={() => setFilter("all")}
            className={`min-h-11 px-4 rounded-xl text-xs font-body font-semibold whitespace-nowrap transition-all ${
              filter === "all" ? "bg-earth text-gold-light" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            All ({requests.length})
          </button>
          <button
            onClick={() => setFilter("active")}
            className={`min-h-11 px-4 rounded-xl text-xs font-body font-semibold whitespace-nowrap transition-all ${
              filter === "active" ? "bg-earth text-gold-light" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Active ({requests.filter((r) => !["delivered", "completed", "cancelled"].includes(r.status)).length})
          </button>
          <button
            onClick={() => setFilter("delivered")}
            className={`min-h-11 px-4 rounded-xl text-xs font-body font-semibold whitespace-nowrap transition-all ${
              filter === "delivered" ? "bg-earth text-gold-light" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Delivered ({requests.filter((r) => ["delivered", "completed"].includes(r.status)).length})
          </button>
        </div>

        {loading && (
          <div className="text-center py-16 font-body text-muted-foreground">
            <div className="w-6 h-6 border-2 border-gold border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            Loading your package requests...
          </div>
        )}

        {!loading && requests.length > 0 && filteredRequests.length === 0 && (
          <div className="text-center py-12 bg-card rounded-2xl border border-border/80 p-8 max-w-lg mx-auto">
            <p className="font-body text-sm text-muted-foreground mb-4">
              {filter === "active" ? "No requests in progress right now." : "None of your requests have been delivered yet."}
            </p>
            <button
              onClick={() => setFilter("all")}
              className="min-h-11 px-6 rounded-xl border border-border font-body font-semibold text-xs text-foreground hover:bg-secondary"
            >
              Show all requests
            </button>
          </div>
        )}

        {!loading && requests.length === 0 && (
          <div className="text-center py-20 bg-card rounded-2xl border border-border/80 p-10 max-w-lg mx-auto">
            <EmptyIllustration kind="package" />
            <h3 className="font-display text-2xl font-semibold text-foreground mb-2">No requests yet</h3>
            <p className="font-body text-sm text-muted-foreground mb-6">
              Browse trips to book a traveler, or post a request and let travelers claim it.
            </p>
            <Link
              to="/sender/trips"
              className="inline-flex items-center gap-2 bg-gradient-gold text-accent-foreground font-body font-semibold text-xs px-8 py-3.5 rounded-xl hover:opacity-90 transition-all"
            >
              Browse trips <ChevronRight className="w-4 h-4" />
            </Link>
          </div>
        )}

        <div className="grid gap-4">
          {filteredRequests.map((r, i) => (
            <div
              key={r.id}
              className={`${i === 0 ? "rise" : i === 1 ? "rise-2" : "rise-3"} group relative bg-card rounded-[22px] shadow-[0_8px_24px_rgba(16,40,48,0.06)] hover:shadow-[0_14px_32px_rgba(16,40,48,0.12)] transition-shadow`}
            >
              <Link to={`/sender/requests/${r.id}`} className="block">
                <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-3 border-b-[1.5px] border-dashed border-line">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFF4D9] px-2.5 py-1.5 font-body text-[12px] font-bold text-[#7A5200]">
                    <Clock className="w-3.5 h-3.5" aria-hidden />
                    {new Date(r.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  </span>
                  <span className={`px-2.5 py-1.5 rounded-lg text-[12px] font-body font-bold border ${STATUS_BADGE[r.status] ?? "bg-secondary text-foreground border-border"}`}>
                    {STATUS_LABEL[r.status] ?? r.status}
                  </span>
                </div>
                <div className="px-4 pt-3.5 pb-2.5">
                  <RouteLine from={r.origin_city} to={r.destination_city} />
                </div>
              </Link>
              <div className="flex items-center justify-between gap-2 px-4 pb-3.5 font-body text-[12px] text-slate">
                <span className="truncate">{r.item_type} · {r.weight_kg} kg</span>
                <div className="flex items-center gap-2">
                  {SENDER_DELETABLE.includes(r.status) && (
                    <DeleteButton
                      title="Delete this request?"
                      description={`${r.origin_city} to ${r.destination_city} (${r.item_type}, ${r.weight_kg} kg) will be permanently removed. Space reserved on a traveler's trip goes back to them. This can't be undone.`}
                      onConfirm={() => deleteRequest(r.id)}
                    />
                  )}
                  <Link to={`/sender/requests/${r.id}`} className="inline-flex min-h-11 items-center gap-0.5 font-bold text-brass-deep">Open <ChevronRight className="w-4 h-4" aria-hidden /></Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default SenderRequests;

