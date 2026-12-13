// How senders pay EBAN.
//
// PAYMENT_PROVIDER says which way payments are taken:
//   "manual"   – the sender sends money to the account details below, uploads proof, and an EBAN admin
//                confirms it on the Payments page. Travelers are paid by hand from the Payouts page.
//   "paystack" – (not built yet) the sender pays inside the app and the payment confirms itself.
//                When EBAN is registered and has a Paystack account, add a Paystack checkout next to
//                PayInstructions and a webhook that calls admin_confirm_payment; nothing else needs to change.
export const PAYMENT_PROVIDER: "manual" | "paystack" = "manual";

// Where senders send their money while payments are manual.
// Write each line as "Label: value". Anything left empty is hidden from users.
// Example details: ["MTN MoMo number: 024 000 0000", "Account name: EBAN Trading Company"]
export const PAYMENT_METHODS: { label: string; details: string[] }[] = [
  { label: "Mobile money", details: [] },
  { label: "Bank transfer (MCB, Mauritius)", details: ["Account name: Princess Nhyira Addai", "Account number: 000455659117"] },
];

export const paymentReference = (requestId: string) => `EBAN-${requestId.slice(0, 8).toUpperCase()}`;

/** "Account number: 000455659117" -> { label: "Account number", value: "000455659117" } */
export const detailParts = (line: string) => {
  const i = line.indexOf(":");
  return i === -1 ? { label: "", value: line.trim() } : { label: line.slice(0, i).trim(), value: line.slice(i + 1).trim() };
};
