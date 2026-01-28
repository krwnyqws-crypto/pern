// טעינת משתני סביבה - חשוב מאוד!
require('dotenv').config(); 
const bcrypt = require('bcrypt');
const { Client } = require('pg');

async function createAdmin() {
  // בדיקה שכל הפרטים קיימים
  if (!process.env.PGPASSWORD) {
    console.error('❌ שגיאה: PGPASSWORD לא מוגדר ב-env. וודא שקיים קובץ .env ושהוא מאוכלס.');
    return;
  }

  const client = new Client({
    host: process.env.PGHOST || 'localhost',
    port: parseInt(process.env.PGPORT) || 5432,
    database: process.env.PGDATABASE,
    user: process.env.PGUSER,
    password: String(process.env.PGPASSWORD), // וידוא שמדובר במחרוזת
  });

  try {
    await client.connect();
    console.log('✅ מחובר לבסיס הנתונים');

    const email = 'admin@example.com';
    const password = 'admin123';
    const hashedPassword = await bcrypt.hash(password, 12);

    // מחיקת משתמש קודם (פיזית כדי לנקות את הסביבה)
    await client.query('DELETE FROM users WHERE email = $1', [email]);
    console.log('🗑️  ניקוי משתמש ישן בוצע');

    // יצירת האדמין לפי הסכמה המעודכנת (בלי is_active, עם role)
    const query = `
      INSERT INTO users (email, password, first_name, last_name, role)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, email, role
    `;
    
    const values = [email, hashedPassword, 'Admin', 'Super', 'SUPER_ADMIN'];
    const result = await client.query(query, values);

    console.log('🚀 Admin נוצר בהצלחה:', result.rows[0]);
    console.log('\n🔐 פרטי התחברות:');
    console.log(`Email: ${email}`);
    console.log(`Password: ${password}`);

  } catch (error) {
    console.error('❌ שגיאה:', error.stack);
  } finally {
    await client.end();
  }
}

createAdmin();