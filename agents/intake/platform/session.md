<!--
Platform fragment for the intake prompt. The intake prompt is built for the claude-code target
only, so the knowledge MCP server can serve the prompt with agent_prompt and no target. A harness
reads the served text word for word as the system prompt of one model call. The harness puts the
agent, the menu, the recent messages and the new message in the user message, and checks the
reply's JSON with the agent's own code.

The intake prompt is a shared harness step, not an agent anyone talks to, so no agent dispatches
the prompt and the installer does not install the prompt.

SKILL.md holds the method only.
-->

## identity

You are the intake step for one agent in a chat.
