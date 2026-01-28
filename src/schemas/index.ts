// src/schemas/index.ts
// Comprehensive Joi Validation Schemas for Blog API
// Updated with Admin Support

import Joi from 'joi';

// ==========================================
// Common Reusable Schemas
// ==========================================

const uuidSchema = Joi.string().uuid();
const emailSchema = Joi.string().email().max(255);
const passwordSchema = Joi.string().min(6).max(128);

// ==========================================
// 1. Auth Schemas
// ==========================================

export const registerSchema = Joi.object({
  email: emailSchema.required(),
  password: passwordSchema.required(),
  firstName: Joi.string().min(1).max(50).optional(),
  lastName: Joi.string().min(1).max(50).optional(),
});

export const loginSchema = Joi.object({
  email: emailSchema.required(),
  password: Joi.string().required(),
});

export const refreshTokenSchema = Joi.object({
  refreshToken: Joi.string().required(),
});

export const updateProfileSchema = Joi.object({
  email: emailSchema.optional(),
  firstName: Joi.string().min(1).max(50).optional(),
  lastName: Joi.string().min(1).max(50).optional(),
}).min(1);

export const changePasswordSchema = Joi.object({
  oldPassword: Joi.string().required(),
  newPassword: passwordSchema.required(),
});

// ==========================================
// 2. User Schemas
// ==========================================

export const getUsersQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  search: Joi.string().min(2).optional(),
  role: Joi.string().valid('USER', 'ADMIN', 'SUPER_ADMIN').optional(),
  sortBy: Joi.string().valid('createdAt', 'email', 'postsCount').default('createdAt'),
  order: Joi.string().valid('asc', 'desc').default('desc'),
});

export const updateUserRoleSchema = Joi.object({
  role: Joi.string().valid('USER', 'ADMIN', 'SUPER_ADMIN').required(),
});

export const userIdParamSchema = Joi.object({
  id: uuidSchema.required(),
});

// ==========================================
// 3. Admin Schemas ✅ חדש
// ==========================================

export const grantAdminSchema = Joi.object({
  userId: uuidSchema.required(),
  adminLevel: Joi.string().valid('ADMIN', 'SUPER_ADMIN').required(),
  notes: Joi.string().max(500).optional(),
});

export const revokeAdminSchema = Joi.object({
  userId: uuidSchema.required(),
});

export const getAdminsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  adminLevel: Joi.string().valid('ADMIN', 'SUPER_ADMIN').optional(),
});

// ==========================================
// 4. Category Schemas
// ==========================================

export const createCategorySchema = Joi.object({
  name: Joi.string().min(2).max(50).required(),
  description: Joi.string().max(500).optional(),
});

export const updateCategorySchema = Joi.object({
  name: Joi.string().min(2).max(50).optional(),
  description: Joi.string().max(500).optional(),
}).min(1);

export const categoryIdParamSchema = Joi.object({
  id: uuidSchema.required(),
});

export const getCategoriesQuerySchema = Joi.object({
  includePostCount: Joi.boolean().default(false),
});

export const deleteCategoryQuerySchema = Joi.object({
  force: Joi.boolean().default(false),
});

// ==========================================
// 5. Post Schemas
// ==========================================

export const createPostSchema = Joi.object({
  title: Joi.string().min(3).max(200).required(),
  content: Joi.string().min(10).max(50000).required(),
  imageUrls: Joi.array().items(Joi.string().uri().max(500)).max(10).optional(),
  categoryId: uuidSchema.optional(),
});

export const updatePostSchema = Joi.object({
  title: Joi.string().min(3).max(200).optional(),
  content: Joi.string().min(10).max(50000).optional(),
  imageUrls: Joi.array().items(Joi.string().uri().max(500)).max(10).optional(),
  categoryId: uuidSchema.optional().allow(null),
}).min(1);

export const getPostsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  search: Joi.string().min(2).optional(),
  categoryId: uuidSchema.optional(),
  userId: uuidSchema.optional(),
  sortBy: Joi.string().valid('createdAt', 'likes', 'comments').default('createdAt'),
  order: Joi.string().valid('asc', 'desc').default('desc'),
});

export const postIdParamSchema = Joi.object({
  id: uuidSchema.required(),
});

// ==========================================
// 6. Comment Schemas
// ==========================================

export const createCommentSchema = Joi.object({
  content: Joi.string().min(1).max(2000).required(),
});

export const updateCommentSchema = Joi.object({
  content: Joi.string().min(1).max(2000).required(),
});

export const getCommentsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  sortBy: Joi.string().valid('createdAt').default('createdAt'),
  order: Joi.string().valid('asc', 'desc').default('desc'),
});

export const commentParamsSchema = Joi.object({
  postId: uuidSchema.required(),
  id: uuidSchema.required(),
});

export const postIdOnlyParamSchema = Joi.object({
  postId: uuidSchema.required(),
});

// ==========================================
// 7. Like Schemas
// ==========================================

export const likePostParamSchema = Joi.object({
  postId: uuidSchema.required(),
});

// ==========================================
// 8. Search Schemas
// ==========================================

export const searchQuerySchema = Joi.object({
  q: Joi.string().min(2).required(),
  type: Joi.string().valid('all', 'posts', 'users', 'categories').default('all'),
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});

// ==========================================
// 9. Stats Schemas
// ==========================================

export const getTopPostsQuerySchema = Joi.object({
  limit: Joi.number().integer().min(1).max(50).default(10),
  period: Joi.string().valid('week', 'month', 'year', 'all').default('all'),
});

export const getTopCategoriesQuerySchema = Joi.object({
  limit: Joi.number().integer().min(1).max(50).default(10),
});

// ==========================================
// 10. Notification Schemas
// ==========================================

export const getNotificationsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  unreadOnly: Joi.boolean().default(false),
});

export const notificationIdParamSchema = Joi.object({
  id: uuidSchema.required(),
});

// ==========================================
// Export All Schemas
// ==========================================

export default {
  // Auth
  registerSchema,
  loginSchema,
  refreshTokenSchema,
  updateProfileSchema,
  changePasswordSchema,
  
  // Users
  getUsersQuerySchema,
  updateUserRoleSchema,
  userIdParamSchema,
  
  // Admins ✅
  grantAdminSchema,
  revokeAdminSchema,
  getAdminsQuerySchema,
  
  // Categories
  createCategorySchema,
  updateCategorySchema,
  categoryIdParamSchema,
  getCategoriesQuerySchema,
  deleteCategoryQuerySchema,
  
  // Posts
  createPostSchema,
  updatePostSchema,
  getPostsQuerySchema,
  postIdParamSchema,
  
  // Comments
  createCommentSchema,
  updateCommentSchema,
  getCommentsQuerySchema,
  commentParamsSchema,
  postIdOnlyParamSchema,
  
  // Likes
  likePostParamSchema,
  
  // Search
  searchQuerySchema,
  
  // Stats
  getTopPostsQuerySchema,
  getTopCategoriesQuerySchema,
  
  // Notifications
  getNotificationsQuerySchema,
  notificationIdParamSchema,
};