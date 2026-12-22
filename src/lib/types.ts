export type CalendarView = "month" | "week" | "day";
export type Locale = "id" | "en";

export interface EventReminderOverride {
  method: "popup" | "email";
  minutes: number;
}

export interface CalendarEvent {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  start: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  end: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  colorId?: string;
  status?: string;
  htmlLink?: string;
  recurringEventId?: string;
  recurrence?: string[];
  reminders?: {
    useDefault: boolean;
    overrides?: EventReminderOverride[];
  };
}

export interface CreateEventInput {
  summary: string;
  description?: string;
  location?: string;
  isAllDay: boolean;
  start: string; // ISO 8601 with offset OR YYYY-MM-DD
  end: string; // ISO 8601 with offset OR YYYY-MM-DD (exclusive for all-day)
  timeZone?: string;
  colorId?: string;
  reminderMinutes?: number | null; // null = Google default, 0 = none, >0 = popup override
}

export interface UpdateEventInput extends Partial<CreateEventInput> {
  id: string;
  recurringScope?: "instance" | "series";
  recurringEventId?: string;
}

export type AgentActionType = "CREATE" | "UPDATE" | "DELETE";

export interface AgentProposedAction {
  id: string;
  type: AgentActionType;
  eventId?: string;
  recurringEventId?: string;
  summary: string;
  reason?: string;
  start?: string;
  end?: string;
  isAllDay?: boolean;
  timeZone?: string;
  description?: string;
  location?: string;
  reminderMinutes?: number | null;
  currentStart?: string;
  currentEnd?: string;
  currentLocation?: string;
}

export type AgentResponseStatus =
  | "EXECUTED"
  | "REQUIRES_CONFIRMATION"
  | "NEEDS_INFO"
  | "ERROR";

export interface AgentResponse {
  status: AgentResponseStatus;
  message: string;
  executedActions?: AgentProposedAction[];
  proposedActions?: AgentProposedAction[];
  errorCode?: string;
  conversationId?: string;
}

export interface SessionStatus {
  authenticated: boolean;
  expiresAt?: number;
  reason?: "expired" | "revoked" | "missing" | "unconfigured";
  agentConfigured?: boolean;
}

export type MoneyTransactionType = "income" | "expense";
export type MoneyTransactionSource = "manual" | "ai" | "gmail";

export interface MoneyTransaction {
  id: string;
  date: string; // YYYY-MM-DD
  type: MoneyTransactionType;
  amount: number;
  category: string;
  note: string;
  createdAt: string;
  source?: MoneyTransactionSource;
  externalId?: string;
}

export interface CreateMoneyTransactionInput {
  date: string;
  type: MoneyTransactionType;
  amount: number;
  category: string;
  note?: string;
  source?: MoneyTransactionSource;
  externalId?: string;
}

export interface UpdateMoneyTransactionInput extends Partial<CreateMoneyTransactionInput> {
  id: string;
}

export interface MoneyLedgerResponse {
  spreadsheetId: string;
  spreadsheetUrl: string;
  transactions: MoneyTransaction[];
}

export type HistoryDomain = "calendar" | "money";
export type HistoryAction = "ADD" | "UPDATE" | "DELETE";
export type HistorySource = "manual" | "ai" | "gmail";

export interface HistoryEntry {
  id: string;
  timestamp: string; // ISO 8601
  domain: HistoryDomain;
  action: HistoryAction;
  source: HistorySource;
  summary: string;
  category: string;
  targetId: string;
  details: string;
}

export interface HistoryResponse {
  spreadsheetId: string;
  spreadsheetUrl: string;
  entries: HistoryEntry[];
}

export interface MoneyAgentProposedAction {
  id: string;
  type: AgentActionType;
  txId?: string;
  date?: string; // YYYY-MM-DD
  txType?: MoneyTransactionType;
  amount?: number;
  category?: string;
  note?: string;
  summary: string;
  reason?: string;
}

export type MoneyAgentResponseStatus =
  | "EXECUTED"
  | "READY_TO_EXECUTE"
  | "REQUIRES_CONFIRMATION"
  | "NEEDS_INFO"
  | "ERROR";

export interface MoneyAgentResponse {
  status: MoneyAgentResponseStatus;
  message: string;
  executedActions?: MoneyAgentProposedAction[];
  proposedActions?: MoneyAgentProposedAction[];
  errorCode?: string;
  conversationId?: string;
}

export type ConversationRole = "user" | "assistant";

export interface ConversationMessage {
  id: string;
  conversationId: string;
  title: string;
  domain: HistoryDomain;
  role: ConversationRole;
  content: string;
  status?: string;
  actions?: Array<AgentProposedAction | MoneyAgentProposedAction>;
  createdAt: string;
}

export interface ConversationSummary {
  conversationId: string;
  title: string;
  domain: HistoryDomain;
  lastMessage: string;
  messageCount: number;
  updatedAt: string;
}

export interface ConversationsListResponse {
  conversations: ConversationSummary[];
  spreadsheetUrl: string;
}

export interface ConversationThreadResponse {
  conversationId: string;
  title: string;
  domain: HistoryDomain;
  messages: ConversationMessage[];
}
