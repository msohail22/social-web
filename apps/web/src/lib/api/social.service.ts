import { apiRequest } from './client'

export type Author = { name: string; username: string }

export type Post = {
  id: string
  content: string
  tags: string[]
  createdAt: string
  author: Author
  likeCount: number
  commentCount: number
  likedByMe: boolean
}

export type Comment = { id: string; content: string; createdAt: string; author: Author }

export type Profile = {
  name: string
  username: string
  bio: string
  followerCount: number
  followingCount: number
  postCount: number
  isFollowing: boolean
  isMe: boolean
  mutualCount: number
}

export type PostPage = { posts: Post[]; nextCursor: string | null }
export type UserPage = { users: Profile[]; nextOffset: number | null }
export type PostFilter = { scope?: 'feed'; author?: string; q?: string }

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
  posts: (filter: PostFilter, cursor: string) =>
    apiRequest<PostPage>(`/posts?${new URLSearchParams({ ...filter, cursor })}`),
  post: (id: string) => apiRequest<{ post: Post }>(post(id)),
  createPost: (input: { content: string; tags: string[] }) => send<{ post: Post }>('/posts', 'POST', input),
  setLike: (id: string, liked: boolean) => send<{ post: Post }>(`${post(id)}/like`, liked ? 'PUT' : 'DELETE'),
  comments: (id: string) => apiRequest<{ comments: Comment[] }>(`${post(id)}/comments`),
  addComment: (id: string, content: string) =>
    send<{ comment: Comment }>(`${post(id)}/comments`, 'POST', { content }),
  profile: (username: string) => apiRequest<{ user: Profile }>(user(username)),
  updateProfile: (input: { name: string; username: string; bio: string }) =>
    send<{ user: Profile }>('/users/me', 'PATCH', input),
  searchUsers: (q: string) => apiRequest<{ users: Profile[] }>(`/users?${new URLSearchParams({ q })}`),
  suggestions: () => apiRequest<{ users: Profile[] }>('/users/suggestions'),
  connections: (username: string, kind: 'followers' | 'following', offset: number) =>
    apiRequest<UserPage>(`${user(username)}/${kind}?offset=${offset}`),
  setFollow: (username: string, follow: boolean) =>
    send<{ user: Profile }>(`${user(username)}/follow`, follow ? 'PUT' : 'DELETE'),
}
