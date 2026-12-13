/**
 * Web addresses (slugs) of EBAN's Supabase Edge Functions, as the dashboard created them.
 * A function's slug can't be renamed after it's created, so the app calls these, even where the
 * dashboard shows a friendlier name. If one is ever redeployed under a new slug, change it here.
 */
export const FN = {
  kycStart: "rapid-processor",      // shown as "kyc-start" in the dashboard
  turnCredentials: "smooth-function", // shown as "turn-credentials"
  // kyc-webhook lives at "bright-service"; only Didit calls it (set in Didit > Developers > Webhooks).
} as const;
