// src/app.ts
// Categories, Posts, Comments, Likes - Complete API
// ✅ Fixed: Nested routes, Search sanitization, Sort validation, Like race condition
// ✅ Fixed: Get Comments 404 (simple existence check with logging)
// ✅ Fixed: Like status consistency (count & userLiked directly from likes table with COALESCE for null cases)

import { Router, Request, Response } from 'express';
import { Pool } from 'pg';
import {
  logger,
  catchAsync,
  validate,
  requireAuth,
  requireAdmin,
  checkAdminStatus,
  sendSuccess,
  paginate,
  removeNullish,
  generateSlug,
  truncate,
  sanitizeSearchQuery,
  NotFoundError,
  ConflictError,
  ForbiddenError,
  AuthError,
} from './utils/index';

import schemas from './schemas';
import * as types from './types/index';

// ==========================================
// 📦 REPOSITORIES
// ==========================================

export class CategoryRepository {
  constructor(private pool: Pool) {}

  async create(data: {
    name: string;
    slug: string;
    description?: string;
    createdBy: string;
  }): Promise<any> {
    const result = await this.pool.query(
      `INSERT INTO categories (name, slug, description, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING 
         id, name, slug, description,
         created_by AS "createdBy",
         created_at AS "createdAt",
         updated_at AS "updatedAt"`,
      [data.name, data.slug, data.description || null, data.createdBy]
    );
    return result.rows[0];
  }

  async findAll(): Promise<any[]> {
    const result = await this.pool.query(
      `SELECT * FROM categories_with_stats ORDER BY name ASC`
    );
    return result.rows;
  }

  async findById(id: string): Promise<any | null> {
    const result = await this.pool.query(
      `SELECT * FROM categories_with_stats WHERE id = $1`,
      [id]
    );
    return result.rows[0] || null;
  }

  async update(
    id: string,
    data: { name?: string; slug?: string; description?: string },
    updatedBy: string
  ): Promise<any> {
    const cleanData = removeNullish(data);
    if (Object.keys(cleanData).length === 0) return await this.findById(id);

    const keys = Object.keys(cleanData);
    const values = Object.values(cleanData);
    const setClause = keys.map((k, i) => `${k} = $${i + 1}`).join(', ');

    const result = await this.pool.query(
      `UPDATE categories 
       SET ${setClause}, updated_by = $${keys.length + 1}
       WHERE id = $${keys.length + 2} AND deleted_at IS NULL
       RETURNING 
         id, name, slug, description,
         updated_by AS "updatedBy",
         updated_at AS "updatedAt"`,
      [...values, updatedBy, id]
    );

    if (!result.rows[0]) throw new NotFoundError('Category');
    return result.rows[0];
  }

  async softDelete(id: string, deletedBy: string): Promise<void> {
    const result = await this.pool.query(
      `UPDATE categories 
       SET deleted_at = NOW(), deleted_by = $1 
       WHERE id = $2 AND deleted_at IS NULL`,
      [deletedBy, id]
    );

    if ((result.rowCount ?? 0) === 0) throw new NotFoundError('Category');
  }

  async checkNameExists(name: string, excludeId?: string): Promise<boolean> {
    const query = excludeId
      ? 'SELECT 1 FROM categories WHERE name = $1 AND id != $2 AND deleted_at IS NULL'
      : 'SELECT 1 FROM categories WHERE name = $1 AND deleted_at IS NULL';
    const params = excludeId ? [name, excludeId] : [name];
    const result = await this.pool.query(query, params);
    return (result.rowCount ?? 0) > 0;
  }

  async checkSlugExists(slug: string, excludeId?: string): Promise<boolean> {
    const query = excludeId
      ? 'SELECT 1 FROM categories WHERE slug = $1 AND id != $2 AND deleted_at IS NULL'
      : 'SELECT 1 FROM categories WHERE slug = $1 AND deleted_at IS NULL';
    const params = excludeId ? [slug, excludeId] : [slug];
    const result = await this.pool.query(query, params);
    return (result.rowCount ?? 0) > 0;
  }

