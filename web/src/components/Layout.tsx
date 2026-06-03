import { NavLink, Outlet } from 'react-router-dom'
import { useAuthStore } from '@/store/auth.store'
import { useLogout } from '@/hooks/useAuth'
import { Badge, IconButton, ThemeToggle } from '@/components/ui'
import {
  HomeIcon,
  PencilSquareIcon,
  MagnifyingGlassIcon,
  ListBulletIcon,
  Cog6ToothIcon,
  ArrowRightOnRectangleIcon,
} from '@heroicons/react/24/outline'

const navItems = [
  { to: '/', icon: HomeIcon, label: 'Dashboard' },
  { to: '/capture', icon: PencilSquareIcon, label: 'Capture' },
  { to: '/search', icon: MagnifyingGlassIcon, label: 'Search' },
  { to: '/thoughts', icon: ListBulletIcon, label: 'Thoughts' },
  { to: '/settings', icon: Cog6ToothIcon, label: 'Settings' },
]

export function Layout() {
  const { user } = useAuthStore()
  const logout = useLogout()

  return (
    <div className="min-h-screen flex flex-col bg-[--color-bg-primary]">
      {/* Top bar */}
      <header className="border-b border-[--color-border] px-4 py-2 flex items-center justify-between sticky top-0 z-10 bg-[--color-bg-primary]/90 backdrop-blur-sm">
        <span
          className="text-[length:var(--font-size-lg)] font-semibold text-[--color-brand-light] tracking-tight"
          style={{ fontFamily: 'var(--font-heading)' }}
        >
          ThoughtFlow
        </span>

        <div className="flex items-center gap-2">
          <span className="text-[length:var(--font-size-xs)] text-[--color-text-muted] hidden sm:block">
            {user?.display_name ?? user?.email}
          </span>
          {user?.tier && user.tier !== 'free' && (
            <Badge variant="brand" size="sm">{user.tier}</Badge>
          )}
          <ThemeToggle />
          <IconButton
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
            aria-label="Sign out"
            variant="ghost"
            size="md"
          >
            <ArrowRightOnRectangleIcon />
          </IconButton>
        </div>
      </header>

      {/* Content */}
      <main className="flex-1 overflow-y-auto pb-24">
        <Outlet />
      </main>

      {/* Bottom nav */}
      <nav
        className="fixed bottom-0 inset-x-0 border-t border-[--color-border] bg-[--color-bg-primary]/95 backdrop-blur-sm flex"
        aria-label="Main navigation"
      >
        {navItems.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            aria-label={label}
            className={({ isActive }) =>
              `flex-1 flex flex-col items-center py-3 gap-1 text-[length:var(--font-size-xs)] transition min-h-[56px] ${
                isActive
                  ? 'text-[--color-brand-light]'
                  : 'text-[--color-text-muted] hover:text-[--color-text-secondary]'
              }`
            }
          >
            <Icon className="w-6 h-6" aria-hidden="true" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
