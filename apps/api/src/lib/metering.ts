export const RATE_MICROS_PER_TOKEN = 2; // Simulated price, shared by admission and accounting.

/** Raw Ollama prompts avoid unbounded model-specific templates. Allow room for special tokens. */
export function promptTokenBound(prompt: string, provider: string) {
  const bytes = Buffer.byteLength(prompt, "utf8");
  return provider === "mock" ? bytes : bytes + 8;
}

export function reportedUsage(usage: { prompt_tokens?: number; completion_tokens?: number } | undefined) {
  const prompt = usage?.prompt_tokens;
  const completion = usage?.completion_tokens;
  if (typeof prompt !== "number" || !Number.isSafeInteger(prompt) || prompt <= 0 ||
      typeof completion !== "number" || !Number.isSafeInteger(completion) || completion < 0) return undefined;
  return { promptTokens: prompt, completionTokens: completion };
}
