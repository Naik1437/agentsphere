import { describe, expect, it } from "vitest";
import { loginSchema } from "./schemas";
describe("loginSchema", () => {
  it("accepts valid input", () => expect(loginSchema.safeParse({ tenantSlug: "acme", email: "a@b.co", password: "x" }).success).toBe(true));
  it("rejects bad email", () => expect(loginSchema.safeParse({ tenantSlug: "acme", email: "nope", password: "x" }).success).toBe(false));
});
