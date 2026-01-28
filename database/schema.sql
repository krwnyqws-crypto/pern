-- ==========================================
-- 1. עדכון טבלת refresh_tokens (אם עדיין לא קיים)
-- ==========================================
DROP VIEW IF EXISTS user_stats CASCADE;
DROP VIEW IF EXISTS admin_list CASCADE;
DROP VIEW IF EXISTS categories_with_creator CASCADE;
DROP VIEW IF EXISTS active_refresh_tokens CASCADE;
DO $$ 
BEGIN
  IF NOT EXISTS (
    SELECT 1 
    FROM information_schema.columns 
    WHERE table_name = 'refresh_tokens' 
    AND column_name = 'revoked_at'
  ) THEN
    ALTER TABLE refresh_tokens 
    ADD COLUMN revoked_at TIMESTAMP WITH TIME ZONE;
    
    CREATE INDEX idx_refresh_tokens_revoked_at 
    ON refresh_tokens(revoked_at);
    
    RAISE NOTICE 'Added revoked_at column to refresh_tokens table';
  ELSE
    RAISE NOTICE 'revoked_at column already exists';
  END IF;
END $$;

-- ==========================================
-- 2. יצירת טבלת admins
-- ==========================================

CREATE TABLE IF NOT EXISTS admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  admin_level VARCHAR(20) NOT NULL CHECK (admin_level IN ('ADMIN', 'SUPER_ADMIN')),
  granted_by UUID REFERENCES users(id), -- מי העניק את ההרשאה
  granted_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- אינדקסים
CREATE INDEX IF NOT EXISTS idx_admins_user_id ON admins(user_id);
CREATE INDEX IF NOT EXISTS idx_admins_level ON admins(admin_level);

-- Trigger לעדכון updated_at
CREATE OR REPLACE FUNCTION update_admins_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_admins_updated_at ON admins;
CREATE TRIGGER update_admins_updated_at
  BEFORE UPDATE ON admins
  FOR EACH ROW
  EXECUTE FUNCTION update_admins_updated_at();

-- ==========================================
-- 3. עדכון טבלת categories
-- ==========================================

DO $$ 
BEGIN
  IF NOT EXISTS (
    SELECT 1 
    FROM information_schema.columns 
    WHERE table_name = 'categories' 
    AND column_name = 'created_by'
  ) THEN
    ALTER TABLE categories 
    ADD COLUMN created_by UUID REFERENCES users(id);
    
    CREATE INDEX idx_categories_created_by ON categories(created_by);
    
    RAISE NOTICE 'Added created_by column to categories table';
  ELSE
    RAISE NOTICE 'created_by column already exists';
  END IF;
END $$;

-- ==========================================
-- 4. עדכון View: user_stats
-- ==========================================

CREATE OR REPLACE VIEW user_stats AS
SELECT 
  u.id,
  u.email,
  u.first_name AS "firstName",
  u.last_name AS "lastName",
  u.role,
  CASE 
    WHEN a.admin_level IS NOT NULL THEN a.admin_level
    ELSE 'USER'
  END AS "effectiveRole",
  (a.admin_level IS NOT NULL) AS "isAdmin",
  a.admin_level AS "adminLevel",
  a.granted_at AS "adminGrantedAt",
  u.created_at AS "createdAt",
  u.updated_at AS "updatedAt",
  COUNT(DISTINCT p.id) AS posts_count,
  COUNT(DISTINCT c.id) AS comments_count,
  COALESCE(SUM(p.like_count), 0) AS likes_received
FROM users u
LEFT JOIN admins a ON u.id = a.user_id
LEFT JOIN posts p ON u.id = p.user_id AND p.deleted_at IS NULL
LEFT JOIN comments c ON u.id = c.user_id AND c.deleted_at IS NULL
WHERE u.deleted_at IS NULL
GROUP BY u.id, u.email, u.first_name, u.last_name, u.role, u.created_at, u.updated_at, 
         a.admin_level, a.granted_at;

-- ==========================================
-- 5. View: admin_list (רשימת כל האדמינים)
-- ==========================================

CREATE OR REPLACE VIEW admin_list AS
SELECT 
  a.id,
  a.user_id AS "userId",
  u.email,
  u.first_name AS "firstName",
  u.last_name AS "lastName",
  a.admin_level AS "adminLevel",
  a.granted_by AS "grantedBy",
  granter.email AS "grantedByEmail",
  granter.first_name AS "grantedByFirstName",
  granter.last_name AS "grantedByLastName",
  a.granted_at AS "grantedAt",
  a.notes,
  a.created_at AS "createdAt"
FROM admins a
JOIN users u ON a.user_id = u.id
LEFT JOIN users granter ON a.granted_by = granter.id
WHERE u.deleted_at IS NULL
ORDER BY a.granted_at DESC;

