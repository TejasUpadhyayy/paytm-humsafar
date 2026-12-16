import { create } from "zustand";
import type { Language } from "./i18n";

interface Clock {
  /** Business time minus device time, in milliseconds. */
  offset: number;
  sync: (now: string) => void;
}

export const useClock = create<Clock>((set, get) => ({
  offset: 0,
  sync: (now) => {
    const offset = new Date(now).getTime() - Date.now();
    if (Math.abs(offset - get().offset) > 750) set({ offset });
  },
}));

interface Preferences {
  /** Chosen before sign-in. After sign-in the account's own language wins. */
  language: Language;
  setLanguage: (language: Language) => void;
}

export const usePreferences = create<Preferences>((set) => ({
  language: "en",
  setLanguage: (language) => set({ language }),
}));

export interface Toast {
  id: number;
  text: string;
  tone: "success" | "info" | "warning" | "critical";
  href?: string;
}

interface Toasts {
  items: Toast[];
  push: (toast: Omit<Toast, "id">) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;
export const useToasts = create<Toasts>((set) => ({
  items: [],
  push: (toast) => set((s) => ({ items: [...s.items.slice(-1), { ...toast, id: nextId++ }] })),
  dismiss: (id) => set((s) => ({ items: s.items.filter((t) => t.id !== id) })),
}));
