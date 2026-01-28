// src/types/index.ts
// TypeScript Type Definitions for Blog API
// Updated with Admin Table Support

// ==========================================
// 1. Enums
// ==========================================

export enum UserRole {
  USER = 'USER',
  ADMIN = 'ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN',
}

export interface JwtPayload {
  id: string;
  role: string;
  iat?: number;
  exp?: number;
}

export enum AdminLevel {
  ADMIN = 'ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN',
}

export enum NotificationType {
  COMMENT = 'COMMENT',
  LIKE = 'LIKE',
  MENTION = 'MENTION',
}

export enum SearchType {
  ALL = 'all',
  POSTS = 'posts',
  USERS = 'users',
  CATEGORIES = 'categories',
}

export enum SortOrder {
  ASC = 'asc',
  DESC = 'desc',
}

export enum PostSortBy {
  CREATED_AT = 'createdAt',
  LIKES = 'likes',
  COMMENTS = 'comments',
}

// ==========================================
// 2. Database Models
// ==========================================

export interface User {
  id: string;
  email: string;
  password: string; // Hashed
  firstName: string | null;
  lastName: string | null;
  role: UserRole; // תמיד USER
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface AdminRecord {
  id: string;
  userId: string;
  adminLevel: AdminLevel;
  grantedBy: string | null;
  grantedAt: Date;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RefreshToken {
  id: string;
  userId: string;
  token: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdBy: string | null; // ✅ חדש
  createdAt: Date;
  updatedAt: Date;
}

export interface Post {
  id: string;
  title: string;
  content: string;
  imageUrls: string[] | null;
  userId: string;
  categoryId: string | null;
  likeCount: number;
  commentCount: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface Comment {
  id: string;
  content: string;
  postId: string;
  userId: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface Like {
  id: string;
  postId: string;
  userId: string;
  createdAt: Date;
  unlikedAt: Date | null;
}

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  message: string;
  relatedPostId: string | null;
  relatedUserId: string | null;
  isRead: boolean;
  createdAt: Date;
}

// ==========================================
// 3. DTOs (Data Transfer Objects)
// ==========================================

// User DTOs
export interface UserResponse {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: UserRole; // תמיד USER
  effectiveRole: string; // USER | ADMIN | SUPER_ADMIN
  isAdmin: boolean; // ✅ חדש
  adminLevel?: AdminLevel; // ✅ חדש
  createdAt: Date;
  updatedAt: Date;
}

export interface UserWithStats extends UserResponse {
  stats: {
    postsCount: number;
    commentsCount: number;
    likesReceived: number;
  };
  adminGrantedAt?: Date; // ✅ חדש - מתי קיבל הרשאות אדמין
}

export interface UserListItem {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: UserRole;
  effectiveRole: string; // ✅ חדש
  isAdmin: boolean; // ✅ חדש
  adminLevel?: AdminLevel; // ✅ חדש
  createdAt: Date;
  stats: {
    postsCount: number;
    commentsCount: number;
  };
}

// Admin DTOs ✅ חדש
export interface AdminListItem {
  id: string;
  userId: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  adminLevel: AdminLevel;
  grantedBy: string | null;
  grantedByEmail: string | null;
  grantedByFirstName: string | null;
  grantedByLastName: string | null;
  grantedAt: Date;
  notes: string | null;
  createdAt: Date;
}

export interface GrantAdminRequest {
  userId: string;
  adminLevel: AdminLevel;
  notes?: string;
}

export interface RevokeAdminRequest {
  userId: string;
}

// Category DTOs
export interface CategoryResponse {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdBy: string | null; // ✅ חדש
  creatorEmail?: string | null; // ✅ חדש
  creatorFirstName?: string | null; // ✅ חדש
  creatorLastName?: string | null; // ✅ חדש
  createdAt: Date;
  updatedAt: Date;
}

export interface CategoryWithCount extends CategoryResponse {
  postCount: number;
}

export interface CategoryStats {
  id: string;
  name: string;
  postCount: number;
  totalLikes: number;
  totalComments: number;
}

// Post DTOs
export interface PostAuthor {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email?: string;
}

export interface PostCategory {
  id: string;
  name: string;
  slug: string;
}

export interface PostListItem {
  id: string;
  title: string;
  content: string; // Truncated excerpt
  imageUrls: string[] | null;
  author: PostAuthor;
  category: PostCategory | null;
  likeCount: number;
  commentCount: number;
  userLiked: boolean; // If current user liked
  createdAt: Date;
  updatedAt: Date;
}

export interface PostDetail extends PostListItem {
  content: string; // Full content
  comments: CommentResponse[];
}

export interface PostResponse {
  id: string;
  title: string;
  content: string;
  imageUrls: string[] | null;
  author: PostAuthor;
  category: PostCategory | null;
  likeCount: number;
  commentCount: number;
  userLiked: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// Comment DTOs
export interface CommentAuthor {
  id: string;
  firstName: string | null;
  lastName: string | null;
}

export interface CommentResponse {
  id: string;
  content: string;
  author: CommentAuthor;
  postId: string;
  createdAt: Date;
  updatedAt: Date;
}

// Like DTOs
export interface LikeResponse {
  count: number;
  userLiked: boolean;
}

// Notification DTOs
export interface NotificationResponse {
  id: string;
  type: NotificationType;
  message: string;
  relatedPost: {
    id: string;
    title: string;
  } | null;
  isRead: boolean;
  createdAt: Date;
}

// ==========================================
// 4. Request Body Types
// ==========================================

export interface RegisterRequest {
  email: string;
  password: string;
  firstName?: string;
  lastName?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RefreshTokenRequest {
  refreshToken: string;
}

export interface UpdateProfileRequest {
  email?: string;
  firstName?: string;
  lastName?: string;
}

export interface ChangePasswordRequest {
  oldPassword: string;
  newPassword: string;
}

export interface CreateCategoryRequest {
  name: string;
  description?: string;
}

export interface UpdateCategoryRequest {
  name?: string;
  description?: string;
}

export interface CreatePostRequest {
  title: string;
  content: string;
  imageUrls?: string[];
  categoryId?: string;
}

export interface UpdatePostRequest {
  title?: string;
  content?: string;
  imageUrls?: string[];
  categoryId?: string | null;
}

export interface CreateCommentRequest {
  content: string;
}

export interface UpdateCommentRequest {
  content: string;
}

export interface UpdateUserRoleRequest {
  role: UserRole;
}

// ==========================================
// 5. Query Parameter Types
// ==========================================

export interface PaginationQuery {
  page?: number;
  limit?: number;
}

export interface SortQuery {
  sortBy?: string;
  order?: SortOrder;
}

export interface GetUsersQuery extends PaginationQuery, SortQuery {
  search?: string;
  role?: UserRole;
}

export interface GetPostsQuery extends PaginationQuery, SortQuery {
  search?: string;
  categoryId?: string;
  userId?: string;
}

export interface GetCommentsQuery extends PaginationQuery, SortQuery {}

export interface SearchQuery extends PaginationQuery {
  q: string;
  type?: SearchType;
}

export interface GetTopPostsQuery {
  limit?: number;
  period?: 'week' | 'month' | 'year' | 'all';
}

export interface GetTopCategoriesQuery {
  limit?: number;
}

export interface GetCategoriesQuery {
  includePostCount?: boolean;
}

export interface DeleteCategoryQuery {
  force?: boolean;
}

export interface GetNotificationsQuery extends PaginationQuery {
  unreadOnly?: boolean;
}

// ==========================================
// 6. Response Types
// ==========================================

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface ApiResponse<T = any> {
  success: true;
  data?: T;
  message?: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Record<string, any>;
  };
}

export interface PaginatedResponse<T> {
  success: true;
  data: {
    items: T[];
    pagination: PaginationMeta;
  };
}

// Auth responses
export interface AuthResponse {
  user: UserResponse;
  token: string;
  refreshToken: string;
}

export interface RefreshResponse {
  token: string;
  refreshToken: string;
}

// Stats responses
export interface SystemStats {
  users: {
    total: number;
    newThisMonth: number;
    byRole: Record<UserRole, number>;
  };
  posts: {
    total: number;
    publishedThisMonth: number;
  };
  comments: {
    total: number;
    thisMonth: number;
  };
  categories: {
    total: number;
  };
  likes: {
    total: number;
    thisMonth: number;
  };
}

// Search responses
export interface SearchResults {
  posts: Array<{
    id: string;
    title: string;
    excerpt: string;
    relevanceScore: number;
  }>;
  users: Array<{
    id: string;
    firstName: string | null;
    lastName: string | null;
    postsCount: number;
  }>;
  categories: Array<{
    id: string;
    name: string;
    postCount: number;
  }>;
  pagination: PaginationMeta;
}

// ==========================================
// 7. Utility Types
// ==========================================

// Remove password from User type
export type UserWithoutPassword = Omit<User, 'password'>;

// Optional fields
export type PartialBy<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;

// Required fields
export type RequiredBy<T, K extends keyof T> = Omit<T, K> & Required<Pick<T, K>>;

// Database row type
export type DbRow<T> = {
  [K in keyof T]: T[K] extends Date ? string : T[K];
};

// ==========================================
// Export All
// ==========================================

export default {
  // Enums
  UserRole,
  AdminLevel,
  NotificationType,
  SearchType,
  SortOrder,
  PostSortBy,
};