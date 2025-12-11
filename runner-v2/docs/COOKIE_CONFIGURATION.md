# Cookie Configuration for Runner-v2

The runner-v2 supports multiple ways to set cookies via environment variables, making it easy to handle authentication and session management.

## Methods for Setting Cookies

### 1. Individual Cookie Environment Variables

Set individual cookies using `ENV_COOKIE_` prefix:

```bash
# Simple key-value cookies
ENV_COOKIE_CF_AppSession=ne5b456c0784dc16b
ENV_COOKIE_CF_Authorization=eyJhbGciOiJSUzI1NiIsImtpZCI6I...

# With additional cookie properties
ENV_COOKIE_DOMAIN=.monark-markets.com
ENV_COOKIE_PATH=/
ENV_COOKIE_SECURE=true
ENV_COOKIE_HTTPONLY=true
ENV_COOKIE_SAMESITE=Lax
```

### 2. Complex Cookie Objects

For more control, use JSON format for individual cookies:

```bash
ENV_COOKIE_SESSION='{"name":"sessionId","value":"abc123","domain":".example.com","path":"/","secure":true,"httpOnly":true,"sameSite":"Strict"}'
```

### 3. Batch Cookie Configuration

Set multiple cookies at once using `ENV_COOKIES`:

```bash
ENV_COOKIES='[
  {
    "name": "CF_AppSession",
    "value": "ne5b456c0784dc16b",
    "domain": ".monark-markets.com",
    "path": "/",
    "secure": true,
    "httpOnly": true,
    "sameSite": "Lax"
  },
  {
    "name": "CF_Authorization",
    "value": "eyJhbGciOiJSUzI1NiIsImtpZCI6I...",
    "domain": ".monark-markets.com",
    "path": "/",
    "secure": true,
    "httpOnly": true,
    "sameSite": "Lax"
  }
]'
```

### 4. Using AUTH_CONTEXT (Existing Method)

The runner also supports the existing `AUTH_CONTEXT` variable for complete browser state:

```bash
AUTH_CONTEXT='{
  "cookies": [
    {"name": "session", "value": "123", "domain": ".example.com", "path": "/"}
  ],
  "localStorage": {
    "user": "john"
  },
  "sessionStorage": {
    "temp": "data"
  }
}'
```

## Example: Setting Cookies from cURL

To convert cookies from a cURL request:

1. Extract cookie values from `-b` parameter
2. Set them as environment variables:

```bash
# From your cURL example
ENV_COOKIE_CF_AppSession=ne5b456c0784dc16b
ENV_COOKIE_CF_Authorization=eyJhbGciOiJSUzI1NiIsImtpZCI6I...
ENV_COOKIE___Host-next-auth.csrf-token=f13b60e2d80b38cd0bb6e0ce5918b86e5f4916512c2bd6df39f980c3be759691%7Ccb0e44ae2c9529954ea4ef4e471b3efcc7281ce2cdd83addf56571becfac2a38
ENV_COOKIE___Secure-next-auth.callback-url=https%3A%2F%2Fstaging-po-console.monark-markets.com%2Flogin%3FcallbackUrl%3D%252F
ENV_COOKIE___Secure-next-auth.session-token=eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIn0...

# Set domain for all cookies
ENV_COOKIE_DOMAIN=.monark-markets.com
ENV_COOKIE_SECURE=true
```

## Cookie Properties

When setting cookies, you can specify:
- `name`: Cookie name (required)
- `value`: Cookie value (required)
- `domain`: Domain for the cookie
- `path`: Path for the cookie (default: "/")
- `secure`: Whether cookie requires HTTPS (default: false)
- `httpOnly`: Whether cookie is HTTP only (default: false)
- `sameSite`: SameSite attribute ("Strict", "Lax", or "None", default: "Lax")
- `expires`: Expiration time in milliseconds since epoch

## Order of Application

Cookies are applied in this order:
1. AUTH_CONTEXT cookies (if provided)
2. ENV_COOKIE_* individual cookies
3. ENV_COOKIES batch cookies

Later cookies with the same name will override earlier ones.

## Debugging

The runner logs cookie application:
```
INFO: Applying cookies from environment variables cookieCount=3 cookieNames=["CF_AppSession","CF_Authorization","sessionId"]
INFO: Applied 3 cookies from environment variables
```

## Security Notes

- Store sensitive cookie values in secure environment variable storage
- Use `httpOnly` and `secure` flags when appropriate
- Be careful with cookie domains to prevent unintended access
