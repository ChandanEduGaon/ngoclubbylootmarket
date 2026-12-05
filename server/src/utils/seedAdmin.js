const bcrypt = require('bcryptjs');
const db = require('../config/database');
const { nextAccountId } = require('./accountId');

// Creates the first admin only when the database has none.
// Production: requires ADMIN_EMAIL + ADMIN_PASSWORD in the env (no default
// password is ever used). Development: falls back to admin@loot.com / admin123.
const seedAdmin = async () => {
  try {
    const [existingAdmin] = await db.pool.query('SELECT id FROM users WHERE is_admin = 1 LIMIT 1');
    if (existingAdmin.length > 0) {
      console.log('Admin user already exists');
      return;
    }

    const isProd = process.env.NODE_ENV === 'production';
    const email = process.env.ADMIN_EMAIL || (isProd ? '' : 'admin@loot.com');
    const password = process.env.ADMIN_PASSWORD || (isProd ? '' : 'admin123');
    if (!email || !password) {
      console.warn('[SEED] No admin exists. Set ADMIN_EMAIL and ADMIN_PASSWORD in server/.env and restart to create one.');
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);

    // Bind the bootstrap admin to the Super Admin role (seeded by
    // ensureRbacSchema, which runs before this) so it always has full access.
    const [superRole] = await db.pool.query(
      'SELECT id FROM admin_roles WHERE is_system = 1 ORDER BY id ASC LIMIT 1'
    );
    const superRoleId = superRole.length ? superRole[0].id : null;

    await db.pool.query(
      `INSERT INTO users (account_id, username, email, password_hash, balance, is_admin, admin_role_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [await nextAccountId(), 'admin', email, passwordHash, 0, true, superRoleId]
    );

    console.log(`Admin user created: ${email}`);
  } catch (error) {
    // Admin might already exist from SQL init
    if (error.code === 'ER_DUP_ENTRY') {
      console.log('Admin user already exists');
    } else {
      console.error('Error seeding admin:', error);
    }
  }
};

module.exports = seedAdmin;
