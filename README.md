# Numble

Numble includes the original local prototype and an experimental PostgreSQL-backed implementation.

## Solo games

The game lab contains Pattern Detective and Which Is Bigger. Run either server and choose “Visit the game lab” from the home screen.

## PostgreSQL development

Use Node.js 22 or newer and a PostgreSQL database. From this directory:

```powershell
npm ci
$env:DATABASE_URL = "postgresql://USER:PASSWORD@HOST:5432/DATABASE"
$env:APP_ORIGIN = "http://127.0.0.1:3000"
node migrate.js
node server-postgres.js
```

Open the configured origin in two separate browser profiles. Sign in using two accounts and create an invitation. APP_ORIGIN must match the browser address exactly. PGSSL=true enables certificate verification for a TLS database. Never commit real credentials.

The experimental server stores accounts, sessions, matches, questions, and actions in PostgreSQL. Transactions lock rooms for joins and answer submissions. It can share database state between instances, but it has not been verified against a live PostgreSQL service or load tested.

The puzzle arcade has a “Challenge a friend” entry for three experimental 90-second two-player modes. Code Race rewards solving in fewer guesses, then sooner. Merge Race uses the same initial board and deterministic random sequence, with the higher score winning. Make 24 Race awards 10 points per solved puzzle. New challenge tables are included when `node migrate.js` runs. The game logic and a mocked room handler have been tested, but real database transactions, browser interactions and network behavior remain unverified.

## Release is blocked

Do not deploy this implementation publicly yet. It still needs a managed identity service or a reviewed account recovery and email verification flow, abuse and login rate limiting shared across instances, production TLS and proxy configuration, security review, privacy and deletion flows, backups and restore testing, operational monitoring, a real PostgreSQL integration test, and a multiplayer load test. Browser and accessibility verification are also outstanding.

The existing Site has not been deployed, and its Cloudflare Worker hosting does not run this Node server directly. Choose compatible hosting and provision PostgreSQL before the internet multiplayer experience can be verified.

## Original local prototype

`node server.js` runs the original single-process guest mode. Its rooms disappear on restart. It has no accounts or shared storage and is intended only for local testing.

