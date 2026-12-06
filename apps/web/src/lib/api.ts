import type { ApprovalRequest } from '../../../../packages/mcp-gateway/src/permissions';
import type * as Schema from '../../../server/src/db/schema';
import type { HarnessType } from '../../../../packages/acp-bridge/src/types';

export interface Agent {
  id: string;
  name: string;
  hatColor: string;
  hatGlyph: string;
  defaultHarness: string;
  defaultModel: string;
  contextTier: string;
  instructions: string;
  pinned: boolean;
}
export interface Session {
  id: string;
  agentProfileId: string;
  title: string;
  harness: string;
  model: string;
  thinkingLevel: string;
  contextTier: string;
  createdAt: string;
  updatedAt: string;
}
export interface Message {
  id: string;
  sessionId: string;
  role: string;
  content: string;
  toolCallsJson?: string | null;
  createdAt: string;
}
export interface Approval {
  id: string;
  toolName: string;
  argsJson: string;
  status: string;
  expiresAt: string;
}
export interface Sandbox {
  harness: string;
  status: string;
  authStatus: string;
  models: Array<string | { id: string; name?: string }>;
}

export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type'))
    headers.set('Content-Type', 'application/json');
  const response = await fetch('/api' + path, {
    credentials: 'same-origin',
    ...options,
    headers,
  });
  if (!response.ok)
    throw new Error(`${response.status}: ${await response.text()}`);
  return response.json() as Promise<T>;
}

export const post = <T>(path: string, body: unknown = {}) =>
  api<T>(path, { method: 'POST', body: JSON.stringify(body) });
export const patch = <T>(path: string, body: unknown) =>
  api<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
export const remove = <T>(path: string) => api<T>(path, { method: 'DELETE' });

type AgentRecord = typeof Schema.agentProfiles.$inferSelect;
type SessionRecord = typeof Schema.chatSessions.$inferSelect;
type ApprovalRecord = typeof Schema.approvalRequests.$inferSelect;
export type PermissionRule = typeof Schema.permissionRules.$inferSelect;
type RemoteMcp = typeof Schema.remoteMcps.$inferSelect;
type Plugin = typeof Schema.plugins.$inferSelect;
type WebSearchProvider = typeof Schema.webSearchProviders.$inferSelect;
type Connector = Omit<typeof Schema.connectors.$inferSelect, 'tokenHash'>;
type BearerToken = Omit<typeof Schema.bearerTokens.$inferSelect, 'tokenHash'>;
type AuditLog = typeof Schema.auditLogs.$inferSelect;
type JsonDates<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] };
type AuthUser = JsonDates<typeof Schema.user.$inferSelect>;
type AuthSession = JsonDates<typeof Schema.session.$inferSelect>;
type Credentials = { email: string; password: string };
type Deleted = { deleted: boolean };
type AgentInput = Partial<Omit<Agent, 'id'>>;
type SessionInput = Partial<
  Pick<Session, 'title' | 'harness' | 'model' | 'thinkingLevel' | 'contextTier'>
>;
type RemoteMcpInput = Partial<Pick<RemoteMcp, 'name' | 'url' | 'enabled'>>;
type ApprovalDecision = 'approved_once' | 'approved_session' | 'denied';
type SearchResults = {
  agents: AgentRecord[];
  sessions: SessionRecord[];
  tools: Plugin[];
};
type SandboxStatus = Pick<Sandbox, 'harness' | 'status' | 'models'>;
type SandboxLogin = {
  harness: HarnessType;
  stdout: string;
  stderr: string;
  exitCode: number;
};

const segment = encodeURIComponent;
const agentPath = (id: string) => `/agents/${segment(id)}`;
const sessionPath = (id: string) => `/sessions/${segment(id)}`;
const permissionsPath = (id: string) => `${agentPath(id)}/permissions`;

type McpRequest = {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
};

type McpReply = {
  jsonrpc: '2.0';
  id: string | number | null;
} & ({ result: unknown } | { error: { code: number; message: string } });

function mcpHeaders(token: string, sessionId?: string) {
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  if (sessionId) headers.set('Mcp-Session-Id', sessionId);
  return headers;
}

