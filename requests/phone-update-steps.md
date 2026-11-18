# Phone update steps (mailbox connection update)
Owner wants every step in one message, no scrolling back. Keep this file current each release.

A. Plain Termux (prompt `~ $`): pg_ctl -D $PREFIX/var/lib/postgresql -l $HOME/pg.log start
B. proot-distro login ubuntu ; cd ~/dgt-web
C. git pull ; pnpm install
D. echo "MAIL_ENCRYPTION_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")" >> .env  (once only)
E. set -a; . ./.env; set +a ; run migration 005 with the node one-liner from chat ; cd ~/dgt-web
F. pnpm --filter @workspace/api-server build ; PORT=8080 BASE_PATH=/ pnpm --filter @workspace/dgt-lead-engine build ; node --enable-source-maps artifacts/api-server/dist/index.mjs
