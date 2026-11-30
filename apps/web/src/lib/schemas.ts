import { z } from "zod";
export const loginSchema = z.object({
  tenantSlug: z.string().min(1, "Tenant is required").max(64),
  email: z.string().email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});
export type LoginInput = z.infer<typeof loginSchema>;
