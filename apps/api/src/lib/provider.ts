import { decrypt, prisma } from "./infra";
import { HttpError } from "../middleware/core";

export interface ResolvedProvider { provider: "ollama" | "mock"; model?: string; apiKey?: string; configId?: string }

/** Resolve a request against the tenant's own provider configuration: tenant-scoped (RLS + explicit filter), must be enabled, and its secret
 *  reference must belong to the same tenant. The decrypted secret is only ever placed in the signed internal request to the gateway. */
export async function resolveProvider(tenantId: string, opts: { providerConfigId?: string; provider?: "ollama" | "mock" }): Promise<ResolvedProvider> {
  if (!opts.providerConfigId) return { provider: opts.provider ?? "ollama" };
  const cfg = await prisma.providerConfig.findFirst({ where: { id: opts.providerConfigId, tenantId } });
  if (!cfg) throw new HttpError(404, "not_found", "Provider config not found");
  if (!cfg.enabled) throw new HttpError(409, "provider_disabled", "Provider config is disabled");
  let apiKey: string | undefined;
  if (cfg.secretId) {
    const sec = await prisma.secret.findFirst({ where: { id: cfg.secretId, tenantId } });
    if (!sec) throw new HttpError(409, "secret_unavailable", "The secret referenced by this provider config is not available");
    apiKey = decrypt(sec);
  }
  return { provider: cfg.provider as "ollama" | "mock", model: cfg.model, apiKey, configId: cfg.id };
}
