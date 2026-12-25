import { usePaymentMethods, detailParts } from "@/lib/paymentConfig";
import { CopyButton } from "@/components/CopyButton";
import { money } from "@/lib/marketplace";

/**
 * Step-by-step instructions for paying EBAN by mobile money or bank transfer, with copy buttons for
 * the amount, the account details and the reference, so nothing has to be retyped.
 */
export const PayInstructions = ({ total, reference }: { total: number | null; reference: string }) => {
  const PAYMENT_METHODS = usePaymentMethods();
  const methods = PAYMENT_METHODS.filter((m) => m.details.length > 0);
  if (methods.length === 0) {
    return (
      <p className="rounded-xl border border-destructive/30 bg-destructive/10 text-destructive p-4 text-xs">
        EBAN's payment details haven't been added yet. Please message the EBAN team before sending anything.
      </p>
    );
  }
  const amount = total != null ? Number(total).toFixed(2) : "";
  const Row = ({ label, value, big = false }: { label: string; value: string; big?: boolean }) => (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        {/* Numbers and references in a fixed-width font (easier to read digit by digit); names in the normal font. */}
        <p className={`${big ? "text-xl" : "text-base"} ${/\d/.test(value) ? "font-mono break-all" : "font-body break-words"} font-bold text-foreground`}>{value}</p>
      </div>
      <CopyButton value={value} label={label.toLowerCase()} />
    </div>
  );

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border p-4">
        <p className="font-semibold text-foreground mb-1">1. Send exactly this amount</p>
        <Row label="Amount (USD)" value={amount} big />
        <p className="text-xs text-muted-foreground">
          If your app pays in another currency, send the equivalent of {money(total)}. The amount EBAN receives must cover it.
        </p>
      </section>

      <section className="rounded-xl border border-border p-4">
        <p className="font-semibold text-foreground mb-1">2. To one of these accounts</p>
        {methods.map((m) => (
          <div key={m.label} className="mt-2 rounded-lg bg-secondary/40 px-3 py-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground pt-2">{m.label}</p>
            <div className="divide-y divide-border">
              {m.details.map((d) => {
                const { label, value } = detailParts(d);
                return <Row key={d} label={label || m.label} value={value} />;
              })}
            </div>
          </div>
        ))}
      </section>

      <section className="rounded-xl border border-gold/40 bg-gold/10 p-4">
        <p className="font-semibold text-foreground mb-1">3. Put this reference in the payment note</p>
        <Row label="Reference" value={reference} big />
        <p className="text-xs text-muted-foreground">This is how EBAN matches your money to your parcel. Without it, confirming takes longer.</p>
      </section>

      <p className="font-semibold text-foreground">4. Then upload your receipt below</p>
    </div>
  );
};