export const ernesteApi = {
  health: () => api<{ status: 'ok'; service: 'erneste-server' }>('/health'),
  auth: {
    session: () =>
      api<{ user: AuthUser; session: AuthSession } | null>('/auth/get-session'),
    signIn: (body: Credentials & { rememberMe?: boolean }) =>
      post<{ user: AuthUser; token: string; redirect: boolean; url?: string }>(
        '/auth/sign-in/email',
        body,
      ),
    signUp: (body: Credentials & { name: string }) =>
      post<{ user: AuthUser; token: string | null }>(
        '/auth/sign-up/email',
        body,
      ),
    signOut: () => post<{ success: boolean }>('/auth/sign-out'),
  },
  agents: {
    list: () => api<{ agents: AgentRecord[] }>('/agents'),
    create: (body: AgentInput) => post<{ agent: AgentRecord }>('/agents', body),
    update: (id: string, body: AgentInput) =>
      patch<{ agent: AgentRecord }>(agentPath(id), body),
    delete: (id: string) => remove<Deleted>(agentPath(id)),
  },
  permissions: {
    list: (id: string, signal?: AbortSignal) =>
      api<{ rules: PermissionRule[] }>(permissionsPath(id), { signal }),
    create: (
      id: string,
      body: { toolPattern: string; action: 'allow' | 'ask' | 'deny' },
    ) => post<{ rule: PermissionRule }>(permissionsPath(id), body),
    delete: (id: string, ruleId: string) =>
      remove<Deleted>(`${permissionsPath(id)}/${segment(ruleId)}`),
  },
  sessions: {
    list: () => api<{ sessions: SessionRecord[] }>('/sessions'),
    create: (body: SessionInput & { agentProfileId?: string }) =>
      post<{ session: SessionRecord }>('/sessions', body),
    get: (id: string) =>
      api<{
        session: SessionRecord;
        messages: (typeof Schema.messages.$inferSelect)[];
        approvals: ApprovalRecord[];
      }>(sessionPath(id)),
    update: (id: string, body: SessionInput) =>
      patch<{ session: SessionRecord; handoffSummary: string | null }>(
        sessionPath(id),
        body,
      ),
    delete: (id: string) => remove<Deleted>(sessionPath(id)),
    sendMessage: streamMessage,
  },
  approvals: {
    list: () => api<{ approvals: ApprovalRecord[] }>('/approvals'),
    decide: (id: string, decision: ApprovalDecision) =>
      post<{ approval: ApprovalRecord }>(`/approvals/${segment(id)}/decide`, {
        decision,
      }),
  },
  remoteMcps: {
    list: () => api<{ remoteMcps: RemoteMcp[] }>('/tools/remote-mcps'),
    create: (body: RemoteMcpInput) =>
      post<{ remoteMcp: RemoteMcp }>('/tools/remote-mcps', body),
    update: (id: string, body: RemoteMcpInput) =>
      patch<{ remoteMcp: RemoteMcp }>(
        `/tools/remote-mcps/${segment(id)}`,
        body,
      ),
    delete: (id: string) =>
      remove<Deleted>(`/tools/remote-mcps/${segment(id)}`),
  },
  plugins: {
    list: () => api<{ plugins: Plugin[] }>('/tools/plugins'),
    update: (
      id: string,
      body: Partial<Pick<Plugin, 'enabled' | 'configJson'>>,
    ) => patch<{ plugin: Plugin }>(`/tools/plugins/${segment(id)}`, body),
  },
  webSearch: {
    list: () => api<{ providers: WebSearchProvider[] }>('/tools/web-search'),
    update: (
      id: string,
      body: Partial<Pick<WebSearchProvider, 'active' | 'endpoint'>>,
    ) =>
      patch<{ providers: WebSearchProvider[] }>(
        `/tools/web-search/${segment(id)}`,
        body,
      ),
  },
  auditLogs: () => api<{ logs: AuditLog[] }>('/audit-logs'),
  connectors: {
    list: () => api<{ connectors: Connector[] }>('/connectors'),
    create: (body: { name: string }) =>
      post<{ connector: Connector; pairingToken: string }>('/connectors', body),
    delete: (id: string) => remove<Deleted>(`/connectors/${segment(id)}`),
  },
  sandboxes: {
    list: () => api<{ sandboxes: SandboxStatus[] }>('/sandboxes'),
    start: (harness: HarnessType, agentId?: string) =>
      post<{
        sandbox: { harness: HarnessType; status: 'running'; name: string };
      }>(`/sandboxes/${harness}/start`, { agentId }),
    stop: (harness: HarnessType) =>
      post<{ sandbox: { harness: HarnessType; status: 'stopped' } }>(
        `/sandboxes/${harness}/stop`,
      ),
    login: (harness: HarnessType, apiKey?: string) =>
      post<SandboxLogin>(`/sandboxes/${harness}/login`, { apiKey }),
  },
  bearerTokens: {
    list: () => api<{ tokens: BearerToken[] }>('/settings/tokens'),
    create: (body: { agentProfileId: string; label: string }) =>
      post<{ token: BearerToken; secret: string }>('/settings/tokens', body),
    delete: (id: string) => remove<Deleted>(`/settings/tokens/${segment(id)}`),
  },
  search: (query: string, signal?: AbortSignal) =>
    api<SearchResults>(`/search?${new URLSearchParams({ q: query })}`, {
      signal,
    }),
  mcp: {
    async request(token: string, body: McpRequest, sessionId?: string) {
      const headers = mcpHeaders(token, sessionId);
      headers.set('Content-Type', 'application/json');
      const response = await fetch('/api/mcp', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      const reply = response.headers
        .get('Content-Type')
        ?.includes('application/json')
        ? ((await response.json()) as McpReply)
        : null;
      if (!response.ok && !reply)
        throw new Error(`MCP request failed (${response.status})`);
      return { reply, sessionId: response.headers.get('Mcp-Session-Id') };
    },
    async close(token: string, sessionId: string) {
      const response = await fetch('/api/mcp', {
        method: 'DELETE',
        headers: mcpHeaders(token, sessionId),
      });
      if (!response.ok)
        throw new Error(`MCP session close failed (${response.status})`);
    },
  },
  events: subscribeToEvents,
};

type MessageEvents = {
  text_delta: { delta: string };
  thinking_delta: { type: 'thinking_delta'; text: string };
  tool_call_start: {
    type: 'tool_call_start';
    id: string;
    data: Record<string, unknown>;
  };
  tool_call_result: {
    type: 'tool_call_result';
    id: string;
    data: Record<string, unknown>;
  };
  approval_required: { type: 'approval_required'; id: string; data: unknown };
  approval_resolved: { type: 'approval_resolved'; id: string; data: unknown };
  handoff_started: { type: 'handoff_started'; data?: unknown };
  handoff_completed: { type: 'handoff_completed'; data?: unknown };
  done: { message: Message };
  error: { error: string };
};

type EventArgs<Events> = {
  [Name in keyof Events]: [event: Name, data: Events[Name]];
}[keyof Events];

type WorkspaceEvents = {
  connected: { ts: number };
  handoff: { sessionId: string; from: string; to: string; tier: string };
  'sandbox:status': { harness: HarnessType; status: 'running' | 'stopped' };
  'approval:created': ApprovalRequest;
  'approval:resolved':
    | { id: string; status: ApprovalDecision }
    | (ApprovalRequest & { choice: ApprovalDecision | 'expired' });
};

function subscribeToEvents<Name extends keyof WorkspaceEvents>(
  name: Name,
  onEvent: (data: WorkspaceEvents[Name]) => void,
) {
  const source = new EventSource('/api/events');
  source.addEventListener(name, (event: MessageEvent<string>) => {
    onEvent(JSON.parse(event.data) as WorkspaceEvents[Name]);
  });
  return () => source.close();
}

export async function streamMessage(
  id: string,
  content: string,
  onEvent: (...args: EventArgs<MessageEvents>) => void,
) {
  const response = await fetch(`/api${sessionPath(id)}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ content }),
  });
  if (!response.ok || !response.body)
    throw new Error(`Message failed (${response.status})`);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  function dispatch(block: string) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (!data.length) return;

    const payload: unknown = JSON.parse(data.join('\n'));
    if (event === 'tool_call_start' || event === 'tool_call_result') {
      const { id, data } = payload as { id: string; data: unknown };
      const details =
        data && typeof data === 'object' && !Array.isArray(data)
          ? (data as Record<string, unknown>)
          : { value: data };
      if (event === 'tool_call_start')
        onEvent(event, { type: event, id, data: details });
      else onEvent(event, { type: event, id, data: details });
      return;
    }
    onEvent(...([event, payload] as EventArgs<MessageEvents>));
    if (event === 'error')
      throw new Error((payload as MessageEvents['error']).error);
  }

  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      for (let boundary; (boundary = /\r?\n\r?\n/.exec(buffer));) {
        dispatch(buffer.slice(0, boundary.index));
        buffer = buffer.slice(boundary.index + boundary[0].length);
      }
      if (done) break;
    }
    if (buffer.trim()) dispatch(buffer);
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}
