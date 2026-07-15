export type BoardSearchType = 'title' | 'author'

export type BoardPostListItem = {
  id: number
  author_id: string
  author_name: string
  title: string
  is_private: boolean
  created_at: string
  updated_at: string
  like_count: number
  view_count: number
}

export type BoardAttachment = {
  id: number
  original_name: string
  mime_type: string | null
  size_bytes: number
  url: string | null
}

export type BoardPostDetail = BoardPostListItem & {
  content: string
  is_liked: boolean
  attachments: BoardAttachment[]
}

export type BoardComment = {
  id: number
  post_id: number
  author_id: string
  author_name: string
  content: string
  created_at: string
  updated_at: string
}

export type BoardCommentsResponse = {
  comments: BoardComment[]
  page: number
  total: number
  totalPages: number
  pageSize: number
}

export type BoardListResponse = {
  posts: BoardPostListItem[]
  page: number
  total: number
  totalPages: number
  pageSize: number
}
