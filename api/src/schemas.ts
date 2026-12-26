import { z } from '@hono/zod-openapi';

/** 空のオブジェクトは、入れ物が無いのと同じ扱いにする（Rails の params.require） */
const wrapped = <T extends z.ZodRawShape>(shape: T) =>
  z
    .object(shape)
    .refine((value) => Object.keys(value).length > 0, 'パラメータが空です');

// 値の検証は services で行う（文言と順番を Rails に合わせるため）。ここでは型だけを見る
const text = (example: string) =>
  z
    .string()
    .nullish()
    .transform((v) => v ?? undefined)
    .openapi({
      type: 'string',
      example,
    });

export const UserSchema = z
  .object({
    id: z.number().int().openapi({ example: 1 }),
    email: z.string().openapi({ example: 'user@example.com' }),
    name: z.string().openapi({ example: 'ユーザー太朗' }),
    role: z.number().int().openapi({ example: 0 }),
  })
  .openapi('User');

export const DiagnosisSchema = z
  .object({
    id: z.number().int().nullable(),
    diagnosed_at: z.string().openapi({ example: '2026-12-26T06:34:17Z' }),
    image_url: z.string(),
    weed_name: z.string(),
    weed_description: z.string(),
    soil_type: z.number().int(),
    soil_drainage: z.string(),
    soil_fertility: z.string(),
    soil_description: z.string(),
    recommended_vegetable: z.string(),
    vegetable_difficulty: z.string(),
    vegetable_season: z.array(z.string()),
    vegetable_description: z.string(),
    vegetable_image_url: z.string(),
    result: z.string(),
  })
  .openapi('Diagnosis');

export const LoginBody = z.object({
  user: wrapped({
    email: text('test@example.com'),
    password: text('password123'),
  }),
});

export const SignUpBody = z.object({
  user: wrapped({
    email: text('test@example.com'),
    password: text('password123'),
    password_confirmation: text('password123'),
    name: text('test'),
  }),
});

export const UpdateProfileBody = z.object({
  user: wrapped({
    name: text('新しいユーザー名'),
    email: text('new@example.com'),
    password: text('new_password_123'),
    password_confirmation: text('new_password_123'),
    current_password: text('current_password_123'),
  }),
});

export const FeedbackBody = z.object({
  feedback: wrapped({
    diagnosis_id: z.union([z.number(), z.string()]).optional(),
    rating: z.union([z.number(), z.string()]).optional(),
    feedback_text: text('わかりやすかった'),
  }),
});

export const ResetRequestBody = z.object({ email: text('user@example.com') });

export const VerifyTokenBody = z.object({
  email: text('user@example.com'),
  token: text('abc123reset_token_here'),
});

export const ResetPasswordBody = VerifyTokenBody.extend({
  password: text('password123'),
  password_confirmation: text('password123'),
});

export const IdParam = z.object({ id: z.string().openapi({ example: '1' }) });

export const ErrorSchema = z.object({ error: z.string() });
export const MessageSchema = z.object({ message: z.string() });
export const StatusMessageSchema = z.object({
  status: z.number().int(),
  message: z.string(),
});
export const ErrorsSchema = z.object({ errors: z.array(z.string()) });
