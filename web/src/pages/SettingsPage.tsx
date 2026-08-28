import { useState } from 'react'
import { useProfile, useUpdateProfile } from '@/hooks/useProfile'
import { useAuthStore } from '@/store/auth.store'
import { useLogout } from '@/hooks/useAuth'
import { ThemeToggle } from '@/components/ui/ThemeToggle'
import { Card, CardHeader, CardTitle, CardBody } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Badge } from '@/components/ui/Badge'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import {
  UserCircleIcon,
  SwatchIcon,
  CloudArrowUpIcon,
  CreditCardIcon,
  TrashIcon,
  ArrowDownTrayIcon,
  CheckIcon,
} from '@heroicons/react/24/outline'

// ── Section wrapper ───────────────────────────────────────────────────────────

function Section({ icon: Icon, title, children }: {
  icon: typeof UserCircleIcon
  title: string
  children: React.ReactNode
}) {
  return (
    <Card variant="elevated" padding="none">
      <div className="px-4 pt-4 pb-3 border-b border-[--color-border] flex items-center gap-2">
        <Icon className="w-4 h-4 text-[--color-brand-light]" aria-hidden="true" />
        <CardTitle>{title}</CardTitle>
      </div>
      <div className="px-4 py-4">{children}</div>
    </Card>
  )
}

// ── Storage usage bar ─────────────────────────────────────────────────────────

