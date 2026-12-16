import { clsx, type ClassValue } from 'clsx';

/** Conditional class names (shadcn-style helper; Tailwind conflicts are not merged). */
export const cn = (...inputs: ClassValue[]) => clsx(inputs);
