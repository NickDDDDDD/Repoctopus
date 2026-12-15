const toolIdentity = /^mcp:([a-zA-Z0-9][a-zA-Z0-9._-]*):[a-zA-Z0-9][a-zA-Z0-9._-]*$/u;

export function allowsMcpCall(capabilities: readonly string[], call: string): boolean {
  const match = toolIdentity.exec(call);
  return !!match && (capabilities.includes(`mcp:${match[1]}`) || capabilities.includes(call));
}

// Receipts contain only logical tool identities, never arguments or results.
export function assertMcpCalls(
  capabilities: readonly string[],
  calls: unknown,
  succeeded: boolean,
): void {
  if (calls === undefined) {
    if (succeeded && capabilities.some((name) => name.startsWith('mcp:'))) {
      throw new Error('MCP-enabled Work requires mcpCalls, including an empty list when unused');
    }
    return;
  }
  if (!Array.isArray(calls) || calls.length > 256) {
    throw new Error('mcpCalls must be an array of at most 256 tool identities');
  }
  for (const call of calls) {
    if (typeof call !== 'string' || !allowsMcpCall(capabilities, call)) {
      throw new Error('MCP tool call is invalid or outside the current Work scope');
    }
  }
}
