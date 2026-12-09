import { z } from "zod";

// The first message is shown to the user as-is, so each reads as an instruction.
export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(8, "Password needs at least 8 characters").max(72, "Password can be at most 72 characters"),
  displayName: z.string().trim().min(1, "Choose a display name").max(60, "Display name can be at most 60 characters"),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(72),
});
