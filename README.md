# Temelite — Technical Architecture

## 1. Project Overview

Temelite is a web and API-based platform consisting of:

- **Next.js Dashboard**
- **Next.js Dashboard API**
- **Next.js Mobile API**
- **PostgreSQL Database**
- **Shared packages**
- **English and Arabic language support**

The Flutter Android/iOS application is maintained separately and communicates with the **Mobile API**.

---

## 2. Project Structure

```
temelite/
│
├── dashboard/              # Next.js Dashboard
│
├── dashboard-api/          # Next.js API for Dashboard
│
├── mobile-api/             # Next.js API for Flutter App
│
├── database/               # Database migrations and seeds
│   ├── migrations/
│   └── seeds/
│
├── packages/               # Shared code
│   ├── types/
│   ├── validation/
│   └── utils/
│
├── docs/
│
├── .env.example
├── .gitignore
├── docker-compose.yml
├── package.json
└── README.md
```

---

## 3. System Architecture

```
                    TEMELITE
                       │
          ┌────────────┴────────────┐
          │                         │
      Dashboard                  APIs
      Next.js                    Next.js
          │                         │
          │             ┌───────────┴───────────┐
          │             │                       │
          │       Dashboard API            Mobile API
          │             │                       │
          └─────────────┴───────────┬───────────┘
                                    │
                               PostgreSQL
```

### Request Flow

Dashboard:

```
Browser
   ↓
Dashboard
   ↓
Dashboard API
   ↓
PostgreSQL
```

Mobile:

```
Flutter App
   ↓
Mobile API
   ↓
PostgreSQL
```

The Dashboard and Flutter application must **never connect directly to PostgreSQL**.

---

## 4. Dashboard

Technology:

```
Next.js
TypeScript
React
```

Suggested structure:

```
dashboard/
├── src/
│   ├── app/
│   ├── components/
│   ├── features/
│   ├── hooks/
│   ├── services/
│   ├── lib/
│   ├── types/
│   └── styles/
│
├── public/
├── messages/
│   ├── en.json
│   └── ar.json
│
└── package.json
```

The dashboard is responsible only for the user interface and communicating with the Dashboard API.

---

## 5. Dashboard API

Technology:

```
Next.js
TypeScript
```

Suggested structure:

```
dashboard-api/
├── src/
│   ├── app/
│   │   └── api/
│   ├── modules/
│   │   ├── auth/
│   │   ├── users/
│   │   ├── roles/
│   │   ├── permissions/
│   │   ├── settings/
│   │   └── ...
│   ├── lib/
│   ├── middleware/
│   ├── config/
│   └── utils/
│
├── tests/
└── package.json
```

Example:

```
/api/v1/auth/login
/api/v1/users
/api/v1/users/:id
/api/v1/roles
/api/v1/permissions
/api/v1/settings
```

---

## 6. Mobile API

The Mobile API is separate from the Dashboard API and is intended for the Flutter Android/iOS application.

```
mobile-api/
├── src/
│   ├── app/
│   │   └── api/
│   ├── modules/
│   │   ├── auth/
│   │   ├── profile/
│   │   ├── users/
│   │   ├── notifications/
│   │   ├── settings/
│   │   └── ...
│   ├── lib/
│   ├── middleware/
│   ├── config/
│   └── utils/
│
├── tests/
└── package.json
```

Example:

```
/api/v1/auth/login
/api/v1/auth/register
/api/v1/auth/refresh
/api/v1/profile
/api/v1/notifications
/api/v1/settings
```

The Flutter application itself is **not part of the Temelite repository**.

---

## 7. Database

### PostgreSQL

PostgreSQL will be the primary database.

Both APIs can use the same PostgreSQL database:

```
Dashboard API ──┐
                ├── PostgreSQL
Mobile API ─────┘
```

Use PostgreSQL for:

- Users
- Roles
- Permissions
- Settings
- Notifications
- Business data
- Audit logs
- Other relational data

Important database rules:

- Use primary keys.
- Use foreign keys.
- Add appropriate indexes.
- Use unique constraints where required.
- Use transactions for important multi-step operations.
- Manage schema changes through migrations.

---

## 8. Database Structure

```
database/
├── migrations/
│   ├── 001_initial_schema/
│   ├── 002_users/
│   ├── 003_roles/
│   └── ...
│
├── seeds/
└── README.md
```

All database changes should be version controlled.

Do not manually modify production databases.

---

## 9. English and Arabic

Temelite supports:

```
English → en → LTR
Arabic  → ar → RTL
```

### Dashboard UI

Store UI translations separately:

```
dashboard/
└── messages/
    ├── en.json
    └── ar.json
```

### Database Content

For content requiring English and Arabic, use either:

```
name_en
name_ar
description_en
description_ar
```

or a translation table if more languages may be added later.

For the current English + Arabic requirement, separate language columns are acceptable for simple content.

---

## 10. API Localization

APIs should support language selection, for example:

