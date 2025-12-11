#!/bin/bash

# Example: Setting cookies from your cURL request for runner-v2

# Method 1: Individual cookie environment variables
export ENV_COOKIE_CF_AppSession="ne5b456c0784dc16b"
export ENV_COOKIE_CF_Authorization="eyJhbGciOiJSUzI1NiIsImtpZCI6ImI5YzE3OGM0NmMwZDY5OWY5NTc5MTM3ZmY5ZmY0ODNkZjdmOWRhOWUwM2ZkZjE2ZjEwOWNlMzJiN2JhZjMzOTEifQ.eyJhdWQiOlsiZDZkZWE0NzM4NjQ4OTkzZDE1NzVkOTIwNmUxNjQyZGM0OGRmMjFjNTJiYzUzNTBhYTcyOWNjYzE0OGNhYmVkZCJdLCJlbWFpbCI6Im1heEBtb25hcmstbWFya2V0cy5jb20iLCJleHAiOjE3NTIyNTU0MzgsImlhdCI6MTc1MjE2OTAzOCwibmJmIjoxNzUyMTY5MDM4LCJpc3MiOiJodHRwczovL21vbmFyay1tYXJrZXRzLmNsb3VkZmxhcmVhY2Nlc3MuY29tIiwidHlwZSI6ImFwcCIsImlkZW50aXR5X25vbmNlIjoiVHFiN3JzclFrb05xc0xHRiIsInN1YiI6ImQ2MzAxMmZmLTE2OWUtNTY5ZC1hZWRmLTIzNWNmYzdhM2QxYyIsImNvdW50cnkiOiJVUyJ9.SwWy5t5V4TIDDhgVkHSQTYmkh_BhSSwQ-RwP4EwCM9LSQPM84SZx9OUUeU6mpRa9m3hPe5VTLSWptIAjdVmpFyxwUd4Gr-rR00CKdAAA6KI3qnbsPqcH4XsFv0ZpSWibISBr1ZORRadr8Ev-3Fs1R7Txn_xbK5l-R4mUzCfIWmobj_A3aE38__J256mKLK2OQYmUov5cSytMKI71GCQN-SJDIRf4f9IG-K2SGvyGrT7Fvlh-b_-M_79DuLD6e2Jgn4msvrF-nCSXKMV42Fj-PxO9tu3VFHeKQ7AbyBhdJa4qMTGI_m-L3ldYPeLU9vndhnlA77I8UonxZboPbGJKcA"
export ENV_COOKIE___Host-next-auth.csrf-token="f13b60e2d80b38cd0bb6e0ce5918b86e5f4916512c2bd6df39f980c3be759691%7Ccb0e44ae2c9529954ea4ef4e471b3efcc7281ce2cdd83addf56571becfac2a38"
export ENV_COOKIE___Secure-next-auth.callback-url="https%3A%2F%2Fstaging-po-console.monark-markets.com%2Flogin%3FcallbackUrl%3D%252F"
export ENV_COOKIE___Secure-next-auth.session-token="eyJhbGciOiJkaXIiLCJlbmMiOiJBMjU2R0NNIn0..CJEZzdKzpGpDotGB.RZ9Jo1oEbMrAkws5ZlZ5qkfCRLuOjfrQmy9UFP93Y7jff9Avys4-RhrETcPYQ8_-0ZVkIRP_tyXyt2FOBhGCBjJgMDC9b9dIFJkrPfAitNpTK01Qw7W-lyFoAYoZrraYxiRVOLaoXaZPFWPZzUtpsvQCMblehiUjMmpyvsQ9w4RfwxmYjK4QfeWvXMtCzdwr3cRa_v4roR2VV4Yhn-oDax_QAiROHbqxpksLFpp8pUkN8cIkepFXtgS54Fn-7UT649K7SvcsbqXoZvHuSR6V5sUkLEMjJU8MlNvNr_4LZRyzgN050QAxeyhJbRcjuQle1mwaSu5bRi0zCxEtezLpBMTCo7CnNbCk2w2yAbFqOVHvzyuCKztJPQlZXTA7yOvCupvO4YeJ3H9WgDVk1cEoSXUcoDY_q6cv5JF_5TLc31xUhJURbEFyoW-_9xI95CtcP1MPuQRHmTOxEIhu3990QSMh65H5qZ1sXQzHtsWSDGCyWOtBfx6bHA8qZu6m3UnDRBBJqsZF93yh00cyN18aCDtwDXkgcTGAtOMU2OQqWyKZpYC_7ZlYg01VC9LHtucU0uFaI8dxEg54gxQOTs8lynA2LAOWmyTl-jHurM0_DMswlAx8i2XHTD78Es-YGouf33ah23IoPZuAr7FfCOv1K5AWjVTya0L-lEqJWYiC02vplwbMU-Jn9uKve8rbEwadsYiF7HHlzwvezOmta_2SljEPOQ9CoBYfdc_6YAwBoQauyOkzhqBOzshAvUCbQIaZAHG305ZB-PVWEz6hJOb4npasLB-8WaKiTlEj_uj1N344ft6M35PsuPhu4rCWORhm1WzCqTBoW3P1aBP796gDXwrpeAKVZNpZTxMeq6WbXrayDEIOTXhMu_NiFIV1ShIkSosPu1SnQCrXycKZNeaUdp21pYwTCpyRv8GSvZWemy-KXlRwEoxoCVBiDTS72LKl4JuhpMytkLuPGG--q2upwqbgmNQwLhwfRONgtbhgzEsnE3W1uzyZK7nNq8lgOU5E1L97cyQYiFJHuqrrpuF8slJ6_a39g6bwJpwxzDUK89uwhFC_se132zt8G6WInno9cUZxqhXgu4e2ugfQxpXG2GTrBHj_HJ93s9M52EGDmJ0wiP9I68jlVE999kb4wcmEQQ57M0N0YvBnIfjpwKFYznvTWfIUPsy6Ir0F_G9DkoLMCOQhYpCoxVlNrbsawr6I1QXJxiEXMDVCAA7XQllHcnPRXNlLgh6O0m8om3QCZk-Q8BxCGUeg-_XiIXB3iTsRXahOkhLmGSxGNgRyDOhAta9RjJOYb3CZDYT-BDhDadOpgYlJgRZv3ChyGlCbVYKaQ4hnHDm9saJsosEZS6HQJgwHKmSiMPa-n4LtfiptIQzY_gzbJJb5mqSNig5mYKIOGZQpptbdQpsG2YIkbU4f67SpkGWQcZMGyn6mcuA.4tldO7LsedoYVu2x4-0ttg"

# Set cookie properties
export ENV_COOKIE_DOMAIN=".monark-markets.com"
export ENV_COOKIE_PATH="/"
export ENV_COOKIE_SECURE="true"
export ENV_COOKIE_HTTPONLY="true"
export ENV_COOKIE_SAMESITE="Lax"

# Method 2: Using JSON array (alternative approach)
# export ENV_COOKIES='[
#   {
#     "name": "CF_AppSession",
#     "value": "ne5b456c0784dc16b",
#     "domain": ".monark-markets.com",
#     "path": "/",
#     "secure": true,
#     "httpOnly": true,
#     "sameSite": "Lax"
#   },
#   {
#     "name": "CF_Authorization",
#     "value": "eyJhbGciOiJSUzI1NiIsImtpZCI6Im...",
#     "domain": ".monark-markets.com",
#     "path": "/",
#     "secure": true,
#     "httpOnly": true,
#     "sameSite": "Lax"
#   }
# ]'

# Set the base URL
export BASE_URL="https://staging-po-console.monark-markets.com"

# Run the runner
echo "Starting runner-v2 with cookies configured..."
node dist/start.js
