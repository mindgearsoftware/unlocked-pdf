/**
 * The "no ads" subscription through Google Play Billing (@capgo/native-purchases).
 * Debug builds with billing.debugFake simulate it, because real purchases need a Play Console listing.
 */
import { NativePurchases, PURCHASE_TYPE } from "@capgo/native-purchases";
import { APP } from "../config";

const FAKE_KEY = "debug-noads";
let fake = false;

export function useFakeBilling(debugBuild: boolean) { fake = debugBuild && APP.billing.debugFake; }
export const isFake = () => fake;

const ours = (p: { productIdentifier: string; purchaseState?: string; isActive?: boolean }) =>
  p.productIdentifier === APP.billing.productId && (p.purchaseState === undefined || p.purchaseState === "1") && p.isActive !== false;

/** Whether the subscription is active now, from Google Play's local purchase cache (works offline). */
export async function isSubscribed(): Promise<boolean> {
  if (fake) { try { return localStorage.getItem(FAKE_KEY) === "1"; } catch { return false; } }
  const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.SUBS });
  return purchases.some(ours);
}

export async function price(): Promise<string> {
  if (fake) return APP.billing.priceFallback;
  try {
    const { product } = await NativePurchases.getProduct({ productIdentifier: APP.billing.productId, productType: PURCHASE_TYPE.SUBS });
    return product.priceString || APP.billing.priceFallback;
  } catch { return APP.billing.priceFallback; }
}

export async function subscribe(): Promise<boolean> {
  if (fake) { try { localStorage.setItem(FAKE_KEY, "1"); } catch { /* ignore */ } return true; }
  // acknowledged by the plugin; an unacknowledged purchase is refunded by Google after 3 days
  await NativePurchases.purchaseProduct({
    productIdentifier: APP.billing.productId,
    planIdentifier: APP.billing.basePlanId,
    productType: PURCHASE_TYPE.SUBS,
    quantity: 1,
  });
  return isSubscribed();
}

export async function restore(): Promise<boolean> {
  if (!fake) await NativePurchases.restorePurchases();
  return isSubscribed();
}

export async function manage() {
  if (fake) { try { localStorage.removeItem(FAKE_KEY); } catch { /* ignore */ } return; }
  await NativePurchases.manageSubscriptions();
}