  async getCategoryPosts(
    categoryId: string,
    queryParams: types.GetPostsQuery,
    currentUserId?: string
  ): Promise<{ posts: any[]; total: number }> {
    const { page = 1, limit = 10, sortBy = 'createdAt', order = types.SortOrder.DESC } = queryParams;
    const offset = (page - 1) * limit;

    const sortField =
      sortBy === 'likes' ? 'like_count' :
      sortBy === 'comments' ? 'comment_count' :
      'created_at';
    const sortOrder = order.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const countResult = await this.pool.query(
      `SELECT COUNT(*) AS total 
       FROM posts 
       WHERE category_id = $1 AND deleted_at IS NULL`,
      [categoryId]
    );
    const total = parseInt(countResult.rows[0]?.total ?? '0');

    const postsResult = await this.pool.query(
      `SELECT 
         p.*,
         ${currentUserId ? `EXISTS(SELECT 1 FROM likes WHERE post_id = p.id AND user_id = $4 AND unliked_at IS NULL) AS "userLiked"` : 'false AS "userLiked"'}
       FROM posts_with_details p
       WHERE p."categoryId" = $1 AND p."deletedAt" IS NULL
       ORDER BY ${sortField} ${sortOrder}
       LIMIT $2 OFFSET $3`,
      currentUserId 
        ? [categoryId, limit, offset, currentUserId]
        : [categoryId, limit, offset]
    );

    return { posts: postsResult.rows, total };
  }
}

export class PostRepository {
  constructor(private pool: Pool) {}

  async create(data: {
    title: string;
    content: string;
    imageUrls?: string[];
    userId: string;
    categoryId?: string;
  }): Promise<any> {
    const result = await this.pool.query(
      `INSERT INTO posts (title, content, image_urls, user_id, category_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING 
         id, title, content, image_urls AS "imageUrls",
         user_id AS "userId", category_id AS "categoryId",
         like_count AS "likeCount", comment_count AS "commentCount",
         created_at AS "createdAt", updated_at AS "updatedAt"`,
      [data.title, data.content, data.imageUrls || null, data.userId, data.categoryId || null]
    );
    return result.rows[0];
  }

  async findAll(
    queryParams: types.GetPostsQuery,
    currentUserId?: string
  ): Promise<{ posts: any[]; total: number }> {
    const {
      page = 1,
      limit = 10,
      search,
      categoryId,
      userId,
      sortBy = 'createdAt',
      order = types.SortOrder.DESC,
    } = queryParams;
    const offset = (page - 1) * limit;

    let whereConditions: string[] = ['p."deletedAt" IS NULL'];
    const params: any[] = [];
    let paramIndex = 1;

    if (search) {
      const sanitized = sanitizeSearchQuery(search);
      whereConditions.push(`(p.title ILIKE $${paramIndex} OR p.content ILIKE $${paramIndex})`);
      params.push(`%${sanitized}%`);
      paramIndex++;
    }

    if (categoryId) {
      whereConditions.push(`p."categoryId" = $${paramIndex}`);
      params.push(categoryId);
      paramIndex++;
    }

    if (userId) {
      whereConditions.push(`p."userId" = $${paramIndex}`);
      params.push(userId);
      paramIndex++;
    }

    const whereClause = whereConditions.length > 0 ? 'WHERE ' + whereConditions.join(' AND ') : '';

    const sortField =
      sortBy === 'likes' ? '"likeCount"' :
      sortBy === 'comments' ? '"commentCount"' :
      '"createdAt"';
    const sortOrder = order.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const countResult = await this.pool.query(
      `SELECT COUNT(*) AS total FROM posts_with_details p ${whereClause}`,
      params.slice()
    );
    const total = parseInt(countResult.rows[0]?.total ?? '0');

    const userLikedClause = currentUserId
      ? `EXISTS(SELECT 1 FROM likes WHERE post_id = p.id AND user_id = $${paramIndex} AND unliked_at IS NULL) AS "userLiked"`
      : 'false AS "userLiked"';

    if (currentUserId) {
      params.push(currentUserId);
      paramIndex++;
    }

    params.push(limit);
    params.push(offset);

    const postsQuery = `
      SELECT 
        p.*,
        ${userLikedClause}
      FROM posts_with_details p
      ${whereClause}
      ORDER BY ${sortField} ${sortOrder}
      LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
    `;

    const postsResult = await this.pool.query(postsQuery, params);

    return { posts: postsResult.rows, total };
  }

