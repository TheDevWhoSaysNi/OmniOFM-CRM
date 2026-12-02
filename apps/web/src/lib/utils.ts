import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const usd = (n: number) => "$" + n.toLocaleString("en-US")
export const initials = (s: string) => s.replace(/[^a-zA-Z ]/g, "").split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase() || "?"
