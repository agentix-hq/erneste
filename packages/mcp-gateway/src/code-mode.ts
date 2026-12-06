export type ToolInvoker = (
  toolName: string,
  args: Record<string, unknown>,
) => Promise<unknown>;

function createToolsProxy(invoke: ToolInvoker): Record<string, any> {
  return new Proxy(
    {},
    {
      get(_target, namespace: string) {
        return new Proxy(
          {},
          {
            get(_nsTarget, method: string) {
              return (args: Record<string, unknown> = {}) =>
                invoke(`${namespace}.${method}`, args);
            },
          },
        );
      },
    },
  );
}

/**
 * Execute a multi-tool JS snippet with injected `tools.<ns>.<tool>(args)` and
 * `callTool(name, args)` helpers, enforcing a strict timeout.
 * Every nested tool call is routed through `invoke` (Permission Layer enforced).
 */
export async function runCodeMode(
  code: string,
  invoke: ToolInvoker,
  timeoutMs = 10_000,
): Promise<unknown> {
  const tools = createToolsProxy(invoke);
  const callTool = (name: string, args: Record<string, unknown> = {}) =>
    invoke(name, args);

  // Shadow host globals inside the snippet scope
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const fn = new AsyncFunction(
    'tools',
    'callTool',
    'process',
    'Bun',
    'fetch',
    'require',
    'globalThis',
    `"use strict";\n${code}`,
  );

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(tools, callTool, undefined, undefined, undefined, undefined, undefined),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Code Mode timed out after ${timeoutMs}ms`)),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
