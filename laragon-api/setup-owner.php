<?php
declare(strict_types=1);
require_once __DIR__ . '/config.php';
$message=''; $done=false;
try {
    $count=(int)db()->query('SELECT COUNT(*) FROM employee')->fetchColumn();
    if ($_SERVER['REQUEST_METHOD']==='POST' && $count===0) {
        $name=trim($_POST['name']??''); $username=trim($_POST['username']??''); $password=$_POST['password']??'';
        if ($name==='' || !preg_match('/^[A-Za-z0-9._-]{3,50}$/',$username) || strlen($password)<8) $message='Enter a name, a valid username (3–50 characters), and a password of at least 8 characters.';
        else {
            $roleId=db()->query("SELECT role_id FROM role WHERE role_name='Owner/Admin'")->fetchColumn();
            if (!$roleId) throw new RuntimeException('Owner/Admin role was not found. Import your SweetSync SQL file first.');
            $stmt=db()->prepare('INSERT INTO employee (role_id,full_name,username,password_hash,is_active) VALUES (?,?,?,?,1)');
            $stmt->execute([$roleId,$name,$username,password_hash($password,PASSWORD_DEFAULT)]); $done=true; $count=1;
        }
    }
} catch(Throwable $e) { $message='Setup error: '.$e->getMessage(); }
?><!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SweetSync · First Owner Setup</title><style>body{font:15px Arial,sans-serif;background:#f7f3f0;display:grid;place-items:center;min-height:100vh;margin:0;color:#292524}.card{background:white;padding:30px;border-radius:16px;width:min(420px,calc(100% - 40px));box-shadow:0 12px 40px #0001}h1{color:#861d30;margin-top:0}label{display:block;margin:15px 0 6px;font-weight:600}input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #ddd;border-radius:8px}button{margin-top:20px;width:100%;padding:13px;border:0;border-radius:8px;background:#861d30;color:white;font-weight:bold;cursor:pointer}.msg{background:#fef2f2;padding:12px;border-radius:8px;color:#991b1b}.ok{background:#ecfdf5;padding:12px;border-radius:8px;color:#065f46}</style><div class="card"><h1>SweetSync</h1><h2>Initial owner account</h2><?php if($done):?><p class="ok">Owner account created. You can now sign in to SweetSync. For security, remove or rename setup-owner.php after setup.</p><?php elseif($count>0):?><p class="ok">An employee account already exists. Initial setup is locked. Sign in through the SweetSync app.</p><?php else:?><?php if($message):?><p class="msg"><?=htmlspecialchars($message)?></p><?php endif;?><p>Create the first Owner/Admin account. This page only works while the employee table is empty.</p><form method="post"><label>Full name</label><input name="name" required maxlength="100"><label>Username</label><input name="username" required minlength="3" maxlength="50"><label>Password</label><input type="password" name="password" required minlength="8"><button>Create owner account</button></form><?php endif;?></div></html>