```
Accept-Language: en
```

or:

```
Accept-Language: ar
```

The API should return the appropriate localized content.

The client should not need to understand internal fields such as:

```
name_en
name_ar
```

---

## 11. Authentication & Authorization

Authentication and authorization are handled by the backend APIs.

```
Authentication
= Who is the user?

Authorization
= What can the user access?
```

Use role/permission-based access where required.

Example:

```
User
  ↓
Role
  ↓
Permissions
```

Dashboard and Mobile APIs can have different authorization rules even when they use the same user database.

---

## 12. API Versioning

All APIs should use versioning from the beginning:

```
/api/v1/...
```

Example:

```
/api/v1/auth/login
/api/v1/users
/api/v1/settings
```

Breaking changes can later use:

```
/api/v2/...
```

This is especially important for the Mobile API because older mobile application versions may continue using an older API.

---

## 13. Shared Packages

Shared code should live under:

```
packages/
├── types/
├── validation/
└── utils/
```

### types

Shared TypeScript interfaces/types.

### validation

Shared validation schemas.

### utils

Generic reusable utilities.

Only genuinely reusable code should go into `packages`.

---

## 14. Redis

Redis is optional initially.

It can later be used for:

- Caching
- Rate limiting
- Background jobs
- Temporary data
- Frequently accessed data

Architecture:

```
API
 ├── PostgreSQL
 └── Redis
```

PostgreSQL remains the primary source of truth.

---

## 15. File Storage

Images, documents, videos, and other large files should use object storage rather than PostgreSQL.

```
API
 ├── PostgreSQL       → data/metadata
 └── Object Storage   → actual files
```

---

## 16. Security

Production APIs should use:

- HTTPS
- Secure authentication
- Password hashing
- Input validation
- Authorization checks
- Rate limiting
- CORS configuration
- Secure HTTP headers
- Secret management
- Audit logging

Never commit secrets to Git.

Use:

```
.env.example
```

for documenting required environment variables.

---

## 17. Environment Configuration

Each application should have its own environment configuration.

```
dashboard/.env.local
dashboard-api/.env.local
mobile-api/.env.local
```

Example:

```
DATABASE_URL=
REDIS_URL=
JWT_SECRET=
API_URL=
```

Production secrets should be stored in the hosting provider's secret management system.

---

## 18. API Response Format

Use a consistent response structure.

### Success

```json
{
  "success": true,
  "data": {}
}
```

### Error

```json
{
  "success": false,
  "error": {
    "code": "USER_NOT_FOUND",
    "message": "User not found"
  }
}
```

Keep the response format consistent across Dashboard API and Mobile API.

---

## 19. Testing

Each application should have its own tests:

```
dashboard-api/tests/
mobile-api/tests/
dashboard/tests/
```

Focus on:

- Authentication
- Authorization
- API endpoints
- Database operations
- Critical business logic
- Important user flows

---

## 20. Deployment

The three main applications should be independently deployable:

```
Dashboard
    ↓
Next.js Deployment

Dashboard API
    ↓
Next.js Deployment

Mobile API
    ↓
Next.js Deployment
```

Infrastructure:

```
                 Load Balancer / CDN
                         │
            ┌────────────┴────────────┐
            │                         │
       Dashboard                    APIs
                              ┌───────┴───────┐
                              │               │
                       Dashboard API      Mobile API
                              │               │
                              └───────┬───────┘
                                      │
                                 PostgreSQL
```

---

## 21. Scalability

Start simple:

```
Dashboard
Dashboard API
Mobile API
PostgreSQL
```

As traffic grows, APIs can be scaled horizontally:

```
Dashboard API
├── Instance 1
├── Instance 2
└── Instance 3

Mobile API
├── Instance 1
├── Instance 2
└── Instance 3
```

PostgreSQL, Redis, and object storage can be scaled independently.

APIs should remain stateless where possible.

---

## 22. Recommended Technology Stack

| Area | Technology |
| --- | --- |
| Dashboard | Next.js |
| Dashboard API | Next.js |
| Mobile API | Next.js |
| Language | TypeScript |
| Database | PostgreSQL |
| Cache | Redis (optional) |
| File Storage | Object Storage |
| API Versioning | `/api/v1` |
| Languages | English + Arabic |
| Direction | LTR + RTL |
| Containers | Docker |
| Source Control | Git |

---

## 23. Final Structure

```
temelite/
│
├── dashboard/              # Next.js Dashboard
│
├── dashboard-api/          # Next.js Dashboard API
│
├── mobile-api/             # Next.js Mobile API
│
├── database/
│   ├── migrations/
│   └── seeds/
│
├── packages/
│   ├── types/
│   ├── validation/
│   └── utils/
│
├── docs/
│
├── .env.example
├── .gitignore
├── docker-compose.yml
├── package.json
└── README.md
```

## 24. Final Architecture

