/** Keep the tool schema for post-tool history and let the provider router set reasoning. */
export function closeoutChatPayload(
  payload: Record<string, unknown>,
  messages: unknown[],
  tools: unknown,
): Record<string, unknown> {
  const rest = { ...payload };
  delete rest.vvReason;
  delete rest.vvUser;
  delete rest.reasoning_effort;
  delete rest.reasoning;
  delete rest.thinking;
  delete rest.enable_thinking;
  delete rest.chat_template_kwargs;
  return {
    ...rest,
    messages,
    stream: true,
    tools,
    tool_choice: "none",
    vvToolTurn: true,
  };
}
