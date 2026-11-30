import { z } from "zod";

export const modelAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("final"), answer: z.string().max(2000) }),
  z.object({ action: z.literal("tool"), tool: z.string().max(60), args: z.record(z.string(), z.unknown()).default({}) }),
]);

/** Parse untrusted model output into a validated action, or null. Never throws. */
export function parseModelOutput(text: string): z.infer<typeof modelAction> | null {
  try {
    const a = text.indexOf("{"), b = text.lastIndexOf("}");
    if (a < 0 || b < a) return null;
    const p = modelAction.safeParse(JSON.parse(text.slice(a, b + 1)));
    return p.success ? p.data : null;
  } catch { return null; }
}

