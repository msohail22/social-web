import { compressImage } from '../images'
import { apiRequest, API_BASE_URL } from './client'

export type Author = { name: string; username: string }
export type Post = {
  id: string; content: string; tags: string[]; createdAt: string; author: Author
  likeCount: number; commentCount: number; likedByMe: boolean; imageIds: string[]; bookmarkedByMe: boolean
}
export type Comment = { id: string; content: string; createdAt: string; author: Author }
export type SuggestedProfile = Profile & { recommendationReason: { type: 'mutual_followers' | 'popular'; count: number } }
export type Profile = {
  name: string; username: string; bio: string; followerCount: number; followingCount: number
  postCount: number; isFollowing: boolean; isMe: boolean; mutualCount: number
  isBlocked: boolean; isMuted: boolean
}
export type Notification = {
  id: string; type: 'like' | 'comment' | 'follow'; postId: string | null
  createdAt: string; read: boolean; actor: Author
}
export type Preferences = { likes: boolean; comments: boolean; follows: boolean }
export type Report = {
  id: string; targetType: 'post' | 'comment' | 'profile'; targetId: string
  reason: string; createdAt: string; content: string; author: string
}
export type Conversation = {
  id: string; name: string; username: string; preview: string; updatedAt: string; unreadCount: number
}
export type Message = {
  id: string; body: string; createdAt: string; mine: boolean; author: Author
}
export type AnalyticsOverview = {
  range: { from: string; to: string; days: number }
  totals: { newUsers: number; posts: number; follows: number; likes: number; comments: number; activeUsers: number }
  daily: Array<{ day: string; users: number; posts: number; follows: number; likes: number; comments: number }>
}

export const imageUrl = (id: string, thumbnail = false) =>
  `${API_BASE_URL}/media/${encodeURIComponent(id)}${thumbnail ? '?variant=thumbnail' : ''}`
export type PostPage = { posts: Post[]; nextCursor: string | null }
export type UserPage = { users: Profile[]; nextOffset: number | null }
export type PostFilter = { scope?: 'feed' | 'bookmarks'; author?: string; q?: string }

function send<T>(path: string, method: string, body?: unknown) {
  return apiRequest<T>(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

const user = (username: string) => `/users/${encodeURIComponent(username)}`
const post = (id: string) => `/posts/${encodeURIComponent(id)}`

export const api = {
  setBookmark: (id: string, saved: boolean) => send<{ post: Post }>(`${post(id)}/bookmark`, saved ? 'PUT' : 'DELETE'),
  report: (id: string, reason: string) => send<{ ok: true }>(`${post(id)}/report`, 'POST', { reason }),
  reportComment: (postId: string, commentId: string, reason: string) =>
    send<{ ok: true }>(`${post(postId)}/comments/${encodeURIComponent(commentId)}/report`, 'POST', { reason }),
  reportProfile: (username: string, reason: string) =>
    send<{ ok: true }>(`${user(username)}/report`, 'POST', { reason }),
  setRestriction: (username: string, kind: 'block' | 'mute', on: boolean) =>
    send<{ user: Profile }>(`${user(username)}/${kind}`, on ? 'PUT' : 'DELETE'),
  notifications: () => apiRequest<{ notifications: Notification[] }>('/notifications'),
  markNotificationsRead: () => send<{ ok: true }>('/notifications/read', 'POST'),
  preferences: () => apiRequest<Preferences>('/notifications/preferences'),
  savePreferences: (value: Preferences) => send<Preferences>('/notifications/preferences', 'PUT', value),
  reports: () => apiRequest<{ reports: Report[] }>('/moderation/reports'),
  resolveReport: (id: string, action: 'hide' | 'dismiss') =>
    send<{ ok: true }>(`/moderation/reports/${encodeURIComponent(id)}`, 'POST', { action }),
  posts: (filter: PostFilter, cursor: string) =>
    apiRequest<PostPage>(`/posts?${new URLSearchParams({ ...filter, cursor })}`),
  post: (id: string) => apiRequest<{ post: Post }>(post(id)),
  createPost: async ({ files, ...input }: { content: string; tags: string[]; files: File[] }) => {
    const imageIds: string[] = []
    for (const file of files) {
      const body = await compressImage(file)
      const { id } = await apiRequest<{ id: string }>('/media', {
        method: 'POST', headers: { 'Content-Type': body.type }, body,
      })
      imageIds.push(id)
    }
    return send<{ post: Post }>('/posts', 'POST', { ...input, imageIds })
  },
  setLike: (id: string, liked: boolean) => send<{ post: Post }>(`${post(id)}/like`, liked ? 'PUT' : 'DELETE'),
  comments: (id: string) => apiRequest<{ comments: Comment[] }>(`${post(id)}/comments`),
  addComment: (id: string, content: string) => send<{ comment: Comment }>(`${post(id)}/comments`, 'POST', { content }),
  profile: (username: string) => apiRequest<{ user: Profile }>(user(username)),
  updateProfile: (input: { name: string; username: string; bio: string }) =>
    send<{ user: Profile }>('/users/me', 'PATCH', input),
  searchUsers: (q: string, cursor = '') => apiRequest<{ users: Profile[]; nextCursor: string | null }>(`/users?${new URLSearchParams({ q, cursor })}`),
  suggestions: () => apiRequest<{ users: SuggestedProfile[]; nextOffset: number | null }>('/users/suggestions'),
  suggestionsPage: (offset = 0) => apiRequest<{ users: SuggestedProfile[]; nextOffset: number | null }>('/users/suggestions?offset=' + offset),
  connections: (username: string, kind: 'followers' | 'following', offset: number) =>
    apiRequest<UserPage>(`${user(username)}/${kind}?offset=${offset}`),
  setFollow: (username: string, follow: boolean) => send<{ user: Profile }>(`${user(username)}/follow`, follow ? 'PUT' : 'DELETE'),
  conversations: () => apiRequest<{ conversations: Conversation[] }>('/messages'),
  startConversation: (username: string) => send<{ conversation: { id: string; user: Author } }>(`/messages/with/${encodeURIComponent(username)}`, 'POST'),
  conversation: (id: string) => apiRequest<{ conversation: { id: string; user: Author }; messages: Message[] }>(`/messages/${encodeURIComponent(id)}`),
  sendMessage: (id: string, body: string) => send<{ message: Message }>(`/messages/${encodeURIComponent(id)}`, 'POST', { body }),
  analytics: (days: 7 | 30 | 90) => apiRequest<AnalyticsOverview>(`/analytics/overview?days=${days}`),
}
