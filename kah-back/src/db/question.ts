import { z } from 'zod';

// Json alone cannot express an array length in Prisma; enforce it at the application boundary.
export const questionSchema = z.object({
  id: z.uuid(),
  topic: z.string().min(1),
  difficulty: z.string().min(1),
  questionTextKz: z.string().min(1),
  codeSnippet: z.string().nullable(),
  optionsKz: z.array(z.string().min(1)).length(4),
  correctIndex: z.number().int().min(0).max(3),
  explanationKz: z.string(),
});
export type Question = z.infer<typeof questionSchema>;