```
                         TEMELITE
                            │
             ┌──────────────┴──────────────┐
             │                             │
         Dashboard                        APIs
         Next.js                         Next.js
             │                             │
             │                 ┌───────────┴───────────┐
             │                 │                       │
             │          Dashboard API             Mobile API
             │                 │                       │
             └─────────────────┴───────────┬───────────┘
                                           │
                                      PostgreSQL
                                           │
                              ┌────────────┴────────────┐
                              │                         │
                           Redis                  Object Storage
                          optional                  optional
```

**Core decision:** Temelite will use a single PostgreSQL database initially, with separate Dashboard and Mobile APIs. The Dashboard and Flutter application will never access the database directly. English and Arabic support, including RTL, will be built into the system from the beginning.

---

## 25. API Response Standard

### 25.1 Standard Response Format

All Temelite APIs must follow the same response structure.

This applies to:

- Dashboard API
- Mobile API

### 25.2 Success Response

**200 — Success**

Used when the request is successfully completed.

```json
{
  "success": true,
  "data": {}
}
```

Example:

```json
{
  "success": true,
  "data": {
    "id": 123,
    "name": "John Doe"
  }
}
```

For a list:

```json
{
  "success": true,
  "data": [
    {
      "id": 1,
      "name": "Item 1"
    },
    {
      "id": 2,
      "name": "Item 2"
    }
  ]
}
```

### 25.3 201 — Created

Use `201` when a new resource has been successfully created.

```json
{
  "success": true,
  "data": {
    "id": 123
  }
}
```

### 25.4 400 — API/Application Error

Temelite will use HTTP 400 for all normal API-side errors.

This includes:

- Validation errors
- Invalid request data
- Business logic errors
- Resource conflicts
- Resource not found
- Invalid parameters
- Invalid actions
- Other expected API errors

The response format is:

```json
{
  "success": false,
  "message": "Error message",
  "code": "ERROR_CODE"
}
```

Example:

```json
{
  "success": false,
  "message": "Email already exists",
  "code": "EMAIL_ALREADY_EXISTS"
}
```

Another example:

```json
{
  "success": false,
  "message": "Invalid email address",
  "code": "INVALID_EMAIL"
}
```

The `code` is used by the client to identify the specific error and perform the appropriate action.

**Important**

The HTTP status remains:

```
400
```

The `code` changes depending on the specific error.

For example:

```
400
 ├── INVALID_EMAIL
 ├── EMAIL_ALREADY_EXISTS
 ├── VALIDATION_ERROR
 ├── USER_NOT_FOUND
 ├── INVALID_REQUEST
 └── ACTION_NOT_ALLOWED
```

The client should use:

```
HTTP status + code
```

for application logic rather than relying on the `message`.

### 25.5 401 — Authentication / Token

`401` is reserved for authentication and access-token problems.

Example:

```json
{
  "success": false,
  "message": "Access token expired",
  "code": "TOKEN_EXPIRED"
}
```

The Mobile API uses this to tell the Flutter application that the access token needs to be refreshed.

**Token Flow**

```
Flutter
   │
   │ API Request
   │ Access Token
   ▼
Mobile API
   │
   │ 401 TOKEN_EXPIRED
   ▼
Flutter
   │
   │ Refresh Token
   ▼
Mobile API
   │
   │ New Access Token
   ▼
Flutter
   │
   │ Retry Original Request
   ▼
Mobile API
```

If the refresh token is also invalid or expired, the user should be required to log in again.

### 25.6 401 vs 400

The rule is simple:

**Use 400**

For normal API/application errors:

```
Validation
Business errors
Invalid parameters
Not found
Duplicate data
Invalid actions
```

Example:

```json
{
  "success": false,
  "message": "User not found",
  "code": "USER_NOT_FOUND"
}
```

HTTP status:

```
400
```

**Use 401**

Only for authentication/token issues:

```
Access token expired
Access token invalid
Authentication required
```

Example:

```json
{
  "success": false,
  "message": "Access token expired",
  "code": "TOKEN_EXPIRED"
}
```

HTTP status:

```
401
```

### 25.7 Internal Server Errors

Unexpected server errors should still return a safe API response.

```json
{
  "success": false,
  "message": "Internal server error",
  "code": "INTERNAL_SERVER_ERROR"
}
```

The client receives the same error response structure.

Internal details such as:

- Stack traces
- Database errors
- SQL queries
- Server paths
- Secrets
- Internal service information

must never be exposed to the client.

The detailed error should instead be recorded in server logs.

### 25.8 Final API Contract

**Success**

```json
{
  "success": true,
  "data": {}
}
```

**Error**

```json
{
  "success": false,
  "message": "Error message",
  "code": "ERROR_CODE"
}
```

**HTTP Status Rules**

```
200 → Successful request

201 → Resource successfully created

400 → All normal API/application errors

401 → Authentication/access-token errors
```

This response contract must be consistent across both:

```
Dashboard API
Mobile API
```

The `message` is intended to explain the error, while the `code` is intended for application logic and specific client-side handling.