  async findById(id: string, currentUserId?: string): Promise<any | null> {
    const result = await this.pool.query(
      `SELECT 
         p.*,
         ${currentUserId ? `EXISTS(SELECT 1 FROM likes WHERE post_id = p.id AND user_id = $2 AND unliked_at IS NULL) AS "userLiked"` : 'false AS "userLiked"'}
       FROM posts_with_details p
       WHERE p.id = $1 AND p."deletedAt" IS NULL`,
      currentUserId ? [id, currentUserId] : [id]
    );
    return result.rows[0] || null;
  }

  async update(
    id: string,
    data: {
      title?: string;
      content?: string;
      imageUrls?: string[];
      categoryId?: string | null;
    }
  ): Promise<any> {
    const cleanData = removeNullish(data);
    if (Object.keys(cleanData).length === 0) return await this.findById(id);

    const updates: string[] = [];
    const values: any[] = [];
    let paramCount = 1;

    if (data.title !== undefined) {
      updates.push(`title = $${paramCount++}`);
      values.push(data.title);
    }
    if (data.content !== undefined) {
      updates.push(`content = $${paramCount++}`);
      values.push(data.content);
    }
    if (data.imageUrls !== undefined) {
      updates.push(`image_urls = $${paramCount++}`);
      values.push(data.imageUrls);
    }
    if (data.categoryId !== undefined) {
      updates.push(`category_id = $${paramCount++}`);
      values.push(data.categoryId);
    }

    const result = await this.pool.query(
      `UPDATE posts 
       SET ${updates.join(', ')}
       WHERE id = $${paramCount} AND deleted_at IS NULL
       RETURNING 
         id, title, content, image_urls AS "imageUrls",
         category_id AS "categoryId", updated_at AS "updatedAt"`,
      [...values, id]
    );

    if (!result.rows[0]) throw new NotFoundError('Post');
    return result.rows[0];
  }

  async softDelete(id: string, deletedBy?: string): Promise<void> {
    const query = deletedBy
      ? `UPDATE posts SET deleted_at = NOW(), deleted_by = $2 WHERE id = $1 AND deleted_at IS NULL`
      : `UPDATE posts SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL`;
    const params = deletedBy ? [id, deletedBy] : [id];

    const result = await this.pool.query(query, params);
    if ((result.rowCount ?? 0) === 0) throw new NotFoundError('Post');
  }

  async getPostOwner(id: string): Promise<string | null> {
    const result = await this.pool.query('SELECT user_id FROM posts WHERE id = $1', [id]);
    return result.rows[0]?.user_id || null;
  }

  async getPostComments(
    postId: string,
    queryParams: types.GetCommentsQuery
  ): Promise<{ comments: any[]; total: number }> {
    const { page = 1, limit = 20, order = types.SortOrder.DESC } = queryParams;
    const offset = (page - 1) * limit;
    const sortOrder = order.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const countResult = await this.pool.query(
      `SELECT COUNT(*) AS total FROM comments WHERE post_id = $1 AND deleted_at IS NULL`,
      [postId]
    );
    const total = parseInt(countResult.rows[0]?.total ?? '0');

    const commentsResult = await this.pool.query(
      `SELECT * FROM comments_with_author
       WHERE "postId" = $1 AND "deletedAt" IS NULL
       ORDER BY "createdAt" ${sortOrder}
       LIMIT $2 OFFSET $3`,
      [postId, limit, offset]
    );

    return { comments: commentsResult.rows, total };
  }
}

export class CommentRepository {
  constructor(private pool: Pool) {}

