"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, Bot, ClipboardCheck, User } from "lucide-react";

const NAV_ITEMS = [
  { href: "/courses", label: "Courses", icon: BookOpen },
  { href: "/tutor", label: "Tutor", icon: Bot },
  { href: "/practice", label: "Practice", icon: ClipboardCheck },
  { href: "/profile", label: "Profile", icon: User },
];

export function BottomNav() {
  const pathname = usePathname();

  if (pathname?.startsWith("/auth") || pathname === "/onboarding") {
    return null;
  }

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95 md:static md:mx-auto md:mt-6 md:max-w-5xl md:rounded-xl md:border"
    >
      <ul className="mx-auto grid max-w-5xl grid-cols-4">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active =
            pathname === href || (href !== "/" && pathname?.startsWith(`${href}/`));
          return (
            <li key={href}>
              <Link
                href={href}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-2 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "text-sky-700 dark:text-sky-400"
                    : "text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
