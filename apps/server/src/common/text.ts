import { z } from 'zod'

export const withoutNul = (text: string) => text.replaceAll('\0', '')

export function requiredText(most: number, missing: string, tooLong: string) {
  return z
    .string()
    .transform((value) => withoutNul(value).trim())
    .pipe(z.string().min(1, missing).max(most, tooLong))
}