function StorageBar() {
  const estimate = (() => {
    try {
      // Approximate localStorage usage
      let total = 0
      for (const key of Object.keys(localStorage)) {
        total += (localStorage.getItem(key)?.length ?? 0) * 2 // UTF-16
      }
      return total
    } catch { return 0 }
  })()

  const limitBytes = 5 * 1024 * 1024  // 5 MB typical limit
  const pct = Math.min(100, Math.round((estimate / limitBytes) * 100))
  const usedKB = Math.round(estimate / 1024)
  const isWarning = pct >= 80

  return (
    <div className="space-y-2">
      <div className="flex justify-between text-[length:var(--font-size-xs)] text-[--color-text-muted]">
        <span>{usedKB} KB used</span>
        <span className={isWarning ? 'text-[--color-warning]' : ''}>{pct}% of 5 MB</span>
      </div>
      <div className="w-full h-2 bg-[--color-surface-3] rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${isWarning ? 'bg-[--color-warning]' : 'bg-[--color-brand]'}`}
          style={{ width: `${Math.max(pct, 1)}%` }}
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Storage ${pct}% used`}
        />
      </div>
      {isWarning && (
        <p className="text-[length:var(--font-size-xs)] text-[--color-warning]">
          Storage is nearly full. Consider exporting and deleting old thoughts.
        </p>
      )}
    </div>
  )
}

// ── Main ──────────────────────────────────────────────────────────────────────

export function SettingsPage() {
  const { user } = useAuthStore()
  const { data: profile, isLoading } = useProfile()
  const updateProfile = useUpdateProfile()
  const logout = useLogout()
  const { toast } = useToast()

  const [editingName, setEditingName] = useState(false)
  const [displayName, setDisplayName] = useState('')
  const [nameError, setNameError] = useState('')
  const [exportFormat, setExportFormat] = useState<'json' | 'csv'>('json')
  const [exporting, setExporting] = useState(false)

  const isPro = user?.tier === 'pro' || user?.tier === 'enterprise'

  const handleExport = async () => {
    setExporting(true)
    try {
      const res = await api.get(`/user/export?format=${exportFormat}`, { responseType: 'blob' })
      const mimeType = exportFormat === 'csv' ? 'text/csv' : 'application/json'
      const blob = new Blob([res.data as BlobPart], { type: mimeType })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `thoughtflow-export-${new Date().toISOString().slice(0, 10)}.${exportFormat}`
      a.click()
      URL.revokeObjectURL(url)
      toast(`Export downloaded as ${exportFormat.toUpperCase()}`, 'success')
    } catch {
      toast('Export failed — please try again', 'error')
    } finally {
      setExporting(false)
    }
  }

  const handleSaveName = async () => {
    if (!displayName.trim()) { setNameError('Name cannot be empty'); return }
    if (displayName.trim().length > 100) { setNameError('Name is too long'); return }
    setNameError('')
    try {
      await updateProfile.mutateAsync(displayName.trim())
      setEditingName(false)
      toast('Display name updated', 'success')
    } catch {
      toast('Failed to update name', 'error')
    }
  }

  const startEdit = () => {
    setDisplayName(profile?.display_name ?? user?.display_name ?? '')
    setNameError('')
    setEditingName(true)
  }

  return (
    <div className="max-w-lg mx-auto px-4 py-6 space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[--color-text-primary]" style={{ fontFamily: 'var(--font-heading)' }}>
          Settings
        </h1>
        <p className="text-[length:var(--font-size-sm)] text-[--color-text-muted] mt-0.5">
          Manage your profile and preferences
        </p>
      </div>

      {/* Profile */}
      <Section icon={UserCircleIcon} title="Profile">
        {isLoading ? (
          <div className="space-y-2 animate-pulse">
            <div className="h-4 bg-[--color-surface-3] rounded w-1/3" />
            <div className="h-8 bg-[--color-surface-3] rounded w-full" />
          </div>
        ) : (
          <div className="space-y-4">
            {/* Avatar + name */}
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-[--color-brand]/20 border border-[--color-brand]/30 flex items-center justify-center shrink-0">
                <span className="text-lg font-bold text-[--color-brand-light]" style={{ fontFamily: 'var(--font-heading)' }}>
                  {(profile?.display_name ?? user?.display_name ?? '?')[0].toUpperCase()}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-[--color-text-primary] truncate">
                  {profile?.display_name ?? user?.display_name}
                </p>
                <p className="text-[length:var(--font-size-xs)] text-[--color-text-muted] truncate">
                  {profile?.email ?? user?.email}
                </p>
              </div>
              {!editingName && (
                <Button variant="ghost" size="sm" onClick={startEdit}>Edit</Button>
              )}
            </div>

            {/* Inline edit */}
            {editingName && (
              <div className="space-y-2">
                <Input
                  label="Display name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  error={nameError}
                  autoFocus
                  maxLength={100}
                />
                <Input
                  label="Email"
                  value={profile?.email ?? user?.email ?? ''}
                  disabled
                  hint="Email changes require re-verification (coming soon)"
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    loading={updateProfile.isPending}
                    onClick={handleSaveName}
                    className="flex-1"
                  >
                    <CheckIcon className="w-4 h-4" /> Save
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setEditingName(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {/* Stats */}
            {profile?.stats && (
              <div className="flex gap-3 pt-1">
                <div className="flex-1 text-center py-2 bg-[--color-surface-2] rounded-[--radius-lg]">
                  <p className="text-lg font-bold text-[--color-text-primary]" style={{ fontFamily: 'var(--font-heading)' }}>
                    {profile.stats.thought_count}
                  </p>
                  <p className="text-[10px] text-[--color-text-muted]">Thoughts</p>
                </div>
                <div className="flex-1 text-center py-2 bg-[--color-surface-2] rounded-[--radius-lg]">
                  <p className="text-lg font-bold text-[--color-text-primary]" style={{ fontFamily: 'var(--font-heading)' }}>
                    {profile.stats.action_item_count}
                  </p>
                  <p className="text-[10px] text-[--color-text-muted]">Actions</p>
                </div>
                <div className="flex-1 text-center py-2 bg-[--color-surface-2] rounded-[--radius-lg]">
                  <p className="text-sm font-semibold text-[--color-text-primary] capitalize">
                    {profile.tier}
                  </p>
                  <p className="text-[10px] text-[--color-text-muted]">Tier</p>
                </div>
              </div>
            )}
          </div>
        )}
      </Section>

      {/* Appearance */}
      <Section icon={SwatchIcon} title="Appearance">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[length:var(--font-size-sm)] text-[--color-text-primary] font-medium">Theme</p>
            <p className="text-[length:var(--font-size-xs)] text-[--color-text-muted]">Toggle between dark and light mode</p>
          </div>
          <ThemeToggle />
        </div>
      </Section>

      {/* Sync */}
      <Section icon={CloudArrowUpIcon} title="Sync">
        {isPro ? (
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[length:var(--font-size-sm)] text-[--color-text-primary] font-medium">Cloud sync</p>
              <p className="text-[length:var(--font-size-xs)] text-[--color-text-muted]">Sync thoughts across devices in real time</p>
            </div>
            <Badge variant="success" dot>Active</Badge>
          </div>
        ) : (
          <div className="flex items-start gap-3">
            <CloudArrowUpIcon className="w-8 h-8 text-[--color-text-muted] shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1">
              <p className="text-[length:var(--font-size-sm)] text-[--color-text-primary] font-medium">Upgrade to Pro for sync</p>
              <p className="text-[length:var(--font-size-xs)] text-[--color-text-muted] mt-0.5">
                Pro users get real-time sync across all devices, AI categorization, and priority support.
              </p>
              <Button variant="primary" size="sm" className="mt-3">Upgrade to Pro</Button>
            </div>
          </div>
        )}
      </Section>

      {/* Subscription */}
      <Section icon={CreditCardIcon} title="Subscription">
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <p className="text-[length:var(--font-size-sm)] font-semibold text-[--color-text-primary] capitalize">
                {user?.tier ?? 'free'} plan
              </p>
              <Badge variant={isPro ? 'brand' : 'default'} size="sm">
                {isPro ? 'Active' : 'Free'}
              </Badge>
            </div>
            <p className="text-[length:var(--font-size-xs)] text-[--color-text-muted] mt-0.5">
              {isPro
                ? 'All features unlocked — AI categorization, sync, priority support'
                : 'Basic features only — upgrade for AI and sync'}
            </p>
          </div>
          {!isPro && (
            <Button variant="primary" size="sm">Upgrade</Button>
          )}
        </div>
      </Section>

      {/* Data */}
      <Section icon={ArrowDownTrayIcon} title="Data">
        <div className="space-y-4">
          <StorageBar />

          <div className="space-y-2 pt-1">
            {/* Format selector + export button */}
            <div className="flex items-center gap-2">
              <div className="flex rounded-[--radius-md] overflow-hidden border border-[--color-border] shrink-0">
                {(['json', 'csv'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    onClick={() => setExportFormat(fmt)}
                    className={`px-3 py-1 text-[length:var(--font-size-xs)] font-medium uppercase transition ${
                      exportFormat === fmt
                        ? 'bg-[--color-brand] text-white'
                        : 'bg-[--color-surface-2] text-[--color-text-muted] hover:bg-[--color-surface-3]'
                    }`}
                    aria-pressed={exportFormat === fmt}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
              <button
                onClick={handleExport}
                disabled={exporting}
                className="flex-1 flex items-center gap-3 px-3 py-2.5 rounded-[--radius-lg] bg-[--color-surface-2] hover:bg-[--color-surface-3] disabled:opacity-50 disabled:cursor-not-allowed transition text-left min-h-[44px]"
                aria-label={`Export data as ${exportFormat.toUpperCase()}`}
              >
                <ArrowDownTrayIcon className="w-4 h-4 text-[--color-text-muted] shrink-0" aria-hidden="true" />
                <div>
                  <p className="text-[length:var(--font-size-sm)] text-[--color-text-primary]">
                    {exporting ? 'Exporting…' : `Export as ${exportFormat.toUpperCase()}`}
                  </p>
                  <p className="text-[10px] text-[--color-text-muted]">Download all thoughts and actions</p>
                </div>
              </button>
            </div>

            <button
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-[--radius-lg] bg-[--color-error-bg] hover:bg-red-900/30 transition text-left border border-[--color-error]/20 min-h-[44px]"
              aria-label="Delete account"
            >
              <TrashIcon className="w-4 h-4 text-[--color-error] shrink-0" aria-hidden="true" />
              <div>
                <p className="text-[length:var(--font-size-sm)] text-[--color-error]">Delete account</p>
                <p className="text-[10px] text-[--color-text-muted]">Permanently delete all data — cannot be undone</p>
              </div>
            </button>
          </div>
        </div>
      </Section>

      {/* Sign out */}
      <Button
        variant="secondary"
        fullWidth
        loading={logout.isPending}
        onClick={() => logout.mutate()}
      >
        Sign out
      </Button>

      <p className="text-center text-[10px] text-[--color-text-muted]">
        Member since {profile?.created_at
          ? new Date(profile.created_at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
          : '—'}
      </p>
    </div>
  )
}
