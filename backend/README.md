# Brow Beauty Hub API (backend)

Node.js 22 + Express 5 + PostgreSQL 16. See the main README.md in the project root.

```sh
npm install
npm run dev                 # API on :5000, reads ../.env
npm test                    # unit tests
npm run test:integration    # needs a disposable test database and stripe-mock
npm run test:upgrade        # upgrade from the previous release
npm run db:status           # applied and pending migrations
npm run admin:user -- --username name --role owner|manager|staff [--studio R] [--email a@b.co]
```
