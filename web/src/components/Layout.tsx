import { NavLink, Outlet } from 'react-router-dom'
import { useAuthStore } from '@/store/auth.store'
import { useLogout } from '@/hooks/useAuth'
import {
  PencilSquareIcon,
  ListBulletIcon,
  CheckCircleIcon,
  Cog6ToothIcon,
  ArrowRightOnRectangleIcon,
} from '@heroicons/react/24/outline'

const navItems = [
  { to: '/', icon: PencilSquareIcon, label: 'Capture' },
  { to: '/thoughts', icon: ListBulletIcon, label: 'Thoughts' },
  { to: '/action-items', icon: CheckCircleIcon, label: 'Actions' },
  { to: '/settings', icon: Cog6ToothIcon, label: 'Settings' },
]

export function Layout() {
  const { user } = useAuthStore()
  const logout = useLogout()

  return (
    <div className="min-h-screen flex flex-col bg-[#0f0f13]">
      {/* Top bar */}
      <header className="border-b border-[#2e2e42] px-4 py-3 flex items-center justify-between">
        <span className="text-lg font-semibold text-indigo-400 tracking-tight">ThoughtFlow</span>
        <div className="flex items-center gap-3">
          <span className="text-xs text-gray-500">{user?.display_name ?? user?.email}</span>
          {user?.tier !== 'free' && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-medium uppercase">
              {user?.tier}
            </span>
          )}
          <button onClick={() => logout.mutate()} disabled={logout.isPending} className="text-gray-500 hover:text-gray-300 transition">
            <ArrowRightOnRectangleIcon className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Content */}
      <main className="flex-1 overflow-y-auto pb-20">
        <Outlet />
      </main>

      {/* Bottom nav */}
      <nav className="fixed bottom-0 inset-x-0 border-t border-[#2e2e42] bg-[#0f0f13] flex">
        {navItems.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex-1 flex flex-col items-center py-3 gap-1 text-xs transition ${
                isActive ? 'text-indigo-400' : 'text-gray-500 hover:text-gray-300'
              }`
            }
          >
            <Icon className="w-6 h-6" />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
