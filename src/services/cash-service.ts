import { invoke } from "@tauri-apps/api/core";

export interface CashRegister {
  id: string;
  name: string;
}

export interface CashSession {
  id: string;
  registerId: string;
  registerName: string;
  userId: string;
  userName: string;
  status: "open" | "closed";
  openingBalanceCents: number;
  expectedBalanceCents: number;
  countedBalanceCents: number | null;
  differenceCents: number | null;
  openedAt: string;
  closedAt: string | null;
}

export interface CashMovement {
  id: string;
  sessionId: string;
  movementType: "sale" | "cash_in" | "cash_out" | "expense";
  amountCents: number;
  category: string | null;
  description: string | null;
  notes: string | null;
  createdAt: string;
}

export interface CashSessionDetails {
  session: CashSession;
  movements: CashMovement[];
}

export function listCashRegisters(sessionToken: string): Promise<CashRegister[]> {
  return invoke("list_cash_registers", { sessionToken });
}

export function getCurrentCashSession(
  sessionToken: string,
): Promise<CashSessionDetails | null> {
  return invoke("get_current_cash_session", { sessionToken });
}

export function listCashSessions(sessionToken: string): Promise<CashSession[]> {
  return invoke("list_cash_sessions", { sessionToken });
}

export function openCashSession(
  sessionToken: string,
  registerId: string,
  openingBalanceCents: number,
  idempotencyKey: string,
): Promise<CashSession> {
  return invoke("open_cash_session", {
    sessionToken,
    request: { registerId, openingBalanceCents, idempotencyKey },
  });
}

export function closeCashSession(
  sessionToken: string,
  sessionId: string,
  countedBalanceCents: number,
): Promise<CashSession> {
  return invoke("close_cash_session", {
    sessionToken,
    request: { sessionId, countedBalanceCents },
  });
}

export function createCashMovement(
  sessionToken: string,
  movement: {
    sessionId: string;
    movementType: "cash_in" | "cash_out" | "expense";
    amountCents: number;
    idempotencyKey: string;
    category: string | null;
    description: string | null;
    notes: string | null;
  },
): Promise<CashMovement> {
  return invoke("create_cash_movement", { sessionToken, request: movement });
}
