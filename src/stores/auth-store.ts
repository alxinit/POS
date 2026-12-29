import { create } from "zustand";
import { authenticate, endSession } from "@/services/auth-service";

export interface User {
  id: string;
  name: string;
  email: string;
  role: "admin" | "cashier";
  avatar?: string;
}

interface AuthState {
  user: User | null;
  sessionToken: string | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()((set, get) => ({
  user: null,
  sessionToken: null,
  isAuthenticated: false,
  login: async (username, password) => {
    const response = await authenticate(username, password);
    set({
      user: {
        id: response.user.id,
        name: response.user.name,
        email: response.user.username,
        role: response.user.role,
      },
      sessionToken: response.sessionToken,
      isAuthenticated: true,
    });
    return true;
  },
  logout: async () => {
    const sessionToken = get().sessionToken;
    if (sessionToken) {
      await endSession(sessionToken);
    }
    set({ user: null, sessionToken: null, isAuthenticated: false });
  },
}));