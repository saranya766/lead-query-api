# Lead Query API

A multi-tenant Lead Query API developed as part of the Greentiq Innovations Backend Developer Technical Assessment.

The API provides secure and flexible lead querying with authentication, tenant isolation, role-based visibility, filtering, searching, sorting, pagination, date validation, and custom field support.

## Tech Stack

- Node.js
- TypeScript
- Express.js
- PostgreSQL
- pg
- Zod
- dotenv

## Features

- Header-based authentication
- Multi-tenant data isolation
- Role-based lead visibility
- Lead search
- System field filtering
- Custom field filtering
- AND / OR filter groups
- Date filtering
- Pagination
- Sorting
- Input validation
- Error handling
- Parameterized SQL queries
- Dynamic custom fields
- EAV-based custom field storage

## Project Structure

```text
lead-query-api/
│
├── src/
│   ├── db/
│   │   ├── schema.sql
│   │   └── seed.sql
│   │
│   ├── middleware/
│   │   └── auth.ts
│   │
│   ├── routes/
│   │   └── leads.ts
│   │
│   └── index.ts
│
├── .gitignore
├── package.json
├── package-lock.json
├── tsconfig.json
└── README.md
