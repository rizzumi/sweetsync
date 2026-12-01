<?php
declare(strict_types=1);

function handle_me(): never {
    ok(['user' => currentUser()]);
}

function handle_login(): never {
    $input = body();
    $username = trim((string)($input['username'] ?? ''));
    $password = (string)($input['password'] ?? '');
    if ($username === '' || $password === '') fail('Enter your username and password.');
    $stmt = db()->prepare('SELECT employee_id, password_hash, is_active FROM employee WHERE username = ? LIMIT 1');
    $stmt->execute([$username]);
    $row = $stmt->fetch();
    if (!$row || !(int)$row['is_active'] || !password_verify($password, $row['password_hash'])) {
        fail('Incorrect username or password, or this account is inactive.', 401);
    }
    session_regenerate_id(true);
    $_SESSION['employee_id'] = (int)$row['employee_id'];
    ok(['user' => currentUser()]);
}

function handle_logout(): never {
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', [
            'expires' => time() - 42000,
            'path' => $p['path'] ?: '/',
            'domain' => $p['domain'] ?? '',
            'secure' => (bool)$p['secure'],
            'httponly' => (bool)$p['httponly'],
            'samesite' => !empty($p['samesite']) ? $p['samesite'] : 'Lax',
        ]);
    }
    session_destroy();
    ok();
}

function handle_users(): never {
    requireOwner();
    $rows = db()->query('SELECT e.employee_id, e.full_name AS name, e.username, r.role_name, e.is_active FROM employee e JOIN role r ON r.role_id = e.role_id ORDER BY e.employee_id')->fetchAll();
    ok(['users' => array_map('map_user', $rows)]);
}

function handle_create_user(): never {
    requireOwner();
    $input = body();
    $name = trim((string)($input['name'] ?? ''));
    $username = trim((string)($input['username'] ?? ''));
    $password = (string)($input['password'] ?? '');
    $role = $input['role'] ?? 'staff';
    if ($name === '' || mb_strlen($name) > 100) fail('Enter a valid full name (up to 100 characters).');
    if (!preg_match('/^[A-Za-z0-9._-]{3,50}$/', $username)) fail('Username must be 3–50 characters and use letters, numbers, dots, underscores or hyphens.');
    if (strlen($password) < 8) fail('Password must be at least 8 characters.');
    if (!in_array($role, ['owner', 'staff'], true)) fail('Choose a valid account role.');
    $roleName = $role === 'owner' ? 'Owner/Admin' : 'Staff';
    $q = db()->prepare('SELECT role_id FROM role WHERE role_name = ?');
    $q->execute([$roleName]);
    $roleId = $q->fetchColumn();
    if (!$roleId) fail('The selected role is missing from the role table.', 500);
    try {
        $q = db()->prepare('INSERT INTO employee (role_id, full_name, username, password_hash, is_active) VALUES (?, ?, ?, ?, 1)');
        $q->execute([$roleId, $name, $username, password_hash($password, PASSWORD_DEFAULT)]);
    } catch (PDOException $e) {
        if (is_duplicate($e)) fail('That username is already in use.', 409);
        throw $e;
    }
    ok(['user' => ['employee_id' => (int)db()->lastInsertId(), 'name' => $name, 'username' => $username, 'role' => $role, 'is_active' => true]], 201);
}

/** Signed-in employee changes their own password. Requires the current password. */
function handle_change_password(): never {
    $user = requireUser();
    $input = body();
    $current = (string)($input['current_password'] ?? '');
    $next = (string)($input['new_password'] ?? '');
    if ($current === '') fail('Enter your current password.');
    if (strlen($next) < 8) fail('New password must be at least 8 characters.');
    if (strlen($next) > 72) fail('New password must be at most 72 characters.');
    if (!preg_match('/[A-Za-z]/', $next) || !preg_match('/\d/', $next)) fail('New password must contain at least one letter and one number.');
    if (hash_equals($current, $next)) fail('New password must be different from your current password.');

    $stmt = db()->prepare('SELECT password_hash FROM employee WHERE employee_id = ? LIMIT 1');
    $stmt->execute([$user['employee_id']]);
    $hash = $stmt->fetchColumn();
    if (!$hash || !password_verify($current, (string)$hash)) fail('Your current password is incorrect.', 403);

    $update = db()->prepare('UPDATE employee SET password_hash = ? WHERE employee_id = ?');
    $update->execute([password_hash($next, PASSWORD_DEFAULT), $user['employee_id']]);
    session_regenerate_id(true);
    ok(['message' => 'Password updated.']);
}

/** Signed-in employee updates their own display name. */
function handle_update_profile(): never {
    $user = requireUser();
    $name = str_field(body(), 'name', 100, true, 'Full name');
    $update = db()->prepare('UPDATE employee SET full_name = ? WHERE employee_id = ?');
    $update->execute([$name, $user['employee_id']]);
    ok(['user' => currentUser()]);
}