  async create(data: {
    content: string;
    postId: string;
    userId: string;
  }): Promise<any> {
    const result = await this.pool.query(
      `INSERT INTO comments (content, post_id, user_id)
       VALUES ($1, $2, $3)
       RETURNING 
         id, content, post_id AS "postId", user_id AS "userId",
         created_at AS "createdAt", updated_at AS "updatedAt"`,
      [data.content, data.postId, data.userId]
    );
    return result.rows[0];
  }

  async findById(id: string): Promise<any | null> {
    const result = await this.pool.query(
      `SELECT * FROM comments_with_author WHERE id = $1 AND "deletedAt" IS NULL`,
      [id]
    );
    return result.rows[0] || null;
  }

  async update(id: string, content: string): Promise<any> {
    const result = await this.pool.query(
      `UPDATE comments 
       SET content = $1
       WHERE id = $2 AND deleted_at IS NULL
       RETURNING id, content, updated_at AS "updatedAt"`,
      [content, id]
    );

    if (!result.rows[0]) throw new NotFoundError('Comment');
    return result.rows[0];
  }

  async softDelete(id: string, deletedBy?: string): Promise<void> {
    const query = deletedBy
      ? `UPDATE comments SET deleted_at = NOW(), deleted_by = $2 WHERE id = $1 AND deleted_at IS NULL`
      : `UPDATE comments SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL`;
    const params = deletedBy ? [id, deletedBy] : [id];

    const result = await this.pool.query(query, params);
    if ((result.rowCount ?? 0) === 0) throw new NotFoundError('Comment');
  }

  async getCommentOwner(id: string): Promise<string | null> {
    const result = await this.pool.query('SELECT user_id FROM comments WHERE id = $1', [id]);
    return result.rows[0]?.user_id || null;
  }
}

export class LikeRepository {
  constructor(private pool: Pool) {}

  async addLike(postId: string, userId: string): Promise<any> {
    try {
      const result = await this.pool.query(
        `INSERT INTO likes (post_id, user_id, unliked_at) 
         VALUES ($1, $2, NULL)
         ON CONFLICT (post_id, user_id) 
         DO UPDATE SET unliked_at = NULL
         WHERE likes.unliked_at IS NOT NULL
         RETURNING id, post_id AS "postId", user_id AS "userId", created_at AS "createdAt"`,
        [postId, userId]
      );
      
      if ((result.rowCount ?? 0) === 0) {
        throw new ConflictError('You already liked this post');
      }
      
      return result.rows[0];
    } catch (error: any) {
      if (error instanceof ConflictError) throw error;
      
      const existing = await this.pool.query(
        'SELECT 1 FROM likes WHERE post_id = $1 AND user_id = $2 AND unliked_at IS NULL',
        [postId, userId]
      );
      
      if ((existing.rowCount ?? 0) > 0) {
        throw new ConflictError('You already liked this post');
      }
      
      throw error;
    }
  }

  async removeLike(postId: string, userId: string): Promise<void> {
    const result = await this.pool.query(
      `UPDATE likes SET unliked_at = NOW()
       WHERE post_id = $1 AND user_id = $2 AND unliked_at IS NULL`,
      [postId, userId]
    );

    if ((result.rowCount ?? 0) === 0) {
      throw new NotFoundError('Like not found or already removed');
    }
  }

  // ✅ תוקן: COALESCE ל-BOOL_OR כדי לטפל ב-null (no rows)
  async getLikeStatus(postId: string, userId?: string): Promise<{
    count: number;
    userLiked: boolean;
  }> {
    if (userId) {
      const result = await this.pool.query(
        `SELECT 
           COUNT(*) AS count,
           COALESCE(BOOL_OR(user_id = $2), false) AS "userLiked"
         FROM likes 
         WHERE post_id = $1 AND unliked_at IS NULL`,
        [postId, userId]
      );
      const row = result.rows[0];
      logger.info('Like status', { postId, userId, count: row.count, userLiked: row.userliked });
      return {
        count: parseInt(row.count || '0', 10),
        userLiked: row.userliked === true,
      };
    } else {
      const result = await this.pool.query(
        'SELECT COUNT(*) AS count FROM likes WHERE post_id = $1 AND unliked_at IS NULL',
        [postId]
      );
      const row = result.rows[0];
      logger.info('Like status anon', { postId, count: row.count });
      return {
        count: parseInt(row.count || '0', 10),
        userLiked: false,
      };
    }
  }
}

