# API response standard

The contract every TAM Elite API follows (moved here from the root README). In code: `src/lib/response.ts`
and `src/lib/errors.ts` in each API.

> **One exception, in the Mobile API:** a failing **GET** answers `200` with `success: false`, an empty
> `data`, `message` and `code`, so an app screen shows empty instead of breaking. Writes (POST / PATCH /
> PUT / DELETE) answer `400` as below. Token problems are always `401`.

## 1. Standard Response Format

All TAM Elite APIs must follow the same response structure.

This applies to:

- Dashboard API
- Mobile API

## 2. Success Response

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

## 3. 201 — Created

Use `201` when a new resource has been successfully created.

```json
{
  "success": true,
  "data": {
    "id": 123
  }
}
```

## 4. 400 — API/Application Error

TAM Elite will use HTTP 400 for all normal API-side errors.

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

## 5. 401 — Authentication / Token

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

## 6. 401 vs 400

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

## 7. Internal Server Errors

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

## 8. Final API Contract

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
