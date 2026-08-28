import axios from 'axios'

export const api = axios.create({
  baseURL: '/api',
  withCredentials: true,
})

// Token is read from the Zustand store (in-memory, not localStorage)
api.interceptors.request.use((config) => {
  // Lazy import to avoid circular dependency
  const { useAuthStore } = require('@/store/auth.store')
  const token: string | null = useAuthStore.getState().accessToken
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    if (err.response?.status === 401) {
      const { useAuthStore } = require('@/store/auth.store')
      useAuthStore.getState().clearAuth()
      window.location.href = '/auth/login'
    }
    return Promise.reject(err)
  }
)

// Auth
export const authApi = {
  register: (data: { email: string; password: string; displayName: string }) =>
    api.post('/auth/register', data),
  login: (data: { email: string; password: string }) =>
    api.post<{ access_token: string; user: User }>('/auth/login', data),
  logout: () => api.post('/auth/logout'),
  refresh: () => api.post<{ accessToken: string }>('/auth/refresh'),
}

// Search
export interface SearchResult {
  id: string
  raw_text: string
  category?: string
  status: string
  ai_confidence_score?: number
  created_at: string
  updated_at: string
  headline: string
  rank: number
  action_items: ActionItem[]
}

export const searchApi = {
  search: (q: string, cursor?: string) =>
    api.get<{ thoughts: SearchResult[]; nextCursor: string | null; query: string }>(
      '/thoughts/search',
      { params: { q, cursor, limit: 20 } }
    ),
}

// Thoughts
export const thoughtsApi = {
  list: (params?: { limit?: number; cursor?: string; category?: string }) =>
    api.get<{ thoughts: Thought[]; nextCursor?: string }>('/thoughts', { params }),
  get: (id: string) => api.get<Thought>(`/thoughts/${id}`),
  capture: (data: { text: string }) =>
    api.post<Thought>('/thoughts/capture', data),
  update: (id: string, data: Partial<Thought>) => api.put<Thought>(`/thoughts/${id}`, data),
  delete: (id: string) => api.delete(`/thoughts/${id}`),
  overrideCategory: (id: string, category: string) =>
    api.put<Thought>(`/thoughts/${id}/category`, { category }),
}

// Categories
export const categoriesApi = {
  list: () => api.get<{ categories: Category[] }>('/categories'),
  create: (data: { name: string; color?: string; sortOrder?: number }) =>
    api.post<Category>('/categories', data),
  update: (id: string, data: Partial<Category>) => api.put<Category>(`/categories/${id}`, data),
  delete: (id: string) => api.delete(`/categories/${id}`),
}

// Action Items
export const actionItemsApi = {
  list: (params?: {
    priority?: string
    completed?: boolean
    overdue?: boolean
    due_before?: string
    limit?: number
    cursor?: string
  }) => api.get<{ actionItems: ActionItem[]; nextCursor?: string }>('/action-items', { params }),
  update: (id: string, data: Partial<ActionItem>) =>
    api.put<ActionItem>(`/action-items/${id}`, data),
  complete: (id: string) => api.post<ActionItem>(`/action-items/${id}/complete`),
  uncomplete: (id: string) => api.post<ActionItem>(`/action-items/${id}/uncomplete`),
  delete: (id: string) => api.delete(`/action-items/${id}`),
}

// User Profile
export const userApi = {
  getProfile: () =>
    api.get<UserProfile>('/user/profile'),
  updateProfile: (data: { display_name: string }) =>
    api.put<UserProfile>('/user/profile', data),
  export: (format: 'json' | 'csv') =>
    api.get(`/user/export?format=${format}`, { responseType: 'blob' }),
}

// Types
export interface UserProfile {
  id: string
  email: string
  display_name: string
  tier: 'free' | 'pro' | 'enterprise'
  created_at: string
  stats: { thought_count: number; action_item_count: number }
}

export interface User {
  id: string
  email: string
  display_name: string
  tier: 'free' | 'pro' | 'enterprise'
}

export interface Thought {
  id: string
  raw_text: string
  category?: string
  status: 'pending' | 'transcribed' | 'categorized' | 'failed'
  ai_confidence_score?: number
  created_at: string
  updated_at: string
  action_items?: ActionItem[]
}

export interface Category {
  id: string
  name: string
  color: string
  sortOrder: number
}

export interface ActionItem {
  id: string
  thoughtId: string
  thoughtPreview?: string
  task: string
  priority: 'high' | 'medium' | 'low'
  due_date?: string
  completed: boolean
  completed_at?: string
  created_at: string
}
