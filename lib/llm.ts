import Anthropic from "@anthropic-ai/sdk";
import { MODELS, PRICING } from "./config";
import type { ToolDef } from "./tools";
import type { Message, ToolCall } from "./types";

export interface LLMResult { text: string; toolCalls: ToolCall[]; raw?: unknown; model: string; costUsd: number }
export interface LLMRequest { system: string; context: string; history: Message[]; tools: ToolDef[] }

export const cost = (model: string, inTok: number, outTok: number) => {
  const [i, o] = PRICING[model] ?? [0, 0];
  return (inTok * i + outTok * o) / 1e6;
};

function toAnthropic(history: Message[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  const push = (role: "user" | "assistant", blocks: Anthropic.ContentBlockParam[]) => {
    const last = out[out.length - 1];
    if (last && last.role === role && Array.isArray(last.content)) (last.content as Anthropic.ContentBlockParam[]).push(...blocks);
    else out.push({ role, content: blocks });
  };
  for (const m of history) {
    if (m.role === "user") push("user", [{ type: "text", text: m.content || "(no text)" }]);
    else if (m.role === "assistant") {
      if (Array.isArray(m.raw) && m.model?.startsWith("claude")) push("assistant", m.raw as Anthropic.ContentBlockParam[]);
      else {
        const blocks: Anthropic.ContentBlockParam[] = [];
        if (m.content) blocks.push({ type: "text", text: m.content });
        for (const c of m.tool_calls ?? []) blocks.push({ type: "tool_use", id: c.id, name: c.name, input: c.input });
        if (blocks.length) push("assistant", blocks);
      }
    } else if (m.role === "tool") {
      push("user", [{ type: "tool_result", tool_use_id: m.tool_call_id!, content: JSON.stringify(m.tool_result) }]);
    }
  }
  if (!out.length || out[0].role === "assistant") out.unshift({ role: "user", content: "(customer opened the chat)" });
  return out;
}

export async function callClaude(key: string, req: LLMRequest, model = MODELS.agent): Promise<LLMResult> {
  const client = new Anthropic({ apiKey: key, maxRetries: 1, timeout: 45_000 });
  const res = await client.messages.create({
    model,
    max_tokens: 4000,
    output_config: { effort: "low" },
    system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }, { type: "text", text: req.context }],
    tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters as Anthropic.Tool.InputSchema })),
    messages: toAnthropic(req.history),
  });
  if (res.stop_reason === "refusal") throw new Error("claude_refusal");
  let text = "";
  const toolCalls: ToolCall[] = [];
  for (const b of res.content) {
    if (b.type === "text") text += b.text;
    if (b.type === "tool_use") toolCalls.push({ id: b.id, name: b.name, input: b.input as Record<string, unknown> });
  }
  return { text: text.trim(), toolCalls, raw: res.content, model, costUsd: cost(model, res.usage.input_tokens, res.usage.output_tokens) };
}

type GPart = { text?: string; functionCall?: { name: string; args: Record<string, unknown> }; functionResponse?: { name: string; response: Record<string, unknown> } };

export async function callGemini(key: string, req: LLMRequest, model = MODELS.fallback): Promise<LLMResult> {
  const contents: { role: "user" | "model"; parts: GPart[] }[] = [];
  const push = (role: "user" | "model", parts: GPart[]) => {
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  };
  for (const m of req.history) {
    if (m.role === "user") push("user", [{ text: m.content || "(no text)" }]);
    else if (m.role === "assistant") {
      const parts: GPart[] = [];
      if (m.content) parts.push({ text: m.content });
      for (const c of m.tool_calls ?? []) parts.push({ functionCall: { name: c.name, args: c.input } });
      if (parts.length) push("model", parts);
    } else if (m.role === "tool") push("user", [{ functionResponse: { name: m.tool_name!, response: { result: m.tool_result } } }]);
  }
  if (!contents.length || contents[0].role === "model") contents.unshift({ role: "user", parts: [{ text: "(customer opened the chat)" }] });

  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    signal: AbortSignal.timeout(45_000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: `${req.system}\n\n${req.context}` }] },
      contents,
      tools: [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, ...(Object.keys(t.parameters.properties).length ? { parameters: t.parameters } : {}) })) }],
    }),
  });
  if (!r.ok) throw new Error(`gemini_${r.status}`);
  const j = await r.json();
  const parts: GPart[] = j.candidates?.[0]?.content?.parts ?? [];
  const toolCalls = parts.filter((p) => p.functionCall).map((p) => ({ id: `g_${crypto.randomUUID().slice(0, 8)}`, name: p.functionCall!.name, input: p.functionCall!.args ?? {} }));
  const text = parts.map((p) => p.text ?? "").join("").trim();
  const u = j.usageMetadata ?? {};
  return { text, toolCalls, model, costUsd: cost(model, u.promptTokenCount ?? 0, u.candidatesTokenCount ?? 0) };
}

export async function complete(key: string, system: string, user: string, model = MODELS.helper) {
  const client = new Anthropic({ apiKey: key, maxRetries: 1, timeout: 45_000 });
  const res = await client.messages.create({
    model, max_tokens: 2000, output_config: { effort: "low" },
    system, messages: [{ role: "user", content: user }],
  });
  const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  return { text, costUsd: cost(model, res.usage.input_tokens, res.usage.output_tokens) };
}
