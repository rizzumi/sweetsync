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
    $user = currentUser();
    record_audit($user, 'login', 'employee', $user['employee_id'] ?? null, 'Signed in to SweetSync');
    ok(['user' => $user]);
}

function handle_logout(): never {
    $user = currentUser();
    if ($user) {
        record_audit($user, 'logout', 'employee', $user['employee_id'], 'Signed out of SweetSync');
    }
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

function handle_branches(): never {
    $user = requireUser();
    assert_branch_schema_consistent();
    $enabled = branch_feature_ready();
    if (!$enabled) {
        ok([
            'branch_enabled' => false,
            'branches' => [],
        ]);
    }
    if ($user['role'] === 'owner') {
        ok([
            'branch_enabled' => true,
            'branches' => list_branches(true),
        ]);
    }
    $assignedId = resolve_read_branch_id($user, null);
    ok([
        'branch_enabled' => true,
        'branches' => $assignedId ? array_values(array_filter([find_branch($assignedId, true)])) : [],
    ]);
}

function handle_branch_save(): never {
    $actor = requireOwner();
    if (!branch_feature_ready()) {
        fail('Multi-branch support is not enabled yet. Run migrations/004_branches_and_test_data.sql first.', 503);
    }

    $in = body();
    $branchId = int_value($in['branch_id'] ?? null);
    if (!$branchId || $branchId < 1) fail('Invalid branch.');

    $branchName = str_field($in, 'branch_name', 80, true, 'Branch name');
    $address = str_field($in, 'address', 255, false, 'Branch address');
    $phone = str_field($in, 'phone', 30, false, 'Branch phone');
    if ($phone !== null && !preg_match('/^[0-9+()\-\s]{7,30}$/', $phone)) {
        fail('Enter a valid branch phone number (digits, spaces, +, - and parentheses only).');
    }

    try {
        tx(function (PDO $pdo) use ($actor, $branchId, $branchName, $address, $phone) {
            $lock = $pdo->prepare('SELECT branch_id, branch_code, branch_name FROM branch WHERE branch_id = ? FOR UPDATE');
            $lock->execute([$branchId]);
            $existing = $lock->fetch();
            if (!$existing) fail('Branch not found.', 404);

            $upd = $pdo->prepare('UPDATE branch SET branch_name = ?, address = ?, phone = ? WHERE branch_id = ?');
            $upd->execute([$branchName, $address, $phone, $branchId]);

            record_audit(
                $actor,
                'branch_update',
                'branch',
                $branchId,
                "Updated {$existing['branch_code']} ($branchName) branch details",
                $pdo,
                $branchId
            );
        });
    } catch (PDOException $e) {
        if (is_duplicate($e)) fail('Another branch already uses that branch name.', 409);
        throw $e;
    }

    ok([
        'branch' => find_branch($branchId, false),
        'branches' => list_branches(true),
    ]);
}

function handle_users(): never {
    requireOwner();
    $hasBranch = branch_feature_ready();
    $sql = $hasBranch
        ? 'SELECT e.employee_id, e.full_name AS name, e.username, r.role_name, e.is_active,
                  e.branch_id, b.branch_code, b.branch_name
           FROM employee e
           JOIN role r ON r.role_id = e.role_id
           LEFT JOIN branch b ON b.branch_id = e.branch_id
           ORDER BY e.employee_id'
        : 'SELECT e.employee_id, e.full_name AS name, e.username, r.role_name, e.is_active
           FROM employee e
           JOIN role r ON r.role_id = e.role_id
           ORDER BY e.employee_id';
    $rows = db()->query($sql)->fetchAll();
    ok(['users' => array_map('map_user', $rows)]);
}

function handle_create_user(): never {
    $actor = requireOwner();
    $input = body();
    $name = trim((string)($input['name'] ?? ''));
    $username = trim((string)($input['username'] ?? ''));
    $password = (string)($input['password'] ?? '');
    $role = $input['role'] ?? 'staff';
    if ($name === '' || mb_strlen($name) > 100) fail('Enter a valid full name (up to 100 characters).');
    if (!preg_match('/^[A-Za-z0-9._-]{3,50}$/', $username)) fail('Username must be 3–50 characters and use letters, numbers, dots, underscores or hyphens.');
    if (strlen($password) < 8) fail('Password must be at least 8 characters.');
    if (!in_array($role, ['owner', 'staff'], true)) fail('Choose a valid account role.');

    $hasBranch = branch_feature_ready();
    $branchId = null;
    $branchInfo = null;
    if ($hasBranch && $role === 'staff') {
        $branchId = int_value($input['branch_id'] ?? null);
        if (!$branchId || $branchId < 1) {
            fail('Select an assigned branch (Cabiao or Pampanga) for staff accounts.', 422);
        }
        $branchInfo = find_branch($branchId, true);
        if (!$branchInfo) {
            fail('Selected branch does not exist or is inactive.', 422);
        }
    }

    $roleName = $role === 'owner' ? 'Owner/Admin' : 'Staff';
    $q = db()->prepare('SELECT role_id FROM role WHERE role_name = ?');
    $q->execute([$roleName]);
    $roleId = $q->fetchColumn();
    if (!$roleId) fail('The selected role is missing from the role table.', 500);

    try {
        if ($hasBranch) {
            $q = db()->prepare('INSERT INTO employee (role_id, branch_id, full_name, username, password_hash, is_active) VALUES (?, ?, ?, ?, ?, 1)');
            $q->execute([$roleId, $branchId, $name, $username, password_hash($password, PASSWORD_DEFAULT)]);
        } else {
            $q = db()->prepare('INSERT INTO employee (role_id, full_name, username, password_hash, is_active) VALUES (?, ?, ?, ?, 1)');
            $q->execute([$roleId, $name, $username, password_hash($password, PASSWORD_DEFAULT)]);
        }
        $newId = (int)db()->lastInsertId();
    } catch (PDOException $e) {
        if (is_duplicate($e)) fail('That username is already in use.', 409);
        throw $e;
    }

    $branchNote = $branchInfo ? " ({$branchInfo['branch_name']})" : '';
    record_audit($actor, 'user_create', 'employee', $newId, "Created $roleName account @$username ($name)$branchNote", null, $branchId);
    ok([
        'user' => [
            'employee_id' => $newId,
            'name' => $name,
            'username' => $username,
            'role' => $role,
            'is_active' => true,
            'branch_id' => $branchId,
            'branch_code' => $branchInfo['branch_code'] ?? null,
            'branch_name' => $branchInfo['branch_name'] ?? null,
        ],
    ], 201);
}

/** Owner/Admin assigns or updates a Staff account's operating branch. */
function handle_update_user_branch(): never {
    $actor = requireOwner();
    if (!branch_feature_ready()) {
        fail('Multi-branch support is not enabled yet. Run migrations/004_branches_and_test_data.sql first.', 503);
    }

    $in = body();
    $targetId = int_value($in['employee_id'] ?? null);
    if (!$targetId || $targetId < 1) fail('Invalid employee account.');

    $branchId = int_value($in['branch_id'] ?? null);
    if (!$branchId || $branchId < 1) fail('Select a valid branch (Cabiao or Pampanga).', 422);

    $branchInfo = find_branch($branchId, true);
    if (!$branchInfo) fail('Selected branch does not exist or is inactive.', 422);

    $pdo = db();
    $chk = $pdo->prepare(
        'SELECT e.employee_id, e.full_name, e.username, r.role_name
         FROM employee e
         JOIN role r ON r.role_id = e.role_id
         WHERE e.employee_id = ? LIMIT 1'
    );
    $chk->execute([$targetId]);
    $target = $chk->fetch();
    if (!$target) fail('Employee account not found.', 404);
    if ($target['role_name'] === 'Owner/Admin') {
        fail('Owner/Admin accounts automatically access all branches and cannot be restricted to one branch.', 422);
    }

    $upd = $pdo->prepare('UPDATE employee SET branch_id = ? WHERE employee_id = ?');
    $upd->execute([$branchId, $targetId]);

    $freshStmt = $pdo->prepare(
        'SELECT e.employee_id, e.full_name AS name, e.username, r.role_name, e.is_active,
                e.branch_id, b.branch_code, b.branch_name
         FROM employee e
         JOIN role r ON r.role_id = e.role_id
         LEFT JOIN branch b ON b.branch_id = e.branch_id
         WHERE e.employee_id = ? LIMIT 1'
    );
    $freshStmt->execute([$targetId]);
    $fresh = $freshStmt->fetch();

    record_audit(
        $actor,
        'user_branch_update',
        'employee',
        $targetId,
        "Assigned @{$target['username']} ({$target['full_name']}) to {$branchInfo['branch_name']}",
        $pdo,
        $branchId
    );

    ok(['user' => map_user($fresh)]);
}

/** Owner/Admin activates or deactivates another employee account (cannot deactivate self). */
function handle_toggle_user_status(): never {
    $actor = requireOwner();
    $in = body();
    $targetId = int_value($in['employee_id'] ?? null);
    if (!$targetId || $targetId < 1) fail('Invalid employee account.');
    $isActive = !empty($in['is_active']) ? 1 : 0;
    if ($targetId === $actor['employee_id'] && $isActive === 0) {
        fail('You cannot deactivate your own currently signed-in account.', 409);
    }

    $pdo = db();
    $chk = $pdo->prepare('SELECT employee_id, full_name, username FROM employee WHERE employee_id = ? LIMIT 1');
    $chk->execute([$targetId]);
    $target = $chk->fetch();
    if (!$target) fail('Employee account not found.', 404);

    $upd = $pdo->prepare('UPDATE employee SET is_active = ? WHERE employee_id = ?');
    $upd->execute([$isActive, $targetId]);
    $verb = $isActive === 1 ? 'Activated' : 'Deactivated';
    record_audit($actor, 'user_status', 'employee', $targetId, "$verb account @{$target['username']} ({$target['full_name']})");
    ok(['employee_id' => $targetId, 'is_active' => (bool)$isActive]);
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
    record_audit($user, 'password_change', 'employee', $user['employee_id'], 'Updated own account password');
    ok(['message' => 'Password updated.']);
}

/** Signed-in employee updates their own display name. */
function handle_update_profile(): never {
    $user = requireUser();
    $name = str_field(body(), 'name', 100, true, 'Full name');
    $update = db()->prepare('UPDATE employee SET full_name = ? WHERE employee_id = ?');
    $update->execute([$name, $user['employee_id']]);
    $updated = currentUser();
    record_audit($updated, 'profile_update', 'employee', $user['employee_id'], "Updated display name to $name");
    ok(['user' => $updated]);
}
