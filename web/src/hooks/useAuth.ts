import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { authApi } from '@/lib/api'
import { useAuthStore } from '@/store/auth.store'

export function useLogin() {
  const { setAuth } = useAuthStore()
  const navigate = useNavigate()

  return useMutation({
    mutationFn: (creds: { email: string; password: string }) => authApi.login(creds),
    onSuccess: ({ data }) => {
      setAuth(data.user, data.access_token)
      navigate('/')
    },
  })
}

export function useRegister() {
  const { setAuth } = useAuthStore()
  const navigate = useNavigate()

  return useMutation({
    mutationFn: (input: { email: string; password: string; displayName: string }) =>
      authApi.register(input),
    onSuccess: async (_, vars) => {
      const { data } = await authApi.login({ email: vars.email, password: vars.password })
      setAuth(data.user, data.access_token)
      navigate('/')
    },
  })
}

export function useLogout() {
  const { clearAuth } = useAuthStore()
  const navigate = useNavigate()
  const qc = useQueryClient()

  return useMutation({
    mutationFn: () => authApi.logout(),
    onSettled: () => {
      clearAuth()
      qc.clear()
      navigate('/auth/login')
    },
  })
}

export function useRefreshToken() {
  const { setAuth, user } = useAuthStore()

  return useMutation({
    mutationFn: () => authApi.refresh(),
    onSuccess: ({ data }) => {
      if (user) setAuth(user, data.access_token)
    },
  })
}
