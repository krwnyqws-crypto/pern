// test-api-complete.js
// ✅ Full API Testing Suite - All Endpoints
// Updated for nested routes: /posts/:postId/comments & /posts/:postId/likes

const BASE_URL = 'http://localhost:3005/api';

// ==========================================
// Colors & Logging
// ==========================================
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
  gray: '\x1b[90m',
};

const log = (title, status, data, timeMs) => {
  const color = status >= 200 && status < 300 ? colors.green : colors.red;
  const icon = status >= 200 && status < 300 ? '✅' : '❌';
  console.log(`\n${color}${icon} ${title} (${status}) - ${timeMs}ms${colors.reset}`);
  if (data && Object.keys(data).length > 0) {
    console.log(`${colors.gray}${JSON.stringify(data, null, 2)}${colors.reset}`);
  }
};

const section = (title) => {
  console.log(`\n${colors.cyan}${'='.repeat(80)}`);
  console.log(`  ${title}`);
  console.log(`${'='.repeat(80)}${colors.reset}`);
};

const subsection = (title) => {
  console.log(`\n${colors.blue}━━━ ${title} ━━━${colors.reset}`);
};

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// ==========================================
// Test Results Tracking
// ==========================================
const testResults = {
  total: 0,
  passed: 0,
  failed: 0,
  tests: []
};

const recordTest = (name, passed, status, message = '') => {
  testResults.total++;
  if (passed) testResults.passed++;
  else testResults.failed++;
  testResults.tests.push({ name, passed, status, message });
};