// ==========================================
// 🛠️ SERVICES
// ==========================================

export class CategoryService {
  constructor(private pool: Pool, private categoryRepo: CategoryRepository) {}

  async createCategory(data: types.CreateCategoryRequest, createdBy: string): Promise<any> {
    const slug = generateSlug(data.name);

    if (await this.categoryRepo.checkNameExists(data.name)) {
      throw new ConflictError('Category with this name already exists');
    }
    if (await this.categoryRepo.checkSlugExists(slug)) {
      throw new ConflictError('Category with this slug already exists');
    }

    return await this.categoryRepo.create({
      name: data.name,
      slug,
      description: data.description,
      createdBy,
    });
  }

  async getAllCategories(): Promise<any[]> {
    return await this.categoryRepo.findAll();
  }

  async getCategoryById(id: string): Promise<any> {
    const category = await this.categoryRepo.findById(id);
    if (!category) throw new NotFoundError('Category');
    return category;
  }

  async updateCategory(
    id: string,
    data: types.UpdateCategoryRequest,
    updatedBy: string
  ): Promise<any> {
    const existing = await this.categoryRepo.findById(id);
    if (!existing) throw new NotFoundError('Category');

    let slug: string | undefined;
    if (data.name) {
      slug = generateSlug(data.name);
      if (await this.categoryRepo.checkNameExists(data.name, id)) {
        throw new ConflictError('Category with this name already exists');
      }
      if (await this.categoryRepo.checkSlugExists(slug, id)) {
        throw new ConflictError('Category with this slug already exists');
      }
    }

    return await this.categoryRepo.update(
      id,
      { name: data.name, slug, description: data.description },
      updatedBy
    );
  }

  async deleteCategory(id: string, deletedBy: string): Promise<void> {
    const category = await this.categoryRepo.findById(id);
    if (!category) throw new NotFoundError('Category');
    await this.categoryRepo.softDelete(id, deletedBy);
  }

  async getCategoryPosts(
    id: string,
    queryParams: types.GetPostsQuery,
    currentUserId?: string
  ): Promise<{ items: any[]; pagination: any }> {
    const category = await this.categoryRepo.findById(id);
    if (!category) throw new NotFoundError('Category');

    const { posts, total } = await this.categoryRepo.getCategoryPosts(id, queryParams, currentUserId);
    const pagination = paginate({ page: queryParams.page || 1, limit: queryParams.limit || 10, total });

    return { items: posts, pagination };
  }
}

export class PostService {
  constructor(
    private pool: Pool,
    private postRepo: PostRepository,
    private categoryRepo: CategoryRepository
  ) {}

  async createPost(data: types.CreatePostRequest, userId: string): Promise<any> {
    if (data.categoryId) {
      const category = await this.categoryRepo.findById(data.categoryId);
      if (!category) throw new NotFoundError('Category');
    }

    const post = await this.postRepo.create({ ...data, userId });
    return await this.postRepo.findById(post.id, userId);
  }

  async getAllPosts(
    queryParams: types.GetPostsQuery,
    currentUserId?: string
  ): Promise<{ items: any[]; pagination: any }> {
    const { posts, total } = await this.postRepo.findAll(queryParams, currentUserId);
    const truncatedPosts = posts.map((post) => ({
      ...post,
      content: truncate(post.content, 300),
    }));
    const pagination = paginate({ page: queryParams.page || 1, limit: queryParams.limit || 10, total });

    return { items: truncatedPosts, pagination };
  }

  async getPostById(id: string, currentUserId?: string): Promise<any> {
    const post = await this.postRepo.findById(id, currentUserId);
    if (!post) throw new NotFoundError('Post');

    const { comments } = await this.postRepo.getPostComments(id, {
      page: 1,
      limit: 50,
      order: types.SortOrder.ASC,
    });

    return { ...post, comments };
  }

