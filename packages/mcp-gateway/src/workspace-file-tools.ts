import { evaluatePolicy, type Decision, type ProfilePolicy } from './permissions';

export const WORKSPACE_FILE_OPERATIONS = [
  'read',
  'edit',
  'new',
  'delete',
  'batch',
  'searchFilename',
  'searchFileContents',
] as const;

export type WorkspaceFileToolOperation = (typeof WORKSPACE_FILE_OPERATIONS)[number];

const OP_SET = new Set<string>(WORKSPACE_FILE_OPERATIONS);

export function isWorkspaceFileOperation(value: unknown): value is WorkspaceFileToolOperation {
  return typeof value === 'string' && OP_SET.has(value);
}

export interface WorkspaceFileProvider {
  execute(sessionId: string, args: Record<string, unknown>): Promise<unknown>;
}

export const WORKSPACE_FILE_TOOL_SCHEMA = {
  name: 'workspace_file',
  description:
    'Read, edit, create (new), delete, or search files in the current chat session workspace.',
  inputSchema: {
    type: 'object',
    properties: {
      operationType: {
        type: 'string',
        enum: [...WORKSPACE_FILE_OPERATIONS],
        description:
          'Operation to perform: read, edit (search-and-replace), new (create file; fails if exists), delete, batch (atomic multi-file edit with commitMsg), searchFilename, or searchFileContents.',
      },
      workspaceId: {
        type: 'string',
        description:
          'Optional View workspace ID (viewId). When provided, operates on the View bare Git-tree draft ref (refs/drafts/<sessionId>) and returns instant bundle feedback on mutations.',
      },
      operations: {
        type: 'array',
        description:
          'Array of { operationType: "new"|"edit"|"delete", path, content?, oldText?, newText?, replaceAll? } for operationType="batch".',
        items: { type: 'object' },
      },
      commitMsg: {
        type: 'string',
        description:
          'Commit message for operationType="batch" (or optional commit message for single-file View mutations).',
      },
      path: {
        type: 'string',
        description:
          'Relative workspace path (required for read, edit, new, delete; optional directory prefix for searchFilename/searchFileContents).',
      },
      content: {
        type: 'string',
        description: 'Full UTF-8 file content (required for operationType="new").',
      },
      oldText: {
        type: 'string',
        description: 'Exact text to replace (required for operationType="edit").',
      },
      newText: {
        type: 'string',
        description: 'Replacement text (required for operationType="edit").',
      },
      replaceAll: {
        type: 'boolean',
        description: 'When true, replaces all occurrences of oldText during edit (default false).',
      },
      query: {
        type: 'string',
        description: 'Filename or text search query (required for searchFilename and searchFileContents).',
      },
      startLine: {
        type: 'integer',
        description: 'Optional 1-based start line for operationType="read".',
      },
      endLine: {
        type: 'integer',
        description: 'Optional 1-based inclusive end line for operationType="read".',
      },
    },
    required: ['operationType'],
  },
} as const;

export function resolveWorkspaceToolAuth(
  policy: ProfilePolicy,
  operation: WorkspaceFileToolOperation,
): { policy: ProfilePolicy; tool: string } {
  const opTool = `workspace_file:${operation}`;
  const sentinel = '__unset__' as Decision;
  if (evaluatePolicy({ rules: policy.rules, defaultDecision: sentinel }, opTool) !== sentinel) {
    return { policy: { rules: policy.rules, defaultDecision: 'allow' }, tool: opTool };
  }
  if (
    evaluatePolicy({ rules: policy.rules, defaultDecision: sentinel }, 'workspace_file') !==
    sentinel
  ) {
    return { policy: { rules: policy.rules, defaultDecision: 'allow' }, tool: 'workspace_file' };
  }
  return { policy: { rules: [], defaultDecision: 'allow' }, tool: opTool };
}
