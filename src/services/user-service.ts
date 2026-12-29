import { invoke } from "@tauri-apps/api/core";

export type UserRole = "admin" | "cashier";

export interface UserRecord {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
}

export interface CreateUserRequest {
  username: string;
  name: string;
  role: UserRole;
  password: string;
}

export interface UpdateUserRequest {
  userId: string;
  name: string;
  role: UserRole;
  active: boolean;
  password: string | null;
}

export function listUsers(sessionToken: string, search = ""): Promise<UserRecord[]> {
  return invoke("list_users", { sessionToken, search });
}

export function createUser(
  sessionToken: string,
  request: CreateUserRequest,
): Promise<UserRecord> {
  return invoke("create_user", { sessionToken, request });
}

export function updateUser(
  sessionToken: string,
  request: UpdateUserRequest,
): Promise<UserRecord> {
  return invoke("update_user", { sessionToken, request });
}