  async updatePost(
    id: string,
    data: types.UpdatePostRequest,
    userId: string,
    isAdmin: boolean
  ): Promise<any> {
    const ownerId = await this.postRepo.getPostOwner(id);
    if (!ownerId) throw new NotFoundError('Post');
    if (ownerId !== userId && !isAdmin) {
      throw new ForbiddenError('You can only edit your own posts');
    }

    if (data.categoryId !== undefined && data.categoryId !== null) {
      const category = await this.categoryRepo.findById(data.categoryId);
      if (!category) throw new NotFoundError('Category');
    }

    return await this.postRepo.update(id, data);
  }

  async deletePost(id: string, userId: string, isAdmin: boolean): Promise<void> {
    const ownerId = await this.postRepo.getPostOwner(id);
    if (!ownerId) throw new NotFoundError('Post');
    if (ownerId !== userId && !isAdmin) {
      throw new ForbiddenError('You can only delete your own posts');
    }

    await this.postRepo.softDelete(id, userId);
  }

  // ✅ תוקן: בדיקת קיום פשוטה עם לוג
  async getPostComments(
    id: string,
    queryParams: types.GetCommentsQuery,
    currentUserId?: string
  ): Promise<{ items: any[]; pagination: any }> {
    try {
      const existsResult = await this.pool.query(
        'SELECT 1 FROM posts WHERE id = $1 AND deleted_at IS NULL',
        [id]
      );
      logger.info('Post existence check for comments', { id, rowCount: existsResult.rowCount, hasRows: existsResult.rows.length > 0 });
      if ((existsResult.rowCount || 0) === 0) {
        throw new NotFoundError('Post');
      }
    } catch (error) {
      logger.error('Post existence query error', { id, error });
      throw new NotFoundError('Post');
    }

    const { comments, total } = await this.postRepo.getPostComments(id, queryParams);
    const pagination = paginate({ page: queryParams.page || 1, limit: queryParams.limit || 20, total });

    return { items: comments, pagination };
  }
}

export class CommentService {
  constructor(
    private pool: Pool,
    private postRepo: PostRepository,
    private commentRepo: CommentRepository
  ) {}

  async createComment(
    postId: string,
    data: types.CreateCommentRequest,
    userId: string
  ): Promise<any> {
    const post = await this.postRepo.findById(postId);
    if (!post) throw new NotFoundError('Post');

    const comment = await this.commentRepo.create({ content: data.content, postId, userId });
    return await this.commentRepo.findById(comment.id);
  }

  async updateComment(
    id: string,
    data: types.UpdateCommentRequest,
    userId: string,
    isAdmin: boolean
  ): Promise<any> {
    const ownerId = await this.commentRepo.getCommentOwner(id);
    if (!ownerId) throw new NotFoundError('Comment');
    if (ownerId !== userId && !isAdmin) {
      throw new ForbiddenError('You can only edit your own comments');
    }

    return await this.commentRepo.update(id, data.content);
  }

  async deleteComment(
    id: string,
    userId: string,
    isAdmin: boolean
  ): Promise<void> {
    const ownerId = await this.commentRepo.getCommentOwner(id);
    if (!ownerId) throw new NotFoundError('Comment');
    if (ownerId !== userId && !isAdmin) {
      throw new ForbiddenError('You can only delete your own comments');
    }

    await this.commentRepo.softDelete(id, userId);
  }
}

export class LikeService {
  constructor(
    private pool: Pool,
    private postRepo: PostRepository,
    private likeRepo: LikeRepository
  ) {}

  async addLike(postId: string, userId: string): Promise<any> {
    const post = await this.postRepo.findById(postId);
    if (!post) throw new NotFoundError('Post');
    return await this.likeRepo.addLike(postId, userId);
  }

  async removeLike(postId: string, userId: string): Promise<void> {
    const post = await this.postRepo.findById(postId);
    if (!post) throw new NotFoundError('Post');
    await this.likeRepo.removeLike(postId, userId);
  }

