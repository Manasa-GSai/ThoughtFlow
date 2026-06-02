import { useAuthStore } from '@/store/auth.store'

export function SettingsPage() {
  const { user } = useAuthStore()

  return (
    <div className="max-w-lg mx-auto px-4 py-6 space-y-4">
      <h1 className="text-xl font-bold text-gray-100">Settings</h1>

      <div className="bg-[#1a1a24] border border-[#2e2e42] rounded-2xl p-4 space-y-3">
        <h2 className="text-sm font-semibold text-gray-300">Account</h2>
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-gray-500">Name</span>
            <span className="text-gray-200">{user?.display_name}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Email</span>
            <span className="text-gray-200">{user?.email}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Plan</span>
            <span className={`font-medium capitalize ${
              user?.tier === 'pro' ? 'text-indigo-400' :
              user?.tier === 'enterprise' ? 'text-amber-400' : 'text-gray-400'
            }`}>
              {user?.tier ?? 'free'}
            </span>
          </div>
        </div>
      </div>

      <div className="bg-[#1a1a24] border border-[#2e2e42] rounded-2xl p-4">
        <h2 className="text-sm font-semibold text-gray-300 mb-2">About</h2>
        <p className="text-xs text-gray-600 leading-relaxed">
          ThoughtFlow is a mobile-first personal intelligence system that captures, categorizes,
          and extracts action items from your thoughts using AI.
        </p>
        <p className="text-xs text-gray-700 mt-2">v0.1.0</p>
      </div>
    </div>
  )
}