-- ==========================================
-- 6. View: categories_with_creator
-- ==========================================

CREATE OR REPLACE VIEW categories_with_creator AS
SELECT 
  c.id,
  c.name,
  c.slug,
  c.description,
  c.created_by AS "createdBy",
  u.email AS "creatorEmail",
  u.first_name AS "creatorFirstName",
  u.last_name AS "creatorLastName",
  c.created_at AS "createdAt",
  c.updated_at AS "updatedAt",
  COUNT(p.id) AS post_count
FROM categories c
LEFT JOIN users u ON c.created_by = u.id
LEFT JOIN posts p ON c.id = p.category_id AND p.deleted_at IS NULL
GROUP BY c.id, c.name, c.slug, c.description, c.created_by, c.created_at, c.updated_at,
         u.email, u.first_name, u.last_name
ORDER BY c.created_at DESC;

-- ==========================================
-- 7. פונקציה: בדיקה אם משתמש הוא אדמין
-- ==========================================

CREATE OR REPLACE FUNCTION is_admin(check_user_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM admins WHERE user_id = check_user_id
  );
END;
$$ LANGUAGE plpgsql;

-- ==========================================
-- 8. פונקציה: בדיקה אם משתמש הוא super admin
-- ==========================================

CREATE OR REPLACE FUNCTION is_super_admin(check_user_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM admins 
    WHERE user_id = check_user_id 
    AND admin_level = 'SUPER_ADMIN'
  );
END;
$$ LANGUAGE plpgsql;

-- ==========================================
-- 9. פונקציה: קבלת רמת אדמין
-- ==========================================

CREATE OR REPLACE FUNCTION get_admin_level(check_user_id UUID)
RETURNS VARCHAR AS $$
DECLARE
  level VARCHAR;
BEGIN
  SELECT admin_level INTO level
  FROM admins
  WHERE user_id = check_user_id;
  
  RETURN COALESCE(level, 'USER');
END;
$$ LANGUAGE plpgsql;

-- ==========================================
-- 10. יצירת Super Admin ראשון (דוגמה - עדכן לפי הצורך)
-- ==========================================

-- הערה: זה סקריפט לדוגמה בלבד
-- תצטרך להריץ אותו ידנית עם פרטי המשתמש האמיתיים

/*
-- שלב 1: צור משתמש (או מצא קיים)
INSERT INTO users (email, password, first_name, last_name, role)
VALUES (
  'superadmin@example.com', 
  '$2b$10$...', -- הסיסמה המוצפנת
  'Super', 
  'Admin', 
  'USER'
)
ON CONFLICT (email) DO NOTHING
RETURNING id;

-- שלב 2: הוסף לטבלת admins (השתמש ב-ID שקיבלת למעלה)
INSERT INTO admins (user_id, admin_level, notes)
VALUES (
  '...user-id-here...', 
  'SUPER_ADMIN', 
  'Initial super admin created via SQL'
)
ON CONFLICT (user_id) DO NOTHING;
*/

-- ==========================================
-- 11. פונקציית ניקוי טוקנים (מהקוד המקורי)
-- ==========================================

CREATE OR REPLACE FUNCTION cleanup_expired_refresh_tokens()
RETURNS TABLE(
  deleted_count BIGINT,
  revoked_count BIGINT
) AS $$
DECLARE
  deleted_cnt BIGINT;
  revoked_cnt BIGINT;
BEGIN
  DELETE FROM refresh_tokens 
  WHERE expires_at < NOW() - INTERVAL '30 days';
  
  GET DIAGNOSTICS deleted_cnt = ROW_COUNT;
  
  SELECT COUNT(*) INTO revoked_cnt
  FROM refresh_tokens
  WHERE revoked_at IS NOT NULL;
  
  RETURN QUERY SELECT deleted_cnt, revoked_cnt;
END;
$$ LANGUAGE plpgsql;

-- ==========================================
-- 12. View: active_refresh_tokens
-- ==========================================

CREATE OR REPLACE VIEW active_refresh_tokens AS
SELECT 
  rt.id,
  rt.user_id,
  rt.token,
  rt.expires_at,
  rt.created_at,
  u.email as user_email,
  u.role as user_role,
  EXTRACT(EPOCH FROM (rt.expires_at - NOW())) / 3600 as hours_until_expiry
FROM refresh_tokens rt
JOIN users u ON rt.user_id = u.id
WHERE rt.revoked_at IS NULL 
  AND rt.expires_at > NOW()
ORDER BY rt.created_at DESC;

-- ==========================================
-- סיום
-- ==========================================

-- אפשר להריץ בדיקה:
SELECT 'Schema updated successfully!' AS status;