  async getLikeStatus(postId: string, userId?: string): Promise<{
    count: number;
    userLiked: boolean;
  }> {
    const post = await this.postRepo.findById(postId);
    if (!post) throw new NotFoundError('Post');
    return await this.likeRepo.getLikeStatus(postId, userId);
  }
}

// ==========================================
// 🎮 CONTROLLERS
// ==========================================

export const createCategoryController = (categoryService: CategoryService) => ({
  getAll: catchAsync(async (req: Request, res: Response) => {
    const categories = await categoryService.getAllCategories();
    sendSuccess(res, { categories });
  }),

  getById: catchAsync(async (req: Request, res: Response) => {
    const category = await categoryService.getCategoryById(req.params.id);
    sendSuccess(res, category);
  }),

  create: catchAsync(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) throw new AuthError();
    const category = await categoryService.createCategory(req.body, userId);
    sendSuccess(res, category, 'Category created successfully', 201);
  }),

  update: catchAsync(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) throw new AuthError();
    const category = await categoryService.updateCategory(req.params.id, req.body, userId);
    sendSuccess(res, category, 'Category updated successfully');
  }),

  delete: catchAsync(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) throw new AuthError();
    await categoryService.deleteCategory(req.params.id, userId);
    sendSuccess(res, undefined, 'Category deleted successfully');
  }),

  getPosts: catchAsync(async (req: Request, res: Response) => {
    const currentUserId = req.user?.id;
    const data = await categoryService.getCategoryPosts(req.params.id, req.query as any, currentUserId);
    sendSuccess(res, data);
  }),
});

export const createPostController = (postService: PostService) => ({
  getAll: catchAsync(async (req: Request, res: Response) => {
    const currentUserId = req.user?.id;
    const data = await postService.getAllPosts(req.query as any, currentUserId);
    sendSuccess(res, data);
  }),

  getById: catchAsync(async (req: Request, res: Response) => {
    const currentUserId = req.user?.id;
    const post = await postService.getPostById(req.params.id, currentUserId);
    sendSuccess(res, post);
  }),

  create: catchAsync(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) throw new AuthError();
    const post = await postService.createPost(req.body, userId);
    sendSuccess(res, post, 'Post created successfully', 201);
  }),

  update: catchAsync(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) throw new AuthError();
    const isAdmin = req.user?.isAdmin || false;
    const post = await postService.updatePost(req.params.id, req.body, userId, isAdmin);
    sendSuccess(res, post, 'Post updated successfully');
  }),

  delete: catchAsync(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) throw new AuthError();
    const isAdmin = req.user?.isAdmin || false;
    await postService.deletePost(req.params.id, userId, isAdmin);
    sendSuccess(res, undefined, 'Post deleted successfully');
  }),
 getComments: catchAsync(async (req: Request, res: Response) => {
    const currentUserId = req.user?.id;
    const data = await postService.getPostComments(
      req.params.postId, // ✅ תוקן: שונה מ-req.params.id ל-req.params.postId
      req.query as any,
      currentUserId
    );
    sendSuccess(res, data);
  }),
});

export const createCommentController = (commentService: CommentService) => ({
  create: catchAsync(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) throw new AuthError();
    const comment = await commentService.createComment(req.params.postId, req.body, userId);
    sendSuccess(res, comment, 'Comment created successfully', 201);
  }),

  update: catchAsync(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) throw new AuthError();
    const isAdmin = req.user?.isAdmin || false;
    const comment = await commentService.updateComment(req.params.id, req.body, userId, isAdmin);
    sendSuccess(res, comment, 'Comment updated successfully');
  }),

  delete: catchAsync(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) throw new AuthError();
    const isAdmin = req.user?.isAdmin || false;
    await commentService.deleteComment(req.params.id, userId, isAdmin);
    sendSuccess(res, undefined, 'Comment deleted successfully');
  }),
});

