import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Layout } from '@/components/Layout'
import { RequireAuth } from '@/components/RequireAuth'
import { LoginPage } from '@/pages/auth/LoginPage'
import { RegisterPage } from '@/pages/auth/RegisterPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { CapturePage } from '@/pages/CapturePage'
import { SearchPage } from '@/pages/SearchPage'
import { ThoughtsPage } from '@/pages/ThoughtsPage'
import { ActionItemsPage } from '@/pages/ActionItemsPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { useAppStore } from '@/store/app.store'
import { ToastProvider } from '@/components/ui'
import { InstallBanner, UpdateBanner } from '@/components/PWABanners'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 2 },
  },
})

function OnlineStatusSync() {
  const setOnline = useAppStore((s) => s.setOnline)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [setOnline])
  return null
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
      <OnlineStatusSync />
      <InstallBanner />
      <UpdateBanner />
      <BrowserRouter>
        <Routes>
          {/* Public */}
          <Route path="/auth/login" element={<LoginPage />} />
          <Route path="/auth/register" element={<RegisterPage />} />

          {/* Protected */}
          <Route element={<RequireAuth />}>
            <Route element={<Layout />}>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/capture" element={<CapturePage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/thoughts" element={<ThoughtsPage />} />
              <Route path="/action-items" element={<ActionItemsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  )
}
