import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

type CheckoutStore = {
  cep: string;
  /** Opção de frete escolhida. */
  service: string;
  setService(id: string): void;
  attempt: { signature: string; key: string } | null;
  setCep(cep: string): void;
  /** Mesma tentativa de compra = mesma chave, inclusive depois de recarregar a página. */
  keyFor(signature: string): string;
  done(): void;
};

export const useCheckout = create<CheckoutStore>()(persist((set, get) => ({
  cep: "",
  attempt: null,
  service: "",
  setService: (service) => set({ service }),
  setCep: (cep) => set({ cep: cep.replace(/\D/g, "").slice(0, 8) }),
  keyFor(signature) {
    const current = get().attempt;
    if (current?.signature === signature) return current.key;
    const key = crypto.randomUUID();
    set({ attempt: { signature, key } });
    return key;
  },
  done: () => set({ attempt: null }),
}), { name: "checkout", storage: createJSONStorage(() => sessionStorage) }));
