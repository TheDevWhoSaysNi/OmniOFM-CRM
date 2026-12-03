"use client"

import { useEffect, useState } from "react"
import { useTheme } from "next-themes"
import { Monitor, Moon, Sun } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

function useThemeChoice() {
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  return { theme: mounted ? theme : "system", setTheme, mounted }
}

export function ThemeMenuItems() {
  const { theme, setTheme } = useThemeChoice()
  return (
    <>
      <DropdownMenuItem onSelect={() => setTheme("light")}>
        <Sun /> Light {theme === "light" && <span className="ml-auto text-brand">•</span>}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setTheme("dark")}>
        <Moon /> Dark {theme === "dark" && <span className="ml-auto text-brand">•</span>}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => setTheme("system")}>
        <Monitor /> System {theme === "system" && <span className="ml-auto text-brand">•</span>}
      </DropdownMenuItem>
    </>
  )
}

export function ThemePicker() {
  const { theme, setTheme } = useThemeChoice()
  const options: [string, string][] = [["light", "Light"], ["dark", "Dark"], ["system", "System"]]
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(([value, label]) => (
        <Button
          key={value}
          size="sm"
          variant={theme === value ? "secondary" : "outline"}
          className="min-w-24"
          onClick={() => setTheme(value)}
        >
          {value === "light" ? <Sun className="size-4" /> : value === "dark" ? <Moon className="size-4" /> : <Monitor className="size-4" />}
          {label}
        </Button>
      ))}
    </div>
  )
}

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme } = useTheme()
  const { mounted } = useThemeChoice()
  const Icon = !mounted || resolvedTheme !== "dark" ? Sun : Moon

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={className} aria-label="Toggle theme">
          <Icon className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-36">
        <ThemeMenuItems />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
