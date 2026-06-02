import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { userApi } from '@/lib/api'
import { useAuthStore } from '@/store/auth.store'

export function useProfile() {
  return useQuery({
    queryKey: ['profile'],
    queryFn: () => userApi.getProfile().then((r) => r.data),
    staleTime: 5 * 60_000,
  })
}

export function useUpdateProfile() {
  const qc = useQueryClient()
  const setUser = useAuthStore((s) => s.setUser)

  return useMutation({
    mutationFn: (display_name: string) => userApi.updateProfile({ display_name }).then((r) => r.data),
    onSuccess: (updated) => {
      qc.setQueryData(['profile'], updated)
      // Keep auth store display_name in sync
      setUser({
        id: updated.id,
        email: updated.email,
        display_name: updated.display_name,
        tier: updated.tier,
      })
    },
  })
}