// ==========================================
// Main Test Suite
// ==========================================
async function runAllTests() {
  const timestamp = Date.now();
  
  const users = {
    user1: {
      email: `user1-${timestamp}@test.com`,
      password: 'Password123!',
      firstName: 'John',
      lastName: 'Doe',
      token: '',
      refreshToken: '',
      id: ''
    },
    user2: {
      email: `user2-${timestamp}@test.com`,
      password: 'Password456!',
      firstName: 'Jane',
      lastName: 'Smith',
      token: '',
      id: ''
    },
    admin: {
      email: `admin-${timestamp}@test.com`,
      password: 'AdminPass789!',
      token: '',
      id: ''
    },
    superAdmin: {
      email: 'superadmin@example.com', // Pre-created
      password: 'superadmin123',
      token: '',
      id: ''
    }
  };

  const resources = {
    categoryId: '',
    postId: '',
    post2Id: '',
    commentId: '',
  };

  try {
    console.log(`${colors.magenta}${colors.bright}
╔═══════════════════════════════════════════════════════════════════════════╗
║                    🚀 Complete API Test Suite 🚀                         ║
╚═══════════════════════════════════════════════════════════════════════════╝
${colors.reset}`);

    console.log(`${colors.gray}🕐 Start Time: ${new Date().toISOString()}${colors.reset}`);
    console.log(`${colors.gray}🌐 Base URL: ${BASE_URL}${colors.reset}\n`);

    // ==========================================
    // Phase 1: Health & Basic Auth
    // ==========================================
    section('📝 Phase 1: Health & Authentication');

    subsection('1.1 Health Check');
    let start = Date.now();
    let res = await fetch(BASE_URL.replace('/api', '/health'));
    let data = await res.json();
    log('Health Check', res.status, data, Date.now() - start);
    recordTest('Health Check', res.status === 200, res.status);
    await delay(200);

    subsection('1.2 Database Health Check');
    start = Date.now();
    res = await fetch(BASE_URL.replace('/api', '/health/db'));
    data = await res.json();
    log('DB Health Check', res.status, data, Date.now() - start);
    recordTest('DB Health Check', res.status === 200, res.status);
    await delay(200);

    subsection('1.3 Register User 1');
    start = Date.now();
    res = await fetch(`${BASE_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: users.user1.email,
        password: users.user1.password,
        firstName: users.user1.firstName,
        lastName: users.user1.lastName,
      }),
    });
    data = await res.json();
    log('Register User 1', res.status, data, Date.now() - start);
    if (data.success) {
      users.user1.token = data.data.token;
      users.user1.refreshToken = data.data.refreshToken;
      users.user1.id = data.data.user.id;
      recordTest('Register User 1', true, res.status);
    } else {
      recordTest('Register User 1', false, res.status, data.error?.message);
    }
    await delay(300);

    subsection('1.4 Register User 2');
    start = Date.now();
    res = await fetch(`${BASE_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: users.user2.email,
        password: users.user2.password,
        firstName: users.user2.firstName,
        lastName: users.user2.lastName,
      }),
    });
    data = await res.json();
    log('Register User 2', res.status, data, Date.now() - start);
    if (data.success) {
      users.user2.token = data.data.token;
      users.user2.id = data.data.user.id;
      recordTest('Register User 2', true, res.status);
    } else {
      recordTest('Register User 2', false, res.status, data.error?.message);
    }
    await delay(300);

    subsection('1.5 Login as Super Admin');
    start = Date.now();
    res = await fetch(`${BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: users.superAdmin.email,
        password: users.superAdmin.password,
      }),
    });
    data = await res.json();
    log('Login Super Admin', res.status, data, Date.now() - start);
    if (data.success) {
      users.superAdmin.token = data.data.token;
      users.superAdmin.id = data.data.user.id;
      recordTest('Login Super Admin', true, res.status);
    } else {
      console.log(`${colors.yellow}⚠️  Super Admin not found. Run: npm run create-super-admin${colors.reset}`);
      recordTest('Login Super Admin', false, res.status, 'Not found');
    }
    await delay(300);

    subsection('1.6 Test Refresh Token');
    start = Date.now();
    res = await fetch(`${BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refreshToken: users.user1.refreshToken,
      }),
    });
    data = await res.json();
    log('Refresh Token', res.status, data, Date.now() - start);
    if (data.success) {
      users.user1.token = data.data.token;
      users.user1.refreshToken = data.data.refreshToken;
      recordTest('Refresh Token', true, res.status);
    } else {
      recordTest('Refresh Token', false, res.status);
    }
    await delay(300);

    subsection('1.7 Get Current User Profile');
    start = Date.now();
    res = await fetch(`${BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Get Profile (/auth/me)', res.status, data, Date.now() - start);
    recordTest('Get Profile', res.status === 200, res.status);
    await delay(300);

    subsection('1.8 Update Profile');
    start = Date.now();
    res = await fetch(`${BASE_URL}/auth/me`, {
      method: 'PUT',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.user1.token}` 
      },
      body: JSON.stringify({
        firstName: 'Johnny',
      }),
    });
    data = await res.json();
    log('Update Profile', res.status, data, Date.now() - start);
    recordTest('Update Profile', res.status === 200, res.status);
    await delay(300);

    subsection('1.9 Change Password');
    start = Date.now();
    res = await fetch(`${BASE_URL}/auth/password`, {
      method: 'PUT',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.user1.token}` 
      },
      body: JSON.stringify({
        oldPassword: users.user1.password,
        newPassword: 'NewPassword123!',
      }),
    });
    data = await res.json();
    log('Change Password', res.status, data, Date.now() - start);
    recordTest('Change Password', res.status === 200, res.status);
    
    // Re-login with new password
    if (res.status === 200) {
      users.user1.password = 'NewPassword123!';
      res = await fetch(`${BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: users.user1.email,
          password: users.user1.password,
        }),
      });
      data = await res.json();
      if (data.success) users.user1.token = data.data.token;
    }
    await delay(300);

    // ==========================================
    // Phase 2: Admin Management
    // ==========================================
    section('👑 Phase 2: Admin Management');

    subsection('2.1 Grant ADMIN to User 1');
    start = Date.now();
    res = await fetch(`${BASE_URL}/admin/grant`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.superAdmin.token}`
      },
      body: JSON.stringify({
        userId: users.user1.id,
        adminLevel: 'ADMIN',
        notes: 'Test admin grant'
      }),
    });
    data = await res.json();
    log('Grant ADMIN', res.status, data, Date.now() - start);
    recordTest('Grant ADMIN', res.status === 200, res.status);

    // Re-login to get admin token
    if (res.status === 200) {
      res = await fetch(`${BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: users.user1.email,
          password: users.user1.password,
        }),
      });
      data = await res.json();
      if (data.success) users.user1.token = data.data.token;
    }
    await delay(300);

    subsection('2.2 Get All Admins');
    start = Date.now();
    res = await fetch(`${BASE_URL}/admin`, {
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Get Admins List', res.status, data, Date.now() - start);
    recordTest('Get Admins', res.status === 200, res.status);
    await delay(300);

    // ==========================================
    // Phase 3: Users Management
    // ==========================================
    section('👥 Phase 3: Users Management');

    subsection('3.1 Get All Users (Admin only)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/users?page=1&limit=10`, {
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Get Users List', res.status, data, Date.now() - start);
    recordTest('Get Users List', res.status === 200, res.status);
    await delay(300);

    subsection('3.2 Get User By ID');
    start = Date.now();
    res = await fetch(`${BASE_URL}/users/${users.user2.id}`, {
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Get User By ID', res.status, data, Date.now() - start);
    recordTest('Get User By ID', res.status === 200, res.status);
    await delay(300);

    subsection('3.3 Search Users');
    start = Date.now();
    res = await fetch(`${BASE_URL}/users?search=Jane&limit=5`, {
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Search Users', res.status, data, Date.now() - start);
    recordTest('Search Users', res.status === 200, res.status);
    await delay(300);

    // ==========================================
    // Phase 4: Categories
    // ==========================================
    section('📂 Phase 4: Categories');

    subsection('4.1 Create Category (Admin only)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/categories`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.user1.token}`
      },
      body: JSON.stringify({
        name: `Technology-${timestamp}`,
        description: 'All about tech'
      }),
    });
    data = await res.json();
    log('Create Category', res.status, data, Date.now() - start);
    if (data.success) {
      resources.categoryId = data.data.id;
      recordTest('Create Category', true, res.status);
    } else {
      recordTest('Create Category', false, res.status);
    }
    await delay(300);

    subsection('4.2 Get All Categories');
    start = Date.now();
    res = await fetch(`${BASE_URL}/categories`);
    data = await res.json();
    log('Get Categories', res.status, data, Date.now() - start);
    recordTest('Get Categories', res.status === 200, res.status);
    await delay(300);

    subsection('4.3 Get Category By ID');
    start = Date.now();
    res = await fetch(`${BASE_URL}/categories/${resources.categoryId}`);
    data = await res.json();
    log('Get Category By ID', res.status, data, Date.now() - start);
    recordTest('Get Category By ID', res.status === 200, res.status);
    await delay(300);

    subsection('4.4 Update Category');
    start = Date.now();
    res = await fetch(`${BASE_URL}/categories/${resources.categoryId}`, {
      method: 'PUT',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.user1.token}`
      },
      body: JSON.stringify({
        description: 'Updated description'
      }),
    });
    data = await res.json();
    log('Update Category', res.status, data, Date.now() - start);
    recordTest('Update Category', res.status === 200, res.status);
    await delay(300);

    // ==========================================
    // Phase 5: Posts
    // ==========================================
    section('📝 Phase 5: Posts');

    subsection('5.1 Create Post (User 2)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.user2.token}`
      },
      body: JSON.stringify({
        title: 'My First Blog Post',
        content: 'This is a comprehensive test post with detailed content about technology and innovation.',
        imageUrls: ['https://example.com/image1.jpg', 'https://example.com/image2.jpg'],
        categoryId: resources.categoryId
      }),
    });
    data = await res.json();
    log('Create Post', res.status, data, Date.now() - start);
    if (data.success) {
      resources.postId = data.data.id;
      recordTest('Create Post', true, res.status);
    } else {
      recordTest('Create Post', false, res.status);
    }
    await delay(300);

    subsection('5.2 Create Second Post (User 1)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.user1.token}`
      },
      body: JSON.stringify({
        title: 'Admin Post',
        content: 'This post is created by an admin user.',
        categoryId: resources.categoryId
      }),
    });
    data = await res.json();
    log('Create Post 2', res.status, data, Date.now() - start);
    if (data.success) {
      resources.post2Id = data.data.id;
      recordTest('Create Post 2', true, res.status);
    }
    await delay(300);

    subsection('5.3 Get All Posts');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts?page=1&limit=10`);
    data = await res.json();
    log('Get Posts List', res.status, data, Date.now() - start);
    recordTest('Get Posts List', res.status === 200 && data.data?.items, res.status);
    await delay(300);

    subsection('5.4 Get Post By ID (with comments)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}`);
    data = await res.json();
    log('Get Post Detail', res.status, data, Date.now() - start);
    recordTest('Get Post Detail', res.status === 200, res.status);
    await delay(300);

    subsection('5.5 Search Posts');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts?search=Blog&limit=5`);
    data = await res.json();
    log('Search Posts', res.status, data, Date.now() - start);
    recordTest('Search Posts', res.status === 200, res.status);
    await delay(300);

    subsection('5.6 Filter Posts By Category');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts?categoryId=${resources.categoryId}`);
    data = await res.json();
    log('Filter Posts By Category', res.status, data, Date.now() - start);
    recordTest('Filter By Category', res.status === 200, res.status);
    await delay(300);

    subsection('5.7 Filter Posts By User');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts?userId=${users.user2.id}`);
    data = await res.json();
    log('Filter Posts By User', res.status, data, Date.now() - start);
    recordTest('Filter By User', res.status === 200, res.status);
    await delay(300);

    subsection('5.8 Sort Posts By Likes');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts?sortBy=likes&order=desc`);
    data = await res.json();
    log('Sort By Likes', res.status, data, Date.now() - start);
    recordTest('Sort By Likes', res.status === 200, res.status);
    await delay(300);

    subsection('5.9 Update Post (Owner)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}`, {
      method: 'PUT',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.user2.token}`
      },
      body: JSON.stringify({
        title: 'Updated Title: My First Blog Post'
      }),
    });
    data = await res.json();
    log('Update Post (Owner)', res.status, data, Date.now() - start);
    recordTest('Update Post (Owner)', res.status === 200, res.status);
    await delay(300);

    subsection('5.10 Try Update Post (Non-Owner) - Should Fail');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}`, {
      method: 'PUT',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.user1.token}` // Different user (but admin)
      },
      body: JSON.stringify({
        title: 'Trying to hijack'
      }),
    });
    data = await res.json();
    log('Update Post (Admin)', res.status, data, Date.now() - start);
    recordTest('Update Post (Admin)', res.status === 200, res.status); // Admin can edit
    await delay(300);

    subsection('5.11 Get Category Posts');
    start = Date.now();
    res = await fetch(`${BASE_URL}/categories/${resources.categoryId}/posts`);
    data = await res.json();
    log('Get Category Posts', res.status, data, Date.now() - start);
    recordTest('Get Category Posts', res.status === 200, res.status);
    await delay(300);

    subsection('5.12 Get User Posts');
    start = Date.now();
    res = await fetch(`${BASE_URL}/users/${users.user2.id}/posts`, {
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Get User Posts', res.status, data, Date.now() - start);
    recordTest('Get User Posts', res.status === 200, res.status);
    await delay(300);

    // ==========================================
    // Phase 6: Comments (✅ Nested Routes)
    // ==========================================
    section('💬 Phase 6: Comments');

    subsection('6.1 Create Comment on Post');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/comments`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.user1.token}`
      },
      body: JSON.stringify({
        content: 'Great post! Very informative.'
      }),
    });
    data = await res.json();
    log('Create Comment', res.status, data, Date.now() - start);
    if (data.success) {
      resources.commentId = data.data.id;
      recordTest('Create Comment', true, res.status);
    } else {
      recordTest('Create Comment', false, res.status);
    }
    await delay(300);

    subsection('6.2 Create Second Comment');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/comments`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.user2.token}`
      },
      body: JSON.stringify({
        content: 'Thanks for reading!'
      }),
    });
    data = await res.json();
    log('Create Comment 2', res.status, data, Date.now() - start);
    recordTest('Create Comment 2', res.status === 201, res.status);
    await delay(300);

    subsection('6.3 Get Post Comments');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/comments?page=1&limit=20`);
    data = await res.json();
    log('Get Post Comments', res.status, data, Date.now() - start);
    recordTest('Get Comments', res.status === 200 && data.data?.items, res.status);
    await delay(300);

    subsection('6.4 Update Comment (Owner)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/comments/${resources.commentId}`, {
      method: 'PUT',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.user1.token}`
      },
      body: JSON.stringify({
        content: 'Updated comment: Amazing post!'
      })
    });
    data = await res.json();
    log('Update Comment', res.status, data, Date.now() - start);
    recordTest('Update Comment', res.status === 200, res.status);
    await delay(300);

    // ==========================================
    // Phase 7: Likes (✅ Nested Routes)
    // ==========================================
    section('❤️ Phase 7: Likes');

    subsection('7.1 Like Post (User 1)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/likes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Like Post', res.status, data, Date.now() - start);
    recordTest('Like Post', res.status === 201, res.status);
    await delay(300);

    subsection('7.2 Get Like Status (Authenticated)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/likes`, {
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Get Like Status', res.status, data, Date.now() - start);
    recordTest('Get Like Status', res.status === 200 && data.data?.userLiked === true, res.status);
    await delay(300);

    subsection('7.3 Get Like Status (Unauthenticated)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/likes`);
    data = await res.json();
    log('Get Like Status (Anon)', res.status, data, Date.now() - start);
    recordTest('Get Like Status (Anon)', res.status === 200, res.status);
    await delay(300);

    subsection('7.4 Like Same Post Again - Should Fail');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/likes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Like Again (Should Fail)', res.status, data, Date.now() - start);
    recordTest('Like Again (Conflict)', res.status === 409 || res.status === 400, res.status);
    await delay(300);

    subsection('7.5 Unlike Post');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/likes`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Unlike Post', res.status, data, Date.now() - start);
    recordTest('Unlike Post', res.status === 200, res.status);
    await delay(300);

    subsection('7.6 Toggle Like (Should Like)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/likes`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Toggle Like (Like)', res.status, data, Date.now() - start);
    recordTest('Toggle Like', res.status === 200 && data.data?.userLiked === true, res.status);
    await delay(300);

    subsection('7.7 Toggle Like (Should Unlike)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/likes`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Toggle Like (Unlike)', res.status, data, Date.now() - start);
    recordTest('Toggle Unlike', res.status === 200 && data.data?.userLiked === false, res.status);
    await delay(300);

    subsection('7.8 Like from User 2');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/likes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${users.user2.token}` },
    });
    data = await res.json();
    log('Like from User 2', res.status, data, Date.now() - start);
    recordTest('Like from User 2', res.status === 201, res.status);
    await delay(300);

    // ==========================================
    // Phase 8: Cleanup & Deletions
    // ==========================================
    section('🗑️ Phase 8: Cleanup & Deletions');

    subsection('8.1 Delete Comment');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}/comments/${resources.commentId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Delete Comment', res.status, data, Date.now() - start);
    recordTest('Delete Comment', res.status === 200, res.status);
    await delay(300);

    subsection('8.2 Delete Post (Owner)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.postId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${users.user2.token}` },
    });
    data = await res.json();
    log('Delete Post (Owner)', res.status, data, Date.now() - start);
    recordTest('Delete Post (Owner)', res.status === 200, res.status);
    await delay(300);

    subsection('8.3 Delete Post 2 (Admin)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/posts/${resources.post2Id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Delete Post (Admin)', res.status, data, Date.now() - start);
    recordTest('Delete Post (Admin)', res.status === 200, res.status);
    await delay(300);

    subsection('8.4 Delete Category');
    start = Date.now();
    res = await fetch(`${BASE_URL}/categories/${resources.categoryId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${users.user1.token}` },
    });
    data = await res.json();
    log('Delete Category', res.status, data, Date.now() - start);
    recordTest('Delete Category', res.status === 200, res.status);
    await delay(300);

    subsection('8.5 Revoke Admin from User 1');
    start = Date.now();
    res = await fetch(`${BASE_URL}/admin/revoke`, {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json',
        Authorization: `Bearer ${users.superAdmin.token}`
      },
      body: JSON.stringify({
        userId: users.user1.id,
      }),
    });
    data = await res.json();
    log('Revoke Admin', res.status, data, Date.now() - start);
    recordTest('Revoke Admin', res.status === 200, res.status);
    await delay(300);

    subsection('8.6 Delete User Account (Self)');
    start = Date.now();
    res = await fetch(`${BASE_URL}/auth/me`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${users.user2.token}` },
    });
    data = await res.json();
    log('Delete Account (Self)', res.status, data, Date.now() - start);
    recordTest('Delete Account (Self)', res.status === 200, res.status);
    await delay(500);

    // ==========================================
    // Summary
    // ==========================================
    printSummary();

  } catch (err) {
    console.error(`${colors.red}Critical Error: ${err.message}${colors.reset}`);
    console.error(err.stack);
    process.exit(1);
  }
}

// ==========================================
// Summary Function
// ==========================================
function printSummary() {
  console.log(`\n${colors.magenta}${colors.bright}
╔═══════════════════════════════════════════════════════════════════════════╗
║                         ✅ Tests Completed! ✅                            ║
╚═══════════════════════════════════════════════════════════════════════════╝
${colors.reset}`);

  const passRate = ((testResults.passed / testResults.total) * 100).toFixed(1);
  const passColor = passRate >= 95 ? colors.green : passRate >= 80 ? colors.yellow : colors.red;

  console.log(`${colors.cyan}📊 Summary:${colors.reset}`);
  console.log(`   Total: ${testResults.total}`);
  console.log(`   Passed: ${colors.green}${testResults.passed}${colors.reset}`);
  console.log(`   Failed: ${colors.red}${testResults.failed}${colors.reset}`);
  console.log(`   Pass Rate: ${passColor}${passRate}%${colors.reset}\n`);

  if (testResults.failed > 0) {
    console.log(`${colors.red}Failed Tests:${colors.reset}`);
    testResults.tests.filter(t => !t.passed).forEach(t => {
      console.log(`   ❌ ${t.name} (${t.status}) ${t.message ? '- ' + t.message : ''}`);
    });
  } else {
    console.log(`${colors.green}${colors.bright}🎉 All tests passed successfully!${colors.reset}`);
  }

  console.log(`\n${colors.gray}🕐 End Time: ${new Date().toISOString()}${colors.reset}`);
}

// Run tests
runAllTests();