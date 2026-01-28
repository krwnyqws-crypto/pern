// scripts/create-super-admin.ts
// סקריפט ליצירת Super Admin ראשון - גרסה מתוקנת

import dotenv from 'dotenv';
import { Pool } from 'pg';
import * as readline from 'readline';
import { hashPassword } from '../utils/index';      
import { logger } from '../utils/core';

dotenv.config();

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function question(query: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(query, resolve);
  });
}

async function createSuperAdmin() {
  const pool = new Pool({
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
    host: process.env.PGHOST,
    port: parseInt(process.env.PGPORT || '5432'),
    database: process.env.PGDATABASE,
  });

  try {
    console.log('='.repeat(60));
    console.log('🔐 Create Super Admin User');
    console.log('='.repeat(60));
    console.log();

    // קבלת נתונים מהמשתמש
    const email = await question('Email address: ');
    const password = await question('Password (min 6 chars): ');
    const firstName = await question('First name (optional): ');
    const lastName = await question('Last name (optional): ');

    console.log();
    console.log('Creating user...');

    // בדוק אם המשתמש כבר קיים
    const existingUser = await pool.query(
      'SELECT id, email, role FROM users WHERE email = $1',
      [email]
    );

    let userId: string;

    if (existingUser.rows.length > 0) {
      console.log(`⚠️  User with email ${email} already exists.`);
      
      // ✅ בדוק אם יש לו role שגוי
      if (existingUser.rows[0].role !== 'USER') {
        console.log(`⚠️  User has role: ${existingUser.rows[0].role}`);
        console.log(`🔧 Fixing role to 'USER'...`);
        
        await pool.query(
          `UPDATE users SET role = 'USER' WHERE id = $1`,
          [existingUser.rows[0].id]
        );
        
        console.log(`✅ Role fixed to 'USER'`);
      }
      
      const useExisting = await question('Use existing user? (y/n): ');

      if (useExisting.toLowerCase() !== 'y') {
        console.log('Aborted.');
        process.exit(0);
      }

      userId = existingUser.rows[0].id;
      console.log(`Using existing user: ${userId}`);
    } else {
      // ✅ תמיד צור משתמש עם role: 'USER'
      const hashedPassword = await hashPassword(password);

      const result = await pool.query(
        `INSERT INTO users (email, password, first_name, last_name, role)
         VALUES ($1, $2, $3, $4, 'USER')
         RETURNING id, email`,
        [email, hashedPassword, firstName || null, lastName || null]
      );

      userId = result.rows[0].id;
      console.log(`✅ User created: ${result.rows[0].email} (${userId})`);
      console.log(`✅ Role set to: USER`);
    }

    // בדוק אם כבר Super Admin
    const existingAdmin = await pool.query(
      'SELECT * FROM admins WHERE user_id = $1',
      [userId]
    );

    if (existingAdmin.rows.length > 0) {
      console.log('⚠️  This user is already an admin!');
      console.log(`Current level: ${existingAdmin.rows[0].admin_level}`);

      const upgrade = await question('Upgrade to SUPER_ADMIN? (y/n): ');

      if (upgrade.toLowerCase() === 'y') {
        await pool.query(
          `UPDATE admins SET admin_level = 'SUPER_ADMIN' WHERE user_id = $1`,
          [userId]
        );
        console.log('✅ Upgraded to SUPER_ADMIN');
      } else {
        console.log('No changes made.');
      }
    } else {
      // הוסף לטבלת admins
      await pool.query(
        `INSERT INTO admins (user_id, admin_level, notes)
         VALUES ($1, 'SUPER_ADMIN', 'Created via script')`,
        [userId]
      );
      console.log('✅ SUPER_ADMIN privileges granted');
    }

    console.log();
    console.log('='.repeat(60));
    console.log('✅ Super Admin created successfully!');
    console.log('='.repeat(60));
    console.log();
    console.log('📋 Summary:');
    console.log(`   Email: ${email}`);
    console.log(`   User ID: ${userId}`);
    console.log(`   Role in users table: USER`);
    console.log(`   Admin level in admins table: SUPER_ADMIN`);
    console.log();
    console.log('⚠️  IMPORTANT: Save your credentials securely!');
    console.log();
    console.log('You can now use these credentials to login as Super Admin.');
    console.log();

  } catch (error) {
    console.error('❌ Error creating Super Admin:', error);
    process.exit(1);
  } finally {
    await pool.end();
    rl.close();
  }
}

createSuperAdmin();