export const createLikeController = (likeService: LikeService) => ({
  getStatus: catchAsync(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    const status = await likeService.getLikeStatus(req.params.postId, userId);
    sendSuccess(res, status);
  }),

  add: catchAsync(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) throw new AuthError();
    const like = await likeService.addLike(req.params.postId, userId);
    sendSuccess(res, like, 'Post liked successfully', 201);
  }),

  remove: catchAsync(async (req: Request, res: Response) => {
    const userId = req.user?.id;
    if (!userId) throw new AuthError();
    await likeService.removeLike(req.params.postId, userId);
    sendSuccess(res, undefined, 'Like removed successfully');
  }),
});

// ==========================================
// 🛤️ ROUTES FACTORY
// ==========================================

export function createAppRoutes(pool: Pool): Router {
  const router = Router();

  const categoryRepo = new CategoryRepository(pool);
  const postRepo = new PostRepository(pool);
  const commentRepo = new CommentRepository(pool);
  const likeRepo = new LikeRepository(pool);

  const categoryService = new CategoryService(pool, categoryRepo);
  const postService = new PostService(pool, postRepo, categoryRepo);
  const commentService = new CommentService(pool, postRepo, commentRepo);
  const likeService = new LikeService(pool, postRepo, likeRepo);

  const categoryController = createCategoryController(categoryService);
  const postController = createPostController(postService);
  const commentController = createCommentController(commentService);
  const likeController = createLikeController(likeService);

  // Categories Routes
  const categoriesRouter = Router();
  categoriesRouter.get('/', validate(schemas.getCategoriesQuerySchema, 'query'), categoryController.getAll);
  categoriesRouter.get('/:id', validate(schemas.categoryIdParamSchema, 'params'), categoryController.getById);
  categoriesRouter.get('/:id/posts', validate(schemas.categoryIdParamSchema, 'params'), validate(schemas.getPostsQuerySchema, 'query'), checkAdminStatus, categoryController.getPosts);
  categoriesRouter.post('/', requireAuth, requireAdmin, validate(schemas.createCategorySchema), categoryController.create);
  categoriesRouter.put('/:id', requireAuth, requireAdmin, validate(schemas.categoryIdParamSchema, 'params'), validate(schemas.updateCategorySchema), categoryController.update);
  categoriesRouter.delete('/:id', requireAuth, requireAdmin, validate(schemas.categoryIdParamSchema, 'params'), categoryController.delete);

  // Posts Routes
  const postsRouter = Router();
  postsRouter.get('/', validate(schemas.getPostsQuerySchema, 'query'), checkAdminStatus, postController.getAll);
  postsRouter.get('/:id', validate(schemas.postIdParamSchema, 'params'), checkAdminStatus, postController.getById);
  postsRouter.post('/', requireAuth, validate(schemas.createPostSchema), postController.create);
  postsRouter.put('/:id', requireAuth, checkAdminStatus, validate(schemas.postIdParamSchema, 'params'), validate(schemas.updatePostSchema), postController.update);
  postsRouter.delete('/:id', requireAuth, checkAdminStatus, validate(schemas.postIdParamSchema, 'params'), postController.delete);

  // Comments Routes - Nested under posts
  const commentsRouter = Router({ mergeParams: true });
  commentsRouter.get('/', validate(schemas.getCommentsQuerySchema, 'query'), postController.getComments);
  commentsRouter.post('/', requireAuth, validate(schemas.createCommentSchema), commentController.create);
  commentsRouter.put('/:id', requireAuth, checkAdminStatus, validate(schemas.updateCommentSchema), commentController.update);
  commentsRouter.delete('/:id', requireAuth, checkAdminStatus, commentController.delete);

  // Likes Routes - Nested under posts
  const likesRouter = Router({ mergeParams: true });
  likesRouter.get('/', requireAuth, likeController.getStatus);
  likesRouter.post('/', requireAuth, likeController.add);
  likesRouter.delete('/', requireAuth, likeController.remove);

  // Mount nested routes
  postsRouter.use('/:postId/comments', commentsRouter);
  postsRouter.use('/:postId/likes', likesRouter);

  // Mount main routes
  router.use('/categories', categoriesRouter);
  router.use('/posts', postsRouter);

  return router;
}

export default createAppRoutes;