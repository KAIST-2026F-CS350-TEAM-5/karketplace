# Karketplace under `/karketplace`

Use this overlay when another service owns the origin's root. Traefik forwards the prefix to the
web server and strips it from REST and WebSocket requests on their way to the API.

1. Prepare `APP_ORIGIN`, the secret and the API image as in the [k3s runbook](../k3s/README.md).
   Enter the origin with its scheme and port. For HTTPS, configure both Ingress resources for the
   same TLS host and enable `COOKIE_SECURE`.
2. Build the web image from the repository root and import it into k3s.

   ```sh
   docker build --build-arg PUBLIC_BASE_PATH=/karketplace -f apps/web/Dockerfile \
     -t localhost/karketplace-web:prefix .
   ```

3. Render with `kubectl kustomize deploy/k3s-prefix`, then apply with
   `kubectl apply -k deploy/k3s-prefix`. Check the API and web rollouts, then open
   `/karketplace/` and `/karketplace/api/v1/health` on the configured origin.

Use the same prefix in the web build, ingress rules, probes and API settings if you change it.
