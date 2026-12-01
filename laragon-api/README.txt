SWEETSYNC LOCAL PHP API (Laragon)

1. Start Apache and MySQL in Laragon.
2. Import your sweetsync SQL dump into MySQL using HeidiSQL/phpMyAdmin. Confirm database name is sweetsync.
3. Copy this entire folder to: C:\laragon\www\sweetsync-api
   You should have C:\laragon\www\sweetsync-api\api.php
4. Default Laragon MySQL settings are root with an empty password. If yours differs, edit config.php.
5. Open http://localhost/sweetsync-api/setup-owner.php and create the first Owner/Admin account.
6. After creating the first owner, delete setup-owner.php (or rename it outside the web root).
7. Run the React app from the source project (instructions in the project README). Default API URL is http://localhost/sweetsync-api/api.php.

React dev server: http://localhost:3000
PHP API:         http://localhost/sweetsync-api/api.php?action=me

API actions:
GET  ?action=me
POST ?action=login       JSON: {"username":"...","password":"..."}
POST ?action=logout
GET  ?action=users       Owner only
POST ?action=create_user JSON: {"name":"...","username":"...","password":"...","role":"staff"|"owner"}

Security notes:
- Passwords are stored using PHP password_hash() and checked with password_verify().
- PHP session cookies are HttpOnly; frontend requests include credentials.
- This is a local development setup. Do not expose the PHP API directly to the public internet without HTTPS, production CORS restrictions, CSRF protections, rate limiting and server hardening.
- Sales, products, inventory and customers are still demo data at this stage. Only employee accounts and login are connected to MySQL.
