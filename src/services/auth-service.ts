import { invoke } from "@tauri-apps/api/core";

export interface AuthenticatedUser {
  id: string;
  name: string;
  username: string;
  role: "admin" | "cashier";
}

export interface LoginResponse {
  sessionToken: string;
  user: AuthenticatedUser;
}

export function authenticate(
  username: string,
  password: string,
): Promise<LoginResponse> {
  return invoke<LoginResponse>("login", { username, password });
}

export function endSession(sessionToken: string): Promise<void> {
  return invoke<void>("logout", { sessionToken });
}
