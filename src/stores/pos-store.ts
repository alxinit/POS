import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface CartItem {
  id: string;
  productId: string;
  sku: string;
  name: string;
  priceCents: number;
  quantity: number;
  discountCents: number;
  taxRateBasisPoints: number;
  priceIncludesTax: boolean;
  stock: number;
}

interface LineTotal {
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
}

interface POSState {
  cart: CartItem[];
  saleDiscountCents: number;
  checkoutKey: string;
  isProcessing: boolean;
  addToCart: (item: Omit<CartItem, "id">) => void;
  removeFromCart: (id: string) => void;
  updateQuantity: (id: string, quantity: number) => void;
  updateDiscount: (id: string, discountCents: number) => void;
  setSaleDiscount: (discountCents: number) => void;
  clearCart: () => void;
  clearDiscounts: () => void;
  setProcessing: (processing: boolean) => void;
  completeSale: () => void;
  getSubtotal: () => number;
  getDiscount: () => number;
  getTax: () => number;
  getTotal: () => number;
  getTotalCents: () => number;
}

function calculateLines(cart: CartItem[], requestedSaleDiscount: number): LineTotal[] {
  const lines = cart.map((item) => {
    const subtotalCents = Math.round(item.priceCents * item.quantity);
    const lineDiscountCents = Math.min(
      subtotalCents,
      Math.max(0, Math.round(item.discountCents)),
    );
    return {
      subtotalCents,
      discountCents: lineDiscountCents,
      saleDiscountCents: 0,
      availableCents: subtotalCents - lineDiscountCents,
      taxRateBasisPoints: item.taxRateBasisPoints,
      priceIncludesTax: item.priceIncludesTax,
    };
  });
  const availableCents = lines.reduce((total, line) => total + line.availableCents, 0);
  const saleDiscountCents = Math.min(
    availableCents,
    Math.max(0, Math.round(requestedSaleDiscount)),
  );

  if (saleDiscountCents > 0 && availableCents > 0) {
    let allocated = 0;
    const remainders = lines.map((line, index) => {
      const numerator = saleDiscountCents * line.availableCents;
      const share = Math.floor(numerator / availableCents);
      line.saleDiscountCents = share;
      allocated += share;
      return { index, remainder: numerator % availableCents };
    });
    remainders.sort((left, right) => right.remainder - left.remainder || left.index - right.index);
    for (const { index } of remainders.slice(0, saleDiscountCents - allocated)) {
      lines[index].saleDiscountCents += 1;
    }
  }

  return lines.map((line) => {
    const netCents = line.availableCents - line.saleDiscountCents;
    const rate = line.taxRateBasisPoints;
    const denominator = line.priceIncludesTax ? 10_000 + rate : 10_000;
    const taxCents = rate > 0
      ? Math.floor((netCents * rate + denominator / 2) / denominator)
      : 0;
    return {
      subtotalCents: line.subtotalCents,
      discountCents: line.discountCents + line.saleDiscountCents,
      taxCents,
      totalCents: line.priceIncludesTax ? netCents : netCents + taxCents,
    };
  });
}

function newCheckoutKey(): string {
  return crypto.randomUUID();
}

export const usePOSStore = create<POSState>()(
  persist(
    (set, get) => ({
      cart: [],
      saleDiscountCents: 0,
      checkoutKey: newCheckoutKey(),
      isProcessing: false,

      addToCart: (item) => {
        const existing = get().cart.find((cartItem) => cartItem.productId === item.productId);
        if (existing) {
          const quantity = Math.min(existing.quantity + item.quantity, item.stock);
          set({
            cart: get().cart.map((cartItem) =>
              cartItem.productId === item.productId
                ? { ...cartItem, quantity }
                : cartItem,
            ),
          });
          return;
        }
        set({ cart: [...get().cart, { ...item, id: crypto.randomUUID() }] });
      },

      removeFromCart: (id) => {
        set({ cart: get().cart.filter((item) => item.id !== id) });
      },

      updateQuantity: (id, quantity) => {
        if (quantity <= 0) {
          set({ cart: get().cart.filter((item) => item.id !== id) });
          return;
        }
        set({
          cart: get().cart.map((item) =>
            item.id === id
              ? { ...item, quantity: Math.min(quantity, item.stock) }
              : item,
          ),
        });
      },

      updateDiscount: (id, discountCents) => {
        set({
          cart: get().cart.map((item) => {
            if (item.id !== id) return item;
            const subtotalCents = Math.round(item.priceCents * item.quantity);
            return {
              ...item,
              discountCents: Math.min(
                subtotalCents,
                Math.max(0, Math.round(discountCents)),
              ),
            };
          }),
        });
      },

      setSaleDiscount: (discountCents) => {
        const subtotalCents = get().cart.reduce(
          (total, item) => total + Math.round(item.priceCents * item.quantity),
          0,
        );
        const productDiscountCents = get().cart.reduce(
          (total, item) => total + Math.max(0, Math.round(item.discountCents)),
          0,
        );
        set({
          saleDiscountCents: Math.min(
            Math.max(0, Math.round(discountCents)),
            Math.max(0, subtotalCents - productDiscountCents),
          ),
        });
      },

      clearCart: () => set({ cart: [], saleDiscountCents: 0, checkoutKey: newCheckoutKey() }),
      clearDiscounts: () => set({ saleDiscountCents: 0, cart: get().cart.map((item) => ({ ...item, discountCents: 0 })) }),
      setProcessing: (isProcessing) => set({ isProcessing }),
      completeSale: () => set({ cart: [], saleDiscountCents: 0, checkoutKey: newCheckoutKey() }),

      getSubtotal: () => calculateLines(get().cart, 0).reduce((total, line) => total + line.subtotalCents, 0) / 100,
      getDiscount: () => calculateLines(get().cart, get().saleDiscountCents).reduce((total, line) => total + line.discountCents, 0) / 100,
      getTax: () => calculateLines(get().cart, get().saleDiscountCents).reduce((total, line) => total + line.taxCents, 0) / 100,
      getTotal: () => get().getTotalCents() / 100,
      getTotalCents: () => calculateLines(get().cart, get().saleDiscountCents).reduce((total, line) => total + line.totalCents, 0),
    }),
    {
      name: "medina-pos-cart",
      version: 2,
      migrate: () => ({
        cart: [],
        saleDiscountCents: 0,
        checkoutKey: newCheckoutKey(),
        isProcessing: false,
      }),
      partialize: (state) => ({
        cart: state.cart,
        saleDiscountCents: state.saleDiscountCents,
        checkoutKey: state.checkoutKey,
      }),
    },
  ),
